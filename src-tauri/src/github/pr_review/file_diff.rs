use super::*;

/// The text of one side of a diff, or why it has none, as the Azure DevOps
/// path reports it.
type FileSide = (Option<String>, Option<String>);

pub async fn get_file_diff(
    organization: &Organization,
    secrets: &SecretStore,
    input: GetPullRequestFileDiffInput,
) -> Result<PrFileDiff> {
    let client = client(organization, secrets)?;
    load_file_diff(&client, input).await
}

pub(super) async fn load_file_diff(
    client: &GitHubClient,
    input: GetPullRequestFileDiffInput,
) -> Result<PrFileDiff> {
    let (owner, repo) = split_owner_repo(&input.pr.repository_id)?;
    let base_path = input.original_path.as_deref().unwrap_or(&input.file_path);

    let base = async {
        if input.change_type == "add" {
            return Ok((None, None));
        }
        match input.base_commit_id.as_deref() {
            Some(sha) => file_side(client, &owner, &repo, base_path, sha).await,
            None => Ok((None, Some("base commit unavailable".to_string()))),
        }
    };
    let target = async {
        if input.change_type == "delete" {
            return Ok((None, None));
        }
        match input.target_commit_id.as_deref() {
            Some(sha) => file_side(client, &owner, &repo, &input.file_path, sha).await,
            None => Ok((None, Some("target commit unavailable".to_string()))),
        }
    };
    let ((base_content, base_unavailable_reason), (target_content, target_unavailable_reason)) =
        tokio::try_join!(base, target)?;

    Ok(PrFileDiff {
        file_path: input.file_path,
        base_content,
        target_content,
        base_unavailable_reason,
        target_unavailable_reason,
    })
}

async fn file_side(
    client: &GitHubClient,
    owner: &str,
    repo: &str,
    path: &str,
    sha: &str,
) -> Result<FileSide> {
    Ok(
        match client.get_file_content(owner, repo, path, sha).await? {
            FileContent::Text(text) => (Some(text), None),
            FileContent::Missing => (None, Some("missing".to_string())),
            FileContent::Binary => (None, Some("binary".to_string())),
        },
    )
}
