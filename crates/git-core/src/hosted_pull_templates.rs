//! Read-only repository templates pinned to the target repository's published ref.
use super::hosting::repository_for_remote;
use super::hosting_writes::{CliTransport, Transport, encode_segment};
use super::*;
use base64::{Engine as _, engine::general_purpose::STANDARD};
use serde_json::Value;

const DIRECTORIES: [&str; 3] = [".github", "docs", ""];
const MULTIPLE: &str = "PULL_REQUEST_TEMPLATE";
const SINGLE: &str = "pull_request_template.md";
const MAX_BYTES: u64 = 65_536;
const MAX_TEMPLATES: usize = 100;

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize, specta::Type)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct HostedPullTemplateSource {
    pub repository: String,
    pub repository_id: String,
    pub account_id: String,
    pub branch: String,
    pub revision: String,
}

#[derive(Debug, Deserialize, specta::Type)]
#[serde(tag = "kind", rename_all = "camelCase", deny_unknown_fields)]
pub enum HostedPullTemplateQuery {
    List,
    Preview {
        source: HostedPullTemplateSource,
        path: String,
    },
}

#[derive(Debug, Serialize, specta::Type)]
#[serde(tag = "kind", rename_all = "camelCase")]
pub enum HostedPullTemplateResult {
    List {
        source: HostedPullTemplateSource,
        paths: Vec<String>,
    },
    Preview {
        source: HostedPullTemplateSource,
        path: String,
        body: String,
    },
}

fn unavailable() -> AppError {
    AppError::new(
        "hostedPullTemplateUnavailable",
        "GitHub did not return verifiable repository template data.",
        Some("Reload the templates or continue writing the description manually."),
    )
}

fn limited() -> AppError {
    AppError::new(
        "hostingLimit",
        "The repository template response exceeded the preview limit.",
        Some("Inspect the repository on GitHub or continue writing the description manually."),
    )
}

fn changed() -> AppError {
    AppError::new(
        "staleHostedPullTemplates",
        "The template repository, GitHub account or default branch changed.",
        Some("Reload the repository templates before using one."),
    )
}

fn safe_name(value: &str) -> bool {
    !value.is_empty()
        && value.len() <= 255
        && !matches!(value, "." | "..")
        && !value.contains(['/', '\\'])
        && !value.chars().any(char::is_control)
}

fn markdown(name: &str) -> bool {
    safe_name(name) && name.to_ascii_lowercase().ends_with(".md")
}

fn selection(path: &str) -> Option<(&str, bool, &str)> {
    for directory in DIRECTORIES {
        let local = if directory.is_empty() {
            Some(path)
        } else {
            path.strip_prefix(directory)
                .and_then(|rest| rest.strip_prefix('/'))
        };
        if let Some(local) = local {
            if safe_name(local) && local.eq_ignore_ascii_case(SINGLE) {
                return Some((directory, false, local));
            }
            if let Some((folder, file)) = local.split_once('/')
                && folder == MULTIPLE
                && markdown(file)
            {
                return Some((directory, true, file));
            }
        }
    }
    None
}

fn positive_id(value: &Value) -> Result<String, AppError> {
    value
        .as_u64()
        .filter(|id| *id != 0)
        .map(|id| id.to_string())
        .ok_or_else(unavailable)
}

fn oid(value: &Value) -> Result<&str, AppError> {
    value
        .as_str()
        .filter(|value| {
            value.len() == 40
                && value
                    .bytes()
                    .all(|b| b.is_ascii_digit() || (b'a'..=b'f').contains(&b))
        })
        .ok_or_else(unavailable)
}

fn verified_source(
    repository: &str,
    transport: &mut impl Transport,
) -> Result<(HostedPullTemplateSource, String), AppError> {
    let account_id = positive_id(&transport.get("user")?["id"])?;
    let data = transport.get(&format!("repos/{repository}"))?;
    if !data["full_name"]
        .as_str()
        .is_some_and(|name| name.eq_ignore_ascii_case(repository))
    {
        return Err(changed());
    }
    let repository_id = positive_id(&data["id"])?;
    let branch = data["default_branch"]
        .as_str()
        .filter(|name| {
            !name.is_empty()
                && name.len() <= 1024
                && !matches!(*name, "." | "..")
                && !name.chars().any(char::is_control)
        })
        .ok_or_else(unavailable)?;
    let target = transport.get(&format!(
        "repos/{repository}/branches/{}",
        encode_segment(branch)
    ))?;
    if target["name"].as_str() != Some(branch) {
        return Err(changed());
    }
    let revision = oid(&target["commit"]["sha"])?;
    let tree = oid(&target["commit"]["commit"]["tree"]["sha"])?;
    Ok((
        HostedPullTemplateSource {
            repository: repository.to_owned(),
            repository_id,
            account_id,
            branch: branch.to_owned(),
            revision: revision.to_owned(),
        },
        tree.to_owned(),
    ))
}

fn tree(
    repository: &str,
    hash: &str,
    transport: &mut impl Transport,
) -> Result<Vec<Value>, AppError> {
    let data = transport.get(&format!("repos/{repository}/git/trees/{hash}"))?;
    if oid(&data["sha"])? != hash {
        return Err(unavailable());
    }
    if data["truncated"].as_bool() != Some(false) {
        return Err(limited());
    }
    match data {
        Value::Object(mut object) => match object.remove("tree") {
            Some(Value::Array(entries)) => Ok(entries),
            _ => Err(unavailable()),
        },
        _ => Err(unavailable()),
    }
}

fn entry<'a>(entries: &'a [Value], name: &str) -> Result<Option<&'a Value>, AppError> {
    let mut matches = entries
        .iter()
        .filter(|item| item["path"].as_str() == Some(name));
    let found = matches.next();
    if matches.next().is_some() {
        Err(unavailable())
    } else {
        Ok(found)
    }
}

fn subtree<'a>(entries: &'a [Value], name: &str) -> Result<Option<&'a str>, AppError> {
    entry(entries, name)?
        .filter(|item| item["type"] == "tree" && item["mode"] == "040000")
        .map(|item| oid(&item["sha"]))
        .transpose()
}

fn eligible(item: &Value) -> bool {
    item["type"] == "blob"
        && matches!(item["mode"].as_str(), Some("100644" | "100755"))
        && item["size"].as_u64().is_some_and(|size| size <= MAX_BYTES)
}

fn list(
    source: HostedPullTemplateSource,
    root: &[Value],
    transport: &mut impl Transport,
) -> Result<HostedPullTemplateResult, AppError> {
    let mut paths = Vec::new();
    let mut add = |item: &Value, parent: &str, name: &str| -> Result<(), AppError> {
        if eligible(item) {
            oid(&item["sha"])?;
            if paths.len() == MAX_TEMPLATES {
                return Err(limited());
            }
            paths.push(format!("{parent}{name}"));
        }
        Ok(())
    };
    for directory in DIRECTORIES {
        let descendants;
        let (prefix, items) = if directory.is_empty() {
            (String::new(), root)
        } else if let Some(hash) = subtree(root, directory)? {
            descendants = tree(&source.repository, hash, transport)?;
            (format!("{directory}/"), descendants.as_slice())
        } else {
            continue;
        };
        for item in items {
            if let Some(name) = item["path"]
                .as_str()
                .filter(|name| name.eq_ignore_ascii_case(SINGLE))
            {
                add(item, &prefix, name)?;
            }
        }
        if let Some(hash) = subtree(items, MULTIPLE)? {
            let multiple = tree(&source.repository, hash, transport)?;
            let parent = format!("{prefix}{MULTIPLE}/");
            for item in multiple {
                if let Some(name) = item["path"].as_str().filter(|name| markdown(name)) {
                    add(&item, &parent, name)?;
                }
            }
        }
    }
    paths.sort_unstable();
    if paths.windows(2).any(|pair| pair[0] == pair[1]) {
        return Err(unavailable());
    }
    Ok(HostedPullTemplateResult::List { source, paths })
}

fn preview(
    source: HostedPullTemplateSource,
    root: &[Value],
    path: String,
    transport: &mut impl Transport,
) -> Result<HostedPullTemplateResult, AppError> {
    let (directory, multiple, name) = selection(&path).ok_or_else(unavailable)?;
    let descendants;
    let items = if directory.is_empty() {
        root
    } else {
        descendants = tree(
            &source.repository,
            subtree(root, directory)?.ok_or_else(unavailable)?,
            transport,
        )?;
        &descendants
    };
    let folder;
    let items = if multiple {
        folder = tree(
            &source.repository,
            subtree(items, MULTIPLE)?.ok_or_else(unavailable)?,
            transport,
        )?;
        &folder
    } else {
        items
    };
    let item = entry(items, name)?
        .filter(|item| eligible(item))
        .ok_or_else(unavailable)?;
    let hash = oid(&item["sha"])?;
    let blob = transport.get(&format!("repos/{}/git/blobs/{hash}", source.repository))?;
    if oid(&blob["sha"])? != hash || blob["encoding"] != "base64" || blob["size"] != item["size"] {
        return Err(unavailable());
    }
    let encoded = blob["content"].as_str().ok_or_else(unavailable)?;
    if encoded.len() as u64 > MAX_BYTES * 2 {
        return Err(limited());
    }
    let bytes = STANDARD
        .decode(encoded.replace(['\n', '\r'], ""))
        .map_err(|_| unavailable())?;
    if blob["size"].as_u64() != Some(bytes.len() as u64)
        || gix::objs::compute_hash(gix::hash::Kind::Sha1, gix::objs::Kind::Blob, &bytes)
            .map_err(|_| unavailable())?
            .to_hex()
            .to_string()
            != hash
        || bytes.contains(&0)
    {
        return Err(unavailable());
    }
    let body = String::from_utf8(bytes).map_err(|_| unavailable())?;
    Ok(HostedPullTemplateResult::Preview { source, path, body })
}

fn load_with(
    repository: &str,
    query: HostedPullTemplateQuery,
    transport: &mut impl Transport,
) -> Result<HostedPullTemplateResult, AppError> {
    if let HostedPullTemplateQuery::Preview { source, path } = &query
        && (source.repository != repository || selection(path).is_none())
    {
        return Err(changed());
    }
    let (source, root) = verified_source(repository, transport)?;
    if let HostedPullTemplateQuery::Preview {
        source: expected, ..
    } = &query
        && &source != expected
    {
        return Err(changed());
    }
    let root = tree(repository, &root, transport)?;
    match query {
        HostedPullTemplateQuery::List => list(source, &root, transport),
        HostedPullTemplateQuery::Preview { path, .. } => preview(source, &root, path, transport),
    }
}

pub fn load_hosted_pull_templates(
    path: &Path,
    remote: &str,
    query: HostedPullTemplateQuery,
    cancellation: &CancellationToken,
) -> Result<HostedPullTemplateResult, AppError> {
    let repository = repository_for_remote(path, remote)?;
    let result = load_with(&repository, query, &mut CliTransport::new(cancellation)?)?;
    if repository_for_remote(path, remote)? != repository {
        return Err(changed());
    }
    Ok(result)
}

#[cfg(test)]
#[path = "hosted_pull_templates_tests.rs"]
mod tests;
