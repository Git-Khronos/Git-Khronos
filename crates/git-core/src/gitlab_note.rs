//! Separate opt-in authority for one reviewed top-level merge request comment.
use super::{GitLabHttpsTransport, RESPONSE_LIMIT, with_cancellation};
use crate::{
    AppError, CancellationToken, GitLabInstance, gitlab_merge_requests::GitLabMergeRequestDetails,
    hosted_repositories,
};
use reqwest::header::{ACCEPT, CONTENT_TYPE};
use serde_json::{Value, json};

pub struct GitLabNoteWriter(GitLabHttpsTransport);

pub fn invalid_note() -> AppError {
    AppError::new(
        "gitlabNoteRefused",
        "Review the current GitLab account and merge request. Enter a plain comment of up to 64 KiB without slash commands.",
        None,
    )
}

pub fn uncertain_note() -> AppError {
    AppError::new(
        "gitlabNoteUncertain",
        "The comment may already be on GitLab. Inspect the merge request before preparing another comment. Nothing was retried.",
        None,
    )
}

pub fn validate_note(details: &GitLabMergeRequestDetails, body: &str) -> Result<(), AppError> {
    if details.global_id.is_none()
        || details.project.archived
        || body.trim().is_empty()
        || body.len() > 65536
        || body
            .chars()
            .any(|c| c.is_control() && !matches!(c, '\n' | '\t'))
        || body.lines().any(|line| line.trim_start().starts_with('/'))
    {
        return Err(invalid_note());
    }
    Ok(())
}

pub(crate) fn confirmation(
    value: &Value,
    details: &GitLabMergeRequestDetails,
    body: &str,
) -> Result<String, AppError> {
    let id = |v: &Value| hosted_repositories::id(v).map_err(|_| uncertain_note());
    if value["body"] != body
        || value["noteable_type"] != "MergeRequest"
        || value["system"] != false
        || id(&value["project_id"])? != details.project.id
        || id(&value["author"]["id"])? != details.account.id
        || Some(id(&value["noteable_id"])?) != details.global_id
        || id(&value["noteable_iid"])? != details.entry.iid
    {
        return Err(uncertain_note());
    }
    id(&value["id"])
}

impl GitLabNoteWriter {
    pub fn new(instance: GitLabInstance, token: &str) -> Result<Self, AppError> {
        Ok(Self(GitLabHttpsTransport::new(instance, token)?))
    }

    pub fn submit(
        &mut self,
        details: &GitLabMergeRequestDetails,
        body: &str,
        cancellation: &CancellationToken,
    ) -> Result<String, AppError> {
        validate_note(details, body)?;
        let inner = &mut self.0;
        if details.account.origin != inner.instance.origin() || cancellation.is_cancelled() {
            return Err(invalid_note());
        }
        let project = details
            .project
            .id
            .parse::<u64>()
            .map_err(|_| invalid_note())?;
        let iid = details
            .entry
            .iid
            .parse::<u64>()
            .map_err(|_| invalid_note())?;
        if project == 0 || iid == 0 {
            return Err(invalid_note());
        }
        if let Some((start, seconds)) = inner.limited {
            let remaining = seconds.saturating_sub(start.elapsed().as_secs());
            if remaining > 0 {
                return Err(super::limited(remaining));
            }
            inner.limited = None;
        }
        let url = url::Url::parse(&format!(
            "{}/api/v4/projects/{project}/merge_requests/{iid}/notes",
            inner.instance.origin()
        ))
        .map_err(|_| invalid_note())?;
        let request = inner
            .client
            .post(url.clone())
            .header("PRIVATE-TOKEN", inner.credential.clone())
            .header(ACCEPT, "application/json")
            .header(CONTENT_TYPE, "application/json")
            .body(json!({"body":body}).to_string())
            .build()
            .map_err(|_| invalid_note())?;
        let runtime = inner.runtime.as_ref().ok_or_else(invalid_note)?;
        runtime
            .block_on(with_cancellation(
                async {
                    let mut response = inner
                        .client
                        .execute(request)
                        .await
                        .map_err(|_| uncertain_note())?;
                    if response.status() == reqwest::StatusCode::TOO_MANY_REQUESTS {
                        let seconds = response
                            .headers()
                            .get(reqwest::header::RETRY_AFTER)
                            .and_then(|v| v.to_str().ok())
                            .and_then(|v| v.parse::<u64>().ok())
                            .unwrap_or(60)
                            .max(1);
                        inner.limited = Some((std::time::Instant::now(), seconds));
                    }
                    if response.url() != &url
                        || response.status() != reqwest::StatusCode::CREATED
                        || response
                            .content_length()
                            .is_some_and(|n| n > RESPONSE_LIMIT as u64)
                    {
                        return Err(uncertain_note());
                    }
                    let mut bytes = Vec::new();
                    while let Some(chunk) = response.chunk().await.map_err(|_| uncertain_note())? {
                        if chunk.len() > RESPONSE_LIMIT - bytes.len() {
                            return Err(uncertain_note());
                        }
                        bytes.extend_from_slice(&chunk);
                    }
                    confirmation(
                        &serde_json::from_slice(&bytes).map_err(|_| uncertain_note())?,
                        details,
                        body,
                    )
                },
                cancellation,
            ))
            .map_err(|_| uncertain_note())
    }
}
