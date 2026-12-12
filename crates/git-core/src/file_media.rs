//! Selected-side presentation metadata. Image bytes are never transcoded here.
use super::*;
use base64::Engine;

pub const MAX_PREVIEW_DIMENSION: u32 = 16_384;
pub const MAX_PREVIEW_PIXELS: u64 = 40_000_000;
const MAX_SVG_PREVIEW_BYTES: usize = 4 * 1024 * 1024;
const MAX_TEXT_PREVIEW_BYTES: usize = 1024 * 1024;
const SVG_NAMESPACE: &str = "http://www.w3.org/2000/svg";

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, specta::Type)]
#[serde(rename_all = "camelCase")]
pub enum FileMediaState {
    Absent,
    Text,
    Binary,
    Raster,
    Svg,
    InvalidRaster,
    OverLimit,
    SymbolicLink,
    Submodule,
    Unmerged,
    Unavailable,
    LfsPointer,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, specta::Type)]
#[serde(rename_all = "camelCase")]
pub struct RasterMetadata {
    pub mime: String,
    /// Encoded dimensions; the browser may apply EXIF orientation when displaying.
    pub width: u32,
    pub height: u32,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, specta::Type)]
#[serde(rename_all = "camelCase")]
pub enum FileLfsCacheState {
    PresentBySize,
    Missing,
    SizeMismatch,
    Unknown,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, specta::Type)]
#[serde(rename_all = "camelCase")]
pub enum FileLfsToolState {
    Available,
    Unavailable,
    Unknown,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, specta::Type)]
#[serde(rename_all = "camelCase")]
pub struct FileLfsAvailability {
    pub cache: FileLfsCacheState,
    pub tool: FileLfsToolState,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, specta::Type)]
#[serde(rename_all = "camelCase")]
pub struct FileLfsPointer {
    pub sha256: String,
    pub size: String,
    pub availability: Option<FileLfsAvailability>,
}

#[derive(Clone, PartialEq, Eq, Serialize, specta::Type)]
#[serde(rename_all = "camelCase")]
pub struct FileMediaSide {
    pub label: String,
    pub path: String,
    pub state: FileMediaState,
    pub oid: Option<String>,
    /// Decimal text preserves large declared lengths across the JavaScript boundary.
    pub size: Option<String>,
    pub raster: Option<RasterMetadata>,
    /// Only bounded raster bytes or well-formed SVG documents produce an image URI.
    pub data_url: Option<String>,
    pub lfs: Option<FileLfsPointer>,
    /// UTF-8 source of a bounded Markdown file, for inert rendering in the renderer.
    pub markdown_text: Option<String>,
    /// Complete UTF-8 JSON source; keep ordering, duplicate keys and numeric spelling intact.
    pub json_text: Option<String>,
    pub message: Option<String>,
}

impl std::fmt::Debug for FileMediaSide {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        f.debug_struct("FileMediaSide")
            .field("label", &self.label)
            .field("path", &self.path)
            .field("state", &self.state)
            .field("oid", &self.oid)
            .field("size", &self.size)
            .field("raster", &self.raster)
            .field("lfs", &self.lfs)
            .finish_non_exhaustive()
    }
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, specta::Type)]
#[serde(rename_all = "camelCase")]
pub struct FileMediaComparison {
    pub before: FileMediaSide,
    pub after: FileMediaSide,
}

fn lfs_pointer(bytes: &[u8]) -> Option<FileLfsPointer> {
    if bytes.len() >= 1024 || !bytes.ends_with(b"\n") {
        return None;
    }
    let text = std::str::from_utf8(bytes).ok()?;
    if text.contains('\r') {
        return None;
    }
    let mut rows = text.lines();
    if !matches!(
        rows.next()?,
        "version https://git-lfs.github.com/spec/v1" | "version https://hawser.github.com/spec/v1"
    ) {
        return None;
    }
    let mut previous = "";
    let mut oid = None;
    let mut size = None;
    for row in rows {
        let (key, value) = row.split_once(' ')?;
        if key <= previous
            || key.is_empty()
            || value.is_empty()
            || !key
                .bytes()
                .all(|b| b.is_ascii_lowercase() || b.is_ascii_digit() || matches!(b, b'.' | b'-'))
        {
            return None;
        }
        previous = key;
        match key {
            "oid" => {
                let hash = value.strip_prefix("sha256:")?;
                if hash.len() != 64
                    || !hash
                        .bytes()
                        .all(|b| b.is_ascii_digit() || (b'a'..=b'f').contains(&b))
                {
                    return None;
                }
                oid = Some(hash.to_owned());
            }
            "size" => {
                if !value.bytes().all(|b| b.is_ascii_digit())
                    || (value.len() > 1 && value.starts_with('0'))
                {
                    return None;
                }
                let _: u64 = value.parse().ok()?;
                size = Some(value.to_owned());
            }
            _ => {}
        }
    }
    Some(FileLfsPointer {
        sha256: oid?,
        size: size?,
        availability: None,
    })
}

fn raster_mime(bytes: &[u8]) -> Option<&'static str> {
    // Recognize signatures even when subsequent metadata is broken, so a damaged
    // raster cannot be reported as a successful text/binary preview.
    if bytes.starts_with(b"\x89PNG\r\n\x1a\n") {
        Some("image/png")
    } else if bytes.starts_with(b"\xff\xd8\xff") {
        Some("image/jpeg")
    } else if bytes.starts_with(b"GIF87a") || bytes.starts_with(b"GIF89a") {
        Some("image/gif")
    } else if bytes.starts_with(b"RIFF") && bytes.get(8..12) == Some(b"WEBP") {
        Some("image/webp")
    } else if bytes.starts_with(b"BM")
        && (bytes.len() == 2 || bytes.get(6..10) == Some(&[0, 0, 0, 0]))
    {
        Some("image/bmp")
    } else if bytes.starts_with(b"\0\0\x01\0") {
        Some("image/x-icon")
    } else {
        None
    }
}

/// Accept only well-formed UTF-8 SVG documents in the SVG namespace. SVG stays
/// in an `<img>` image context in the renderer; it is never inserted as markup or
/// opened as a document. In image context browsers disable scripting and external
/// resource loads. Reject DTDs and processing instructions before creating a URI.
fn svg_root(element: &quick_xml::events::BytesStart<'_>) -> bool {
    let qualified_name = element.name();
    if qualified_name.local_name().as_ref() != "svg" {
        return false;
    }
    let qualified_name = qualified_name.as_ref();
    let namespace_attribute = qualified_name.split_once(':').map_or_else(
        || "xmlns".to_owned(),
        |(prefix, _)| format!("xmlns:{prefix}"),
    );
    let mut matched_namespace = false;
    for attribute in element.attributes() {
        let Ok(attribute) = attribute else {
            return false;
        };
        if attribute.key.as_ref() == namespace_attribute {
            // Requiring the canonical literal URI keeps this check strict
            // without expanding attacker-provided XML entities.
            matched_namespace = attribute.value.as_ref() == SVG_NAMESPACE;
        }
    }
    matched_namespace
}

fn is_svg_image(bytes: &[u8]) -> bool {
    if bytes.is_empty() || bytes.len() > MAX_SVG_PREVIEW_BYTES {
        return false;
    }
    let Ok(source) = std::str::from_utf8(bytes) else {
        return false;
    };
    let mut reader = quick_xml::Reader::from_str(source);
    reader.config_mut().trim_text(true);
    let mut saw_root = false;
    let mut root_closed = false;
    let mut depth = 0usize;
    loop {
        match reader.read_event() {
            Ok(quick_xml::events::Event::Start(element)) => {
                if depth == 0 && (saw_root || root_closed) {
                    return false;
                }
                if !saw_root {
                    if !svg_root(&element) {
                        return false;
                    }
                    saw_root = true;
                }
                depth += 1;
            }
            Ok(quick_xml::events::Event::Empty(element)) => {
                if depth == 0 {
                    if saw_root || root_closed || !svg_root(&element) {
                        return false;
                    }
                    saw_root = true;
                    root_closed = true;
                }
            }
            Ok(quick_xml::events::Event::End(_)) => {
                let Some(next_depth) = depth.checked_sub(1) else {
                    return false;
                };
                depth = next_depth;
                if depth == 0 {
                    root_closed = true;
                }
            }
            Ok(quick_xml::events::Event::DocType(_) | quick_xml::events::Event::PI(_)) => {
                return false;
            }
            Ok(quick_xml::events::Event::Decl(_)) if saw_root => return false,
            Ok(quick_xml::events::Event::Text(text))
                if depth == 0 && !text.as_ref().trim().is_empty() =>
            {
                return false;
            }
            Ok(quick_xml::events::Event::CData(_)) if depth == 0 => return false,
            Ok(quick_xml::events::Event::Eof) => return saw_root && root_closed && depth == 0,
            Ok(_) => {}
            Err(_) => return false,
        }
    }
}

fn is_markdown_path(path: &str) -> bool {
    path.rsplit_once('.').is_some_and(|(_, extension)| {
        ["md", "markdown", "mdown", "mkd"]
            .iter()
            .any(|known| extension.eq_ignore_ascii_case(known))
    })
}

fn present(side: FileComparisonSide) -> FileMediaSide {
    let mut result = FileMediaSide {
        label: side.label,
        path: side.path,
        state: FileMediaState::Unavailable,
        oid: None,
        size: None,
        raster: None,
        data_url: None,
        lfs: None,
        markdown_text: None,
        json_text: None,
        message: None,
    };
    let content = match side.content {
        FileComparisonValue::Available(content) => content,
        FileComparisonValue::Unavailable(error) => {
            result.message = Some(error.message);
            return result;
        }
    };
    result.oid = content.oid;
    result.size = content.size.map(|size| size.to_string());
    result.state = match content.kind {
        FileContentKind::Absent => FileMediaState::Absent,
        FileContentKind::SymbolicLink => FileMediaState::SymbolicLink,
        FileContentKind::Submodule => FileMediaState::Submodule,
        FileContentKind::Unmerged => FileMediaState::Unmerged,
        FileContentKind::Regular => FileMediaState::Binary,
    };
    if content.kind != FileContentKind::Regular {
        return result;
    }
    if content.over_limit {
        result.state = FileMediaState::OverLimit;
        result.message = Some("File exceeds the 8 MiB preview byte limit.".into());
        return result;
    }
    let Some(bytes) = content.bytes else {
        result.state = FileMediaState::Unavailable;
        result.message = Some("Complete selected file bytes are unavailable.".into());
        return result;
    };
    if bytes.len() > MAX_FILE_CONTENT_BYTES || content.size != Some(bytes.len() as u64) {
        result.state = FileMediaState::Unavailable;
        result.message = Some("Selected file bytes do not match their bounded metadata.".into());
        return result;
    }
    if let Some(pointer) = lfs_pointer(&bytes) {
        result.state = FileMediaState::LfsPointer;
        result.lfs = Some(pointer);
        result.message =
            Some("Git LFS pointer. Preview does not fetch or materialize its object.".into());
        return result;
    }
    if let Some(mime) = raster_mime(&bytes) {
        result.state = FileMediaState::InvalidRaster;
        match imagesize::blob_size(&bytes) {
            Ok(dimensions) => {
                let width = u32::try_from(dimensions.width).unwrap_or(u32::MAX);
                let height = u32::try_from(dimensions.height).unwrap_or(u32::MAX);
                result.raster = Some(RasterMetadata {
                    mime: mime.into(),
                    width,
                    height,
                });
                if width == 0 || height == 0 {
                    result.message = Some("Image dimensions are invalid.".into());
                } else if width > MAX_PREVIEW_DIMENSION
                    || height > MAX_PREVIEW_DIMENSION
                    || u64::from(width) * u64::from(height) > MAX_PREVIEW_PIXELS
                {
                    result.state = FileMediaState::OverLimit;
                    result.message = Some(
                        "Image exceeds the 16,384-pixel edge or 40-million-pixel preview limit."
                            .into(),
                    );
                } else {
                    result.state = FileMediaState::Raster;
                    result.data_url = Some(format!(
                        "data:{mime};base64,{}",
                        base64::engine::general_purpose::STANDARD.encode(bytes)
                    ));
                }
            }
            Err(_) => result.message = Some("Image metadata is incomplete or invalid.".into()),
        }
        return result;
    }
    if is_svg_image(&bytes) {
        result.state = FileMediaState::Svg;
        result.data_url = Some(format!(
            "data:image/svg+xml;base64,{}",
            base64::engine::general_purpose::STANDARD.encode(bytes)
        ));
        return result;
    }
    if !bytes.contains(&0)
        && let Ok(text) = std::str::from_utf8(&bytes)
    {
        result.state = FileMediaState::Text;
        if is_markdown_path(&result.path) && bytes.len() <= MAX_TEXT_PREVIEW_BYTES {
            result.markdown_text = Some(text.to_owned());
        } else if Path::new(&result.path)
            .extension()
            .is_some_and(|ext| ext.eq_ignore_ascii_case("json"))
        {
            if bytes.len() <= MAX_TEXT_PREVIEW_BYTES {
                result.json_text = Some(text.to_owned());
            } else {
                result.message = Some("JSON exceeds the 1 MiB structured preview limit.".into());
            }
        }
    }
    result
}

// Do not run `git lfs env`: even a fresh repository gets cache directories
// created by that command. Resolve only the configured primary cache; reference
// stores and the server are outside this inspection.
fn primary_lfs_objects(path: &Path) -> Option<PathBuf> {
    let (storage, truncated) = run_git_with_stdout_limit(
        path,
        &["config", "--null", "--get", "lfs.storage"],
        16 * 1024,
    )
    .ok()?;
    if truncated {
        return None;
    }
    let storage = match storage.status.code()? {
        0 => PathBuf::from(std::str::from_utf8(storage.stdout.strip_suffix(b"\0")?).ok()?),
        1 if storage.stdout.is_empty() => PathBuf::new(),
        _ => return None,
    };
    if storage.is_absolute() {
        return Some(storage.join("objects"));
    }
    let (common, truncated) = run_git_with_stdout_limit(
        path,
        &["rev-parse", "--path-format=absolute", "--git-common-dir"],
        16 * 1024,
    )
    .ok()?;
    if truncated || !common.status.success() {
        return None;
    }
    let common = Path::new(std::str::from_utf8(common.stdout.strip_suffix(b"\n")?).ok()?);
    if !common.is_absolute() {
        return None;
    }
    let storage = if storage.as_os_str().is_empty() {
        Path::new("lfs")
    } else {
        &storage
    };
    Some(common.join(storage).join("objects"))
}

fn primary_lfs_cache_state(objects: Option<&Path>, pointer: &FileLfsPointer) -> FileLfsCacheState {
    use FileLfsCacheState::*;
    let (Some(objects), Ok(size)) = (objects, pointer.size.parse::<u64>()) else {
        return Unknown;
    };
    let hash = &pointer.sha256;
    let object = objects.join(&hash[..2]).join(&hash[2..4]).join(hash);
    if object
        .components()
        .any(|component| matches!(component, std::path::Component::ParentDir))
    {
        return Unknown;
    }
    let mut current = PathBuf::new();
    for component in object.components() {
        current.push(component);
        if matches!(component, std::path::Component::Prefix(_)) {
            continue;
        }
        match fs::symlink_metadata(&current) {
            Ok(entry) if current == object && entry.is_file() => {
                return if entry.len() == size {
                    PresentBySize
                } else {
                    SizeMismatch
                };
            }
            Ok(entry) if current != object && entry.is_dir() => {}
            Err(error) if error.kind() == std::io::ErrorKind::NotFound => return Missing,
            _ => return Unknown,
        }
    }
    Unknown
}

pub fn read_file_media(
    path: &Path,
    request: &FileComparisonRequest,
    cancellation: &CancellationToken,
) -> Result<FileMediaComparison, AppError> {
    let content = read_file_comparison(path, request, cancellation)?;
    let mut before = present(content.before);
    if cancellation.is_cancelled() {
        return Err(operation_cancelled());
    }
    let mut after = present(content.after);
    if before.lfs.is_some() || after.lfs.is_some() {
        git_cancellation::with(Some(cancellation), || {
            git_cancellation::inspect_within(LFS_SNAPSHOT_BUDGET, || {
                without_lazy_fetch(|| {
                    let objects = primary_lfs_objects(path);
                    let tool = match ensure_lfs_available(path) {
                        Ok(()) => FileLfsToolState::Available,
                        Err(error) if error.kind == "lfsUnavailable" => {
                            FileLfsToolState::Unavailable
                        }
                        Err(_) => FileLfsToolState::Unknown,
                    };
                    for pointer in [&mut before.lfs, &mut after.lfs].into_iter().flatten() {
                        pointer.availability = Some(FileLfsAvailability {
                            cache: primary_lfs_cache_state(objects.as_deref(), pointer),
                            tool,
                        });
                    }
                })
            })
        });
    }
    if cancellation.is_cancelled() {
        return Err(operation_cancelled());
    }
    Ok(FileMediaComparison { before, after })
}

#[cfg(test)]
#[path = "file_media_tests.rs"]
mod tests;
