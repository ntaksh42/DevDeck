//! Applying a ```suggestion from a comment as a commit on the source branch.

use azdo_client::{FileEditPush, GitVersionType};

use super::{ApplyPullRequestSuggestionInput, PrReviewService};
use crate::auth::client_for_organization;
use crate::error::{AppError, Result};

const BOM: &str = "\u{feff}";

/// A line without its ending.
fn bare(line: &str) -> &str {
    let line = line.strip_suffix('\n').unwrap_or(line);
    line.strip_suffix('\r').unwrap_or(line)
}

/// Replaces lines `start..=end` (1-based), which must still read `expected`.
/// Every other byte, the BOM and the file's line endings stay as they are.
fn replace_lines(
    content: &str,
    start: usize,
    end: usize,
    expected: &str,
    replacement: Option<&str>,
) -> Result<String> {
    let moved = || {
        AppError::InvalidInput(
            "The lines have changed since this suggestion was shown. Reload and try again.".into(),
        )
    };
    let (bom, text) = match content.strip_prefix(BOM) {
        Some(rest) => (BOM, rest),
        None => ("", content),
    };
    // The first line may have been read, and suggested, with the BOM still on it.
    let without_bom = |text| match start {
        1 => str::strip_prefix(text, BOM).unwrap_or(text),
        _ => text,
    };
    let expected = without_bom(expected);
    let replacement = replacement.map(without_bom);
    let lines: Vec<&str> = text.split_inclusive('\n').collect();
    if start == 0 || end < start || end > lines.len() {
        return Err(moved());
    }
    if !lines[start - 1..end]
        .iter()
        .map(|line| bare(line))
        .eq(expected.split('\n').map(bare))
    {
        return Err(moved());
    }
    let newline = if lines.iter().any(|line| line.ends_with("\r\n")) {
        "\r\n"
    } else {
        "\n"
    };
    let last = lines[end - 1];
    let last_ending = &last[bare(last).len()..];
    let mut out = String::with_capacity(content.len() + replacement.map_or(0, str::len));
    out.push_str(bom);
    out.extend(lines[..start - 1].iter().copied());
    if let Some(replacement) = replacement {
        let new_lines: Vec<&str> = replacement.split('\n').map(bare).collect();
        out.push_str(&new_lines.join(newline));
        out.push_str(last_ending);
    }
    out.extend(lines[end..].iter().copied());
    Ok(out)
}

impl PrReviewService {
    /// Commits the suggestion to the source branch and returns the commit id.
    pub async fn apply_suggestion(&self, input: ApplyPullRequestSuggestionInput) -> Result<String> {
        let pr = &input.pr;
        let organization = self
            .db
            .resolve_organization(pr.organization_id.as_deref())?;
        if organization.provider_kind != "azdo" {
            return Err(AppError::NotSupported(
                "applying a suggestion is only available for Azure DevOps".into(),
            ));
        }
        let client = client_for_organization(&organization, &self.secrets)?;
        let (detail, branches) = tokio::try_join!(
            client.get_pull_request_detail(&pr.project_id, &pr.repository_id, pr.pull_request_id),
            client.list_branches(&pr.project_id, &pr.repository_id),
        )?;
        if detail.status.as_deref() != Some("active") {
            return Err(AppError::InvalidInput(
                "Only an active pull request can be changed.".into(),
            ));
        }
        if detail.fork_source.is_some() {
            return Err(AppError::NotSupported(
                "the source branch is in a fork; apply the suggestion in Azure DevOps".into(),
            ));
        }
        let tip = branches
            .into_iter()
            .find(|branch| branch.name == detail.source_ref_name)
            .and_then(|branch| branch.object_id)
            .ok_or_else(|| AppError::InvalidInput("The source branch no longer exists.".into()))?;
        let file = client
            .get_item_bytes(
                &pr.project_id,
                &pr.repository_id,
                &input.file_path,
                GitVersionType::Commit,
                &tip,
            )
            .await?;
        let content = String::from_utf8(file.bytes).map_err(|_| {
            AppError::NotSupported("the file is not UTF-8; apply the suggestion by hand".into())
        })?;
        let edited = replace_lines(
            &content,
            input.start_line,
            input.end_line,
            &input.expected,
            input.replacement.as_deref(),
        )?;
        if edited == content {
            return Err(AppError::InvalidInput(
                "The suggestion is already in the file.".into(),
            ));
        }
        let name = input.file_path.rsplit('/').next().unwrap_or_default();
        let comment = format!("Apply suggestion to {name}");
        let edit = FileEditPush {
            ref_name: &detail.source_ref_name,
            old_object_id: &tip,
            path: &input.file_path,
            content: edited.as_bytes(),
            comment: &comment,
        };
        Ok(client
            .push_file_edit(&pr.project_id, &pr.repository_id, edit)
            .await?)
    }
}

#[cfg(test)]
mod tests {
    use super::replace_lines;

    #[test]
    fn keeps_bom_and_crlf_around_the_replaced_lines() {
        let edited =
            replace_lines("\u{feff}a\r\nb\r\nc\r\n", 1, 2, "a\nb", Some("x\ny\nz")).unwrap();
        assert_eq!(edited, "\u{feff}x\r\ny\r\nz\r\nc\r\n");
    }

    #[test]
    fn keeps_a_missing_final_newline_and_tells_deleting_from_a_blank_line() {
        assert_eq!(replace_lines("a\nb", 2, 2, "b", Some("c")).unwrap(), "a\nc");
        assert_eq!(
            replace_lines("a\nb\nc\n", 2, 2, "b", None).unwrap(),
            "a\nc\n"
        );
        assert_eq!(
            replace_lines("a\nb\nc\n", 2, 2, "b", Some("")).unwrap(),
            "a\n\nc\n"
        );
    }

    #[test]
    fn takes_a_first_line_shown_with_its_bom() {
        let edited = replace_lines("\u{feff}a\nb\n", 1, 1, "\u{feff}a", Some("\u{feff}x")).unwrap();
        assert_eq!(edited, "\u{feff}x\nb\n");
    }

    #[test]
    fn refuses_lines_that_no_longer_match() {
        assert!(replace_lines("a\nb\n", 2, 2, "old", Some("c")).is_err());
        assert!(replace_lines("a\n", 2, 2, "b", Some("c")).is_err());
        assert!(replace_lines("a\n", 0, 0, "a", Some("c")).is_err());
    }
}
