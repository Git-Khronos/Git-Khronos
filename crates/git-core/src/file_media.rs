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
    Verified,
    Missing,
    SizeMismatch,
    HashMismatch,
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

/// Admit a small static drawing vocabulary, not arbitrary SVG documents.
/// No style sheets, resource references, event handlers or embedded documents.
/// Keep the original bytes in an image context; never rewrite repository data.
fn svg_dimensions(width: f64, height: f64) -> bool {
    let edge = f64::from(MAX_PREVIEW_DIMENSION);
    width > 0.0
        && height > 0.0
        && width <= edge
        && height <= edge
        && width.ceil() * height.ceil() <= MAX_PREVIEW_PIXELS as f64
}

fn svg_view_box(value: &str) -> bool {
    let mut values = value
        .split(|c: char| c.is_ascii_whitespace() || c == ',')
        .filter(|part| !part.is_empty())
        .map(|part| part.parse::<f64>());
    matches!((values.next(), values.next(), values.next(), values.next(), values.next()),
        (Some(Ok(x)), Some(Ok(y)), Some(Ok(w)), Some(Ok(h)), None)
            if x.is_finite() && y.is_finite() && svg_dimensions(w, h))
}

fn svg_element(element: &quick_xml::events::BytesStart<'_>, root: bool) -> bool {
    let name = element.name();
    if root {
        if name.local_name().as_ref() != "svg" {
            return false;
        }
    } else if !matches!(
        name.as_ref(),
        "g" | "rect"
            | "circle"
            | "ellipse"
            | "line"
            | "path"
            | "polygon"
            | "polyline"
            | "title"
            | "desc"
            | "text"
            | "tspan"
    ) {
        return false;
    }
    let namespace = name
        .as_ref()
        .split_once(':')
        .map(|(prefix, _)| format!("xmlns:{prefix}"));
    let mut matched = false;
    let mut width = None;
    let mut height = None;
    for (index, attr) in element.attributes().enumerate() {
        let Ok(attr) = attr else {
            return false;
        };
        let value = attr.value.as_ref();
        if index >= 64 || value.contains('&') {
            return false;
        }
        match attr.key.as_ref() {
            key if root && key == namespace.as_deref().unwrap_or("xmlns") => {
                matched = value == SVG_NAMESPACE;
            }
            "viewBox" if root => {
                if !svg_view_box(value) {
                    return false;
                }
            }
            key @ ("width" | "height") if root => {
                let Ok(size) = value.strip_suffix("px").unwrap_or(value).parse::<f64>() else {
                    return false;
                };
                if key == "width" {
                    width = Some(size);
                } else {
                    height = Some(size);
                }
            }
            "fill" | "stroke" | "color" => {
                // Named colors and hex only. Never resolve a paint server.
                if !value
                    .strip_prefix('#')
                    .unwrap_or(value)
                    .bytes()
                    .all(|c| c.is_ascii_alphanumeric())
                {
                    return false;
                }
            }
            "id"
            | "class"
            | "role"
            | "aria-label"
            | "aria-hidden"
            | "preserveAspectRatio"
            | "version"
            | "d"
            | "points"
            | "transform"
            | "x"
            | "y"
            | "x1"
            | "x2"
            | "y1"
            | "y2"
            | "width"
            | "height"
            | "cx"
            | "cy"
            | "r"
            | "rx"
            | "ry"
            | "opacity"
            | "fill-opacity"
            | "fill-rule"
            | "stroke-opacity"
            | "stroke-width"
            | "stroke-linecap"
            | "stroke-linejoin"
            | "stroke-dasharray"
            | "stroke-dashoffset"
            | "stroke-miterlimit"
            | "font-size"
            | "text-anchor" => {}
            _ => return false,
        }
    }
    !root
        || (matched
            && match (width, height) {
                (None, None) => true, // viewport determined by the image container
                (Some(w), Some(h)) => svg_dimensions(w, h),
                _ => false,
            })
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
    reader.config_mut().expand_empty_elements = true;
    let mut saw_root = false;
    let mut declared = false;
    let mut elements = 0usize;
    let mut depth = 0usize;
    use quick_xml::events::Event;
    loop {
        match reader.read_event() {
            Ok(Event::Start(element)) => {
                elements += 1;
                if elements > 32768
                    || depth >= 64
                    || (depth == 0 && saw_root)
                    || !svg_element(&element, depth == 0)
                {
                    return false;
                }
                saw_root = true;
                depth += 1;
            }
            Ok(Event::End(_)) => {
                let Some(next_depth) = depth.checked_sub(1) else {
                    return false;
                };
                depth = next_depth;
            }
            Ok(Event::Decl(decl)) if !saw_root && !declared => {
                if let Some(encoding) = decl.encoding()
                    && !encoding.is_ok_and(|value| value.eq_ignore_ascii_case("utf-8"))
                {
                    return false;
                }
                declared = true;
            }
            Ok(Event::Comment(_)) => {}
            Ok(Event::Text(text)) if depth > 0 || text.as_ref().trim().is_empty() => {}
            Ok(Event::Eof) => return saw_root && depth == 0,
            Ok(_) => return false,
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

fn data_url(mime: &str, bytes: &[u8]) -> Option<String> {
    Some(format!(
        "data:{mime};base64,{}",
        base64::engine::general_purpose::STANDARD.encode(bytes)
    ))
}

type RasterSink<'a> = dyn FnMut(&str, &[u8]) -> Option<String> + 'a;

#[cfg(test)]
fn present(side: FileComparisonSide) -> FileMediaSide {
    present_with_raster(side, &mut data_url)
}

fn present_with_raster(side: FileComparisonSide, raster: &mut RasterSink<'_>) -> FileMediaSide {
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
    if present_image(&mut result, &bytes, raster) {
        return result;
    }
    if Path::new(&result.path)
        .extension()
        .is_some_and(|ext| ext.eq_ignore_ascii_case("svg"))
        || bytes.starts_with(b"<svg")
    {
        result.message = Some("SVG preview unavailable. Only static drawings up to 4 MiB, 16,384 pixels per edge and 40 million pixels are supported.".into());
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

fn present_image(result: &mut FileMediaSide, bytes: &[u8], raster: &mut RasterSink<'_>) -> bool {
    if let Some(mime) = raster_mime(bytes) {
        result.state = FileMediaState::InvalidRaster;
        match imagesize::blob_size(bytes) {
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
                    result.data_url = raster(mime, bytes);
                }
            }
            Err(_) => result.message = Some("Image metadata is incomplete or invalid.".into()),
        }
        return true;
    }
    if is_svg_image(bytes) {
        result.state = FileMediaState::Svg;
        result.data_url = data_url("image/svg+xml", bytes);
        return true;
    }
    false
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
    let common = git_absolute_path(&common.stdout).ok()?;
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

fn lfs_object_path(objects: &Path, pointer: &FileLfsPointer) -> PathBuf {
    let hash = &pointer.sha256;
    objects.join(&hash[..2]).join(&hash[2..4]).join(hash)
}

fn primary_lfs_cache_state(objects: Option<&Path>, pointer: &FileLfsPointer) -> FileLfsCacheState {
    use FileLfsCacheState::*;
    let (Some(objects), Ok(size)) = (objects, pointer.size.parse::<u64>()) else {
        return Unknown;
    };
    let object = lfs_object_path(objects, pointer);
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
            Ok(entry)
                if current == object
                    && entry.is_file()
                    && !repository_files::is_link_or_reparse_point(&entry) =>
            {
                return if entry.len() == size {
                    PresentBySize
                } else {
                    SizeMismatch
                };
            }
            Ok(entry)
                if current != object
                    && entry.is_dir()
                    && !repository_files::is_link_or_reparse_point(&entry) => {}
            Err(error) if error.kind() == std::io::ErrorKind::NotFound => return Missing,
            _ => return Unknown,
        }
    }
    Unknown
}

/// Open no cache path component through a symbolic link. In particular do not
/// open a FIFO or device as image content if a cache entry is replaced.
#[cfg(unix)]
fn with_lfs_cache_file<T>(path: &Path, action: impl FnOnce(fs::File) -> Option<T>) -> Option<T> {
    use rustix::fs::{AtFlags, FileType, Mode, OFlags, openat, statat};
    use std::os::unix::fs::MetadataExt;
    let directory = file_content::worktree::absolute(path.parent()?).ok()?;
    let name = path.file_name()?;
    let expected = statat(&directory, name, AtFlags::SYMLINK_NOFOLLOW).ok()?;
    if FileType::from_raw_mode(expected.st_mode) != FileType::RegularFile {
        return None;
    }
    let file = fs::File::from(
        openat(
            &directory,
            name,
            OFlags::RDONLY | OFlags::NONBLOCK | OFlags::NOFOLLOW | OFlags::CLOEXEC,
            Mode::empty(),
        )
        .ok()?,
    );
    let actual = file.metadata().ok()?;
    if !actual.is_file()
        || actual.dev() as i128 != expected.st_dev as i128
        || actual.ino() as i128 != expected.st_ino as i128
    {
        return None;
    }
    action(file)
}

#[cfg(windows)]
fn with_lfs_cache_file<T>(path: &Path, action: impl FnOnce(fs::File) -> Option<T>) -> Option<T> {
    use std::os::windows::fs::OpenOptionsExt;
    use std::path::{Component, Prefix};
    const SHARE_READ: u32 = 0x0000_0001;
    const SHARE_WRITE: u32 = 0x0000_0002;
    const BACKUP_SEMANTICS: u32 = 0x0200_0000;
    const OPEN_REPARSE_POINT: u32 = 0x0020_0000;
    let mut components = path.parent()?.components();
    let Component::Prefix(prefix) = components.next()? else {
        return None;
    };
    if !matches!(prefix.kind(), Prefix::Disk(_) | Prefix::VerbatimDisk(_))
        || components.next()? != Component::RootDir
    {
        return None;
    }
    let mut parent = PathBuf::from(prefix.as_os_str());
    parent.push(std::path::MAIN_SEPARATOR_STR);
    // Open and hold each directory without delete sharing, so later
    // path lookups cannot follow a swapped directory or reparse point.
    let mut guards = Vec::new();
    let mut guard = |directory: &Path| -> Option<()> {
        let handle = fs::OpenOptions::new()
            .read(true)
            .share_mode(SHARE_READ | SHARE_WRITE)
            .custom_flags(BACKUP_SEMANTICS | OPEN_REPARSE_POINT)
            .open(directory)
            .ok()?;
        let metadata = handle.metadata().ok()?;
        if !metadata.is_dir() || repository_files::is_link_or_reparse_point(&metadata) {
            return None;
        }
        guards.push(handle);
        Some(())
    };
    guard(&parent)?;
    for item in components {
        let Component::Normal(name) = item else {
            return None;
        };
        if !name.eq_ignore_ascii_case(".git") && repository_files::unsafe_windows_component(name) {
            return None;
        }
        parent.push(name);
        guard(&parent)?;
    }
    let file = fs::OpenOptions::new()
        .read(true)
        .share_mode(SHARE_READ)
        .custom_flags(OPEN_REPARSE_POINT)
        .open(parent.join(path.file_name()?))
        .ok()?;
    let metadata = file.metadata().ok()?;
    if !metadata.is_file() || repository_files::is_link_or_reparse_point(&metadata) {
        return None;
    }
    let result = action(file);
    drop(guards);
    result
}

#[cfg(not(any(unix, windows)))]
fn with_lfs_cache_file<T>(_path: &Path, _action: impl FnOnce(fs::File) -> Option<T>) -> Option<T> {
    None
}

fn read_local_lfs_bytes(path: &Path, size: usize) -> Option<Vec<u8>> {
    use std::io::Read;
    with_lfs_cache_file(path, |mut file| {
        let metadata = file.metadata().ok()?;
        if metadata.len() != size as u64 {
            return None;
        }
        let mut bytes = Vec::with_capacity(size);
        let mut buffer = [0; 64 * 1024];
        while bytes.len() < size {
            git_cancellation::inspection_checkpoint().ok()?;
            let limit = (size - bytes.len()).min(buffer.len());
            let read = file.read(&mut buffer[..limit]).ok()?;
            if read == 0 {
                return None;
            }
            bytes.extend_from_slice(&buffer[..read]);
        }
        git_cancellation::inspection_checkpoint().ok()?;
        let after = file.metadata().ok()?;
        if after.len() != metadata.len() || after.modified().ok() != metadata.modified().ok() {
            return None;
        }
        Some(bytes)
    })
}

fn raw_lfs_hash(bytes: &[u8]) -> Option<String> {
    let mut hasher = gix::hash::hasher(gix::hash::Kind::Sha256);
    hasher.update(bytes);
    hasher.try_finalize().ok().map(|hash| hash.to_string())
}

fn inspect_local_lfs_side(
    side: &mut FileMediaSide,
    objects: Option<&Path>,
    tool: FileLfsToolState,
    raster: &mut RasterSink<'_>,
) {
    use FileLfsCacheState::*;
    let Some(pointer) = side.lfs.as_ref() else {
        return;
    };
    let mut cache = primary_lfs_cache_state(objects, pointer);
    // Size is a separate admission boundary; even a matching huge object is
    // never opened to determine its format or digest.
    if cache == PresentBySize
        && let (Some(objects), Ok(size)) = (objects, pointer.size.parse::<u64>())
    {
        if size > MAX_FILE_CONTENT_BYTES as u64 {
            side.message = Some(
                "The cached LFS object exceeds the 8 MiB image preview limit. It was not opened."
                    .into(),
            );
        } else if let Some(bytes) =
            read_local_lfs_bytes(&lfs_object_path(objects, pointer), size as usize)
        {
            if raw_lfs_hash(&bytes).as_deref() == Some(&pointer.sha256) {
                cache = Verified;
                side.message = None;
                if !present_image(side, &bytes, raster) {
                    side.message = Some(
                        "The verified local LFS object is not a supported, bounded image.".into(),
                    );
                }
            } else {
                cache = HashMismatch;
                side.message = Some(
                    "The cached LFS bytes do not match the pointer SHA-256. No image was shown."
                        .into(),
                );
            }
        } else {
            cache = Unknown;
            side.message = Some("The cached LFS file could not be read safely for preview.".into());
        }
    }
    if let Some(pointer) = side.lfs.as_mut() {
        pointer.availability = Some(FileLfsAvailability { cache, tool });
    }
}

pub fn read_file_media(
    path: &Path,
    request: &FileComparisonRequest,
    cancellation: &CancellationToken,
) -> Result<FileMediaComparison, AppError> {
    read_media(path, request, cancellation, &mut data_url, &mut data_url)
}

pub fn read_file_media_with_rasters(
    path: &Path,
    request: &FileComparisonRequest,
    cancellation: &CancellationToken,
) -> Result<(FileMediaComparison, [Vec<u8>; 2]), AppError> {
    let mut images = [Vec::new(), Vec::new()];
    let [left, right] = &mut images;
    let comparison = read_media(
        path,
        request,
        cancellation,
        &mut |_, bytes| {
            left.extend_from_slice(bytes);
            None
        },
        &mut |_, bytes| {
            right.extend_from_slice(bytes);
            None
        },
    )?;
    Ok((comparison, images))
}

fn read_media(
    path: &Path,
    request: &FileComparisonRequest,
    cancellation: &CancellationToken,
    old: &mut RasterSink<'_>,
    new: &mut RasterSink<'_>,
) -> Result<FileMediaComparison, AppError> {
    let content = read_file_comparison(path, request, cancellation)?;
    let mut before = present_with_raster(content.before, old);
    if cancellation.is_cancelled() {
        return Err(operation_cancelled());
    }
    let working = matches!(
        content.after.location,
        Some(FileContentLocation::WorkingTree)
    );
    let mut after = present_with_raster(content.after, new);
    if working
        && before.state == FileMediaState::Submodule
        && matches!(
            after.state,
            FileMediaState::Unavailable | FileMediaState::Absent
        )
    {
        match without_lazy_fetch_cancellable(cancellation, || {
            gitlink_range::working_oid(path, &request.path)
        }) {
            Ok(oid) => {
                after.state = FileMediaState::Submodule;
                after.oid = Some(oid);
                after.message = Some(
                    "Local checkout commit; uncommitted changes are not part of this range.".into(),
                );
            }
            Err(error) => after.message = Some(error.message),
        }
    }
    if before.lfs.is_some() || after.lfs.is_some() {
        git_cancellation::with(Some(cancellation), || {
            git_cancellation::inspect_within(LFS_SNAPSHOT_BUDGET, || {
                without_lazy_fetch(|| {
                    let objects = primary_lfs_objects(path);
                    // Cache verification is independent of the CLI. Let it
                    // run before an optional executable probe could consume
                    // the remaining inspection budget.
                    inspect_local_lfs_side(
                        &mut before,
                        objects.as_deref(),
                        FileLfsToolState::Unknown,
                        old,
                    );
                    inspect_local_lfs_side(
                        &mut after,
                        objects.as_deref(),
                        FileLfsToolState::Unknown,
                        new,
                    );
                    let tool = match ensure_lfs_available(path) {
                        Ok(()) => FileLfsToolState::Available,
                        Err(error) if error.kind == "lfsUnavailable" => {
                            FileLfsToolState::Unavailable
                        }
                        Err(_) => FileLfsToolState::Unknown,
                    };
                    for pointer in [&mut before.lfs, &mut after.lfs].into_iter().flatten() {
                        if let Some(availability) = &mut pointer.availability {
                            availability.tool = tool;
                        }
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
