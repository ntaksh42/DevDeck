use std::collections::HashMap;

use azdo_client::{ClassificationNode, QueryHierarchyItem};

use crate::error::{AppError, Result};

use super::{ClassificationNodeOption, ProjectQueryOption};

pub(crate) const WORK_ITEM_FIELDS: &[&str] = &[
    "System.Id",
    "System.Title",
    "System.WorkItemType",
    "System.State",
    "System.AssignedTo",
    "System.ChangedDate",
    "System.Tags",
    // A view's WIQL is not implicitly scoped to the project it runs against,
    // so each row carries the project it actually belongs to.
    "System.TeamProject",
];

pub(crate) const WORK_ITEM_PREVIEW_FIELDS: &[&str] = &[
    "System.Id",
    "System.Title",
    "System.WorkItemType",
    "System.State",
    "System.AssignedTo",
    "System.CreatedBy",
    "System.CreatedDate",
    "System.ChangedDate",
    "System.AreaPath",
    "System.IterationPath",
    "System.Reason",
    "System.Tags",
    "System.Description",
    "Microsoft.VSTS.TCM.ReproSteps",
    "Microsoft.VSTS.TCM.SystemInfo",
    "Microsoft.VSTS.CMMI.Symptom",
    "Microsoft.VSTS.Common.AcceptanceCriteria",
    "Microsoft.VSTS.Common.Priority",
    "Microsoft.VSTS.Common.Severity",
    "Microsoft.VSTS.Scheduling.StoryPoints",
    "Microsoft.VSTS.Scheduling.RemainingWork",
];

pub(crate) const WORK_ITEM_PREVIEW_COMMENT_LIMIT: u32 = 200;
pub(crate) const WORK_ITEM_IMAGE_MAX_BYTES: usize = 10 * 1024 * 1024;
pub(crate) const MAX_PREVIEW_RELATIONS: usize = 50;

// Area/iteration trees are rarely deeper than a handful of levels; expand
// enough to capture them in a single request.
pub(crate) const CLASSIFICATION_NODE_DEPTH: u32 = 10;

// Azure DevOps caps the query hierarchy's `$depth` parameter at 2.
pub(crate) const PROJECT_QUERY_DEPTH: u32 = 2;

// Upper bound on extra folder requests made to reach queries nested below
// `PROJECT_QUERY_DEPTH`, so a huge hierarchy cannot stall the picker.
pub(crate) const MAX_QUERY_FOLDER_EXPANSIONS: usize = 100;

/// Collects the ids of folders whose contents were cut off by `$depth`.
pub(crate) fn collect_truncated_query_folders(item: &QueryHierarchyItem, out: &mut Vec<String>) {
    if !item.is_folder {
        return;
    }
    if item.has_children && item.children.is_empty() {
        out.push(item.id.clone());
    }
    for child in &item.children {
        collect_truncated_query_folders(child, out);
    }
}

/// Replaces a truncated folder's contents with a separately fetched copy.
/// The folder is marked as expanded even when the copy is empty, so it is
/// never requested twice.
pub(crate) fn graft_query_folder(items: &mut [QueryHierarchyItem], folder: QueryHierarchyItem) {
    if let Some(node) = find_query_item_mut(items, &folder.id) {
        node.children = folder.children;
        node.has_children = !node.children.is_empty();
    }
}

fn find_query_item_mut<'a>(
    items: &'a mut [QueryHierarchyItem],
    id: &str,
) -> Option<&'a mut QueryHierarchyItem> {
    for item in items {
        if item.id == id {
            return Some(item);
        }
        if let Some(found) = find_query_item_mut(&mut item.children, id) {
            return Some(found);
        }
    }
    None
}

/// Flattens a classification tree depth-first, building each node's field-ready
/// path (`System.AreaPath` form) by backslash-joining ancestor names.
pub(crate) fn flatten_classification_node(
    node: &ClassificationNode,
    parent_path: Option<&str>,
    depth: usize,
    out: &mut Vec<ClassificationNodeOption>,
) {
    let path = match parent_path {
        Some(parent) => format!("{parent}\\{}", node.name),
        None => node.name.clone(),
    };
    let (start_date, finish_date) = node
        .attributes
        .as_ref()
        .map(|a| (a.start_date.clone(), a.finish_date.clone()))
        .unwrap_or((None, None));
    out.push(ClassificationNodeOption {
        name: node.name.clone(),
        path: path.clone(),
        depth,
        has_children: node.has_children,
        start_date,
        finish_date,
    });
    for child in &node.children {
        flatten_classification_node(child, Some(&path), depth + 1, out);
    }
}

/// Flattens a project's query hierarchy into its leaf (non-folder) queries,
/// recording the folder path each one lives under. Folders themselves are
/// dropped since they carry no WIQL to import.
pub(crate) fn flatten_query_hierarchy(
    item: &QueryHierarchyItem,
    folder_path: &str,
    out: &mut Vec<ProjectQueryOption>,
) {
    if item.is_folder {
        let child_path = if folder_path.is_empty() {
            item.name.clone()
        } else {
            format!("{folder_path}/{}", item.name)
        };
        for child in &item.children {
            flatten_query_hierarchy(child, &child_path, out);
        }
        return;
    }
    out.push(ProjectQueryOption {
        id: item.id.clone(),
        name: item.name.clone(),
        folder_path: folder_path.to_string(),
        is_public: item.is_public,
        wiql: item.wiql.clone(),
    });
}

pub(crate) fn validate_work_item_wiql(wiql: &str) -> Result<&str> {
    let wiql = wiql.trim();
    if wiql.is_empty() {
        return Err(AppError::InvalidInput("WIQL query is required".to_string()));
    }
    if !wiql_queries_source(wiql, "workitems") && !is_link_wiql(wiql) {
        return Err(AppError::InvalidInput(
            "WIQL must query FROM WorkItems or FROM WorkItemLinks".to_string(),
        ));
    }
    Ok(wiql)
}

fn wiql_queries_source(wiql: &str, source: &str) -> bool {
    let normalized = wiql.to_ascii_lowercase();
    let words: Vec<&str> = normalized.split_whitespace().collect();
    words
        .windows(2)
        .any(|pair| pair[0] == "from" && pair[1] == source)
}

pub(crate) fn is_link_wiql(wiql: &str) -> bool {
    wiql_queries_source(wiql, "workitemlinks")
}

/// `None` means the query is unbounded and every matching work item is fetched.
pub(crate) fn work_item_query_limit(limit: Option<usize>) -> Option<usize> {
    limit.filter(|limit| *limit > 0)
}

/// Flattens `FROM WorkItemLinks` edges into a deduplicated id list in tree
/// order plus the depth of each id (roots have depth 0). A `None` limit keeps
/// every edge.
pub(crate) fn flatten_work_item_links(
    links: Vec<azdo_client::WorkItemLink>,
    limit: Option<usize>,
) -> (Vec<i64>, HashMap<i64, u32>) {
    let mut ids: Vec<i64> = Vec::new();
    let mut depth_by_id: HashMap<i64, u32> = HashMap::new();
    for link in links {
        if depth_by_id.contains_key(&link.target_id) {
            continue;
        }
        let depth = link
            .source_id
            .and_then(|source_id| depth_by_id.get(&source_id).copied())
            .map(|parent_depth| parent_depth + 1)
            .unwrap_or(0);
        depth_by_id.insert(link.target_id, depth);
        ids.push(link.target_id);
        if limit.is_some_and(|limit| ids.len() >= limit) {
            break;
        }
    }
    (ids, depth_by_id)
}
