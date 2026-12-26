//! The people already on a pull request, offered first when mentioning.

use azdo_client::{GitThread, IdentityRef, IdentityRefWithVote};

use crate::work_items::MentionCandidate;

/// The author, then commenters (latest first), then reviewers. The signed-in
/// user and team reviewers (`[Project]\Team`) are left out.
pub(super) fn participants(
    creator: Option<&IdentityRef>,
    threads: &[GitThread],
    reviewers: &[IdentityRefWithVote],
    me: Option<&str>,
) -> Vec<MentionCandidate> {
    let mut comments: Vec<_> = threads
        .iter()
        .filter(|thread| !thread.is_deleted)
        .flat_map(|thread| thread.comments.iter().flatten())
        .filter(|c| !c.is_deleted && c.comment_type.as_deref() != Some("system"))
        .collect();
    comments.sort_by_key(|comment| std::cmp::Reverse(comment.published_date));

    let people = creator
        .into_iter()
        .chain(comments.iter().filter_map(|c| c.author.as_ref()))
        .map(|p| (&p.id, &p.display_name, &p.unique_name))
        .chain(
            reviewers
                .iter()
                .map(|p| (&p.id, &p.display_name, &p.unique_name)),
        );

    let mut found: Vec<MentionCandidate> = Vec::new();
    for (id, display_name, unique_name) in people {
        let (Some(id), Some(display_name)) = (id, display_name) else {
            continue;
        };
        if me.is_some_and(|me| me.eq_ignore_ascii_case(id))
            || display_name.starts_with('[')
            || found.iter().any(|known| known.id.eq_ignore_ascii_case(id))
        {
            continue;
        }
        found.push(MentionCandidate {
            id: id.clone(),
            display_name: display_name.clone(),
            unique_name: unique_name.clone(),
        });
    }
    found
}

#[cfg(test)]
mod tests {
    use super::*;

    fn person(id: &str, name: &str) -> IdentityRef {
        serde_json::from_value(serde_json::json!({ "id": id, "displayName": name })).unwrap()
    }

    #[test]
    fn orders_author_commenters_reviewers_without_self_or_teams() {
        let threads: Vec<GitThread> = serde_json::from_value(serde_json::json!([{
            "id": 1,
            "comments": [
                { "id": 1, "author": { "id": "old", "displayName": "Old" }, "publishedDate": "2026-01-01T00:00:00Z" },
                { "id": 2, "author": { "id": "new", "displayName": "New" }, "publishedDate": "2026-02-01T00:00:00Z" },
                { "id": 3, "author": { "id": "bot", "displayName": "Bot" }, "commentType": "system" }
            ]
        }]))
        .unwrap();
        let reviewers: Vec<IdentityRefWithVote> = serde_json::from_value(serde_json::json!([
            { "id": "me", "displayName": "Me", "vote": 0 },
            { "id": "team", "displayName": "[Project]\\Team", "vote": 0 },
            { "id": "new", "displayName": "New", "vote": 0 },
            { "id": "rev", "displayName": "Reviewer", "vote": 0 }
        ]))
        .unwrap();

        let found = participants(
            Some(&person("author", "Author")),
            &threads,
            &reviewers,
            Some("me"),
        );

        let ids: Vec<_> = found.iter().map(|p| p.id.as_str()).collect();
        assert_eq!(ids, ["author", "new", "old", "rev"]);
    }

    #[test]
    fn lists_a_person_once_whatever_the_case_of_the_id() {
        let threads: Vec<GitThread> = serde_json::from_value(serde_json::json!([{
            "id": 1,
            "comments": [{ "id": 1, "author": { "id": "aaaa-bbbb", "displayName": "Author" } }]
        }]))
        .unwrap();

        let found = participants(Some(&person("AAAA-BBBB", "Author")), &threads, &[], None);

        let ids: Vec<_> = found.iter().map(|p| p.id.as_str()).collect();
        assert_eq!(ids, ["AAAA-BBBB"]);
    }
}
