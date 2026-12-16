use super::*;

fn selected(bytes: &[u8], name: &str) -> FileComparisonSide {
    FileComparisonSide {
        label: "Selected commit".into(),
        path: name.into(),
        location: Some(FileContentLocation::Revision("a".repeat(40))),
        content: FileComparisonValue::Available(FileContent {
            kind: FileContentKind::Regular,
            oid: Some("b".repeat(40)),
            size: Some(bytes.len() as u64),
            bytes: Some(bytes.into()),
            over_limit: false,
        }),
    }
}

#[test]
fn owned_raster_formats_are_detected_from_bytes_without_extensions_or_transcoding() {
    let fixtures: &[(&[u8], &str, u32, u32)] = &[
        (
            include_bytes!("../tests/fixtures/media/tiles.png"),
            "image/png",
            3,
            2,
        ),
        (
            include_bytes!("../tests/fixtures/media/tiles.jpg"),
            "image/jpeg",
            3,
            2,
        ),
        (
            include_bytes!("../tests/fixtures/media/tiles.gif"),
            "image/gif",
            3,
            2,
        ),
        (
            include_bytes!("../tests/fixtures/media/tiles.webp"),
            "image/webp",
            3,
            2,
        ),
        (
            include_bytes!("../tests/fixtures/media/tiles.bmp"),
            "image/bmp",
            3,
            2,
        ),
        (
            include_bytes!("../tests/fixtures/media/tiles.ico"),
            "image/x-icon",
            16,
            16,
        ),
    ];
    for (bytes, mime, width, height) in fixtures {
        for path in ["extensionless", "misleading.txt", "renamed.bin"] {
            let view = present(selected(bytes, path));
            assert_eq!(view.state, FileMediaState::Raster, "{mime}");
            assert_eq!(view.path, path);
            assert_eq!(view.size, Some(bytes.len().to_string()));
            assert_eq!(
                view.raster.as_ref().unwrap(),
                &RasterMetadata {
                    mime: (*mime).into(),
                    width: *width,
                    height: *height,
                }
            );
            let url = view.data_url.unwrap();
            let encoded = url.strip_prefix(&format!("data:{mime};base64,")).unwrap();
            assert_eq!(
                base64::engine::general_purpose::STANDARD
                    .decode(encoded)
                    .unwrap(),
                *bytes
            );
        }
    }
}

#[test]
fn exif_orientation_and_source_bytes_are_retained_for_actual_browser_decoding() {
    let bytes = include_bytes!("../tests/fixtures/media/rotated.jpg");
    let view = present(selected(bytes, "rotated"));
    let metadata = view.raster.unwrap();
    assert_eq!((metadata.width, metadata.height), (3, 2));
    let url = view.data_url.unwrap();
    assert_eq!(
        base64::engine::general_purpose::STANDARD
            .decode(url.split_once(',').unwrap().1)
            .unwrap(),
        bytes
    );
}

#[test]
fn damaged_raster_headers_are_explicit_and_never_produce_a_data_uri() {
    for bytes in [
        b"\x89PNG\r\n\x1a\n".as_slice(),
        b"\xff\xd8\xff",
        b"GIF89a",
        b"RIFF\0\0\0\0WEBP",
        b"BM",
        b"\0\0\x01\0",
    ] {
        let view = present(selected(bytes, "image"));
        assert_eq!(view.state, FileMediaState::InvalidRaster);
        assert!(view.message.is_some());
        assert!(view.data_url.is_none());
    }
}

#[test]
fn zero_excessive_edges_and_pixel_counts_are_refused_before_browser_payload_creation() {
    for (width, height, expected) in [
        (0u32, 2u32, FileMediaState::InvalidRaster),
        (MAX_PREVIEW_DIMENSION + 1, 1, FileMediaState::OverLimit),
        (8000, 8000, FileMediaState::OverLimit),
    ] {
        let mut bytes = include_bytes!("../tests/fixtures/media/tiles.png").to_vec();
        bytes[16..20].copy_from_slice(&width.to_be_bytes());
        bytes[20..24].copy_from_slice(&height.to_be_bytes());
        let view = present(selected(&bytes, "image"));
        assert_eq!(view.state, expected);
        assert!(view.data_url.is_none());
        let meta = view.raster.unwrap();
        assert_eq!((meta.width, meta.height), (width, height));
    }
}

#[test]
fn valid_svg_is_renderable_as_an_image_but_xml_documents_are_not_accepted_as_svg() {
    let svg = br#"<?xml version="1.0"?><svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 10 10"><rect width="10" height="10" fill="red"/></svg>"#;
    let view = present(selected(svg, "artwork.svg"));
    assert_eq!(view.state, FileMediaState::Svg);
    assert_eq!(
        base64::engine::general_purpose::STANDARD
            .decode(
                view.data_url
                    .unwrap()
                    .strip_prefix("data:image/svg+xml;base64,")
                    .unwrap()
            )
            .unwrap(),
        svg
    );
    let prefixed = br#"<s:svg xmlns:s="http://www.w3.org/2000/svg"/>"#;
    assert_eq!(
        present(selected(prefixed, "prefixed.svg")).state,
        FileMediaState::Svg
    );
}

#[test]
fn unsafe_or_invalid_xml_and_oversized_svg_never_gain_an_image_url() {
    for bytes in [
        br#"<!DOCTYPE svg [<!ENTITY x "x">]><svg xmlns="http://www.w3.org/2000/svg"/>"#.as_slice(),
        br#"<?xml-stylesheet href="https://example.test/a.css"?><svg xmlns="http://www.w3.org/2000/svg"/>"#,
        br#"<html xmlns="http://www.w3.org/2000/svg"/>"#,
        br#"<svg xmlns="urn:not-svg"/>"#,
        br#"<evil:svg xmlns:evil="urn:not-svg" xmlns:safe="http://www.w3.org/2000/svg"/>"#,
        br#"<svg xmlns="http://www.w3.org/2000/svg"><path></svg>"#,
        br#"<svg xmlns="http://www.w3.org/2000/svg"/><svg xmlns="http://www.w3.org/2000/svg"/>"#,
        br#"<svg xmlns="http://www.w3.org/2000/svg"/>extra"#,
    ] {
        let view = present(selected(bytes, "image.svg"));
        assert_eq!(view.state, FileMediaState::Text);
        assert!(view.data_url.is_none());
    }
    let oversized = format!(
        "<svg xmlns=\"http://www.w3.org/2000/svg\">{}</svg>",
        " ".repeat(MAX_SVG_PREVIEW_BYTES)
    );
    assert_eq!(
        present(selected(oversized.as_bytes(), "large.svg")).state,
        FileMediaState::Text
    );
}

#[test]
fn plain_text_and_binary_are_metadata_only() {
    for (bytes, expected) in [
        (b"plain text".as_slice(), FileMediaState::Text),
        (b"BM ordinary notes", FileMediaState::Text),
        (b"", FileMediaState::Text),
        (b"binary\0content", FileMediaState::Binary),
        (b"invalid utf8\xff", FileMediaState::Binary),
    ] {
        let view = present(selected(bytes, "pretend.png"));
        assert_eq!(view.state, expected);
        assert!(view.data_url.is_none());
        assert!(view.raster.is_none());
    }
}

#[test]
fn absent_links_submodules_conflicts_and_unavailable_sides_are_distinct() {
    for (kind, state) in [
        (FileContentKind::Absent, FileMediaState::Absent),
        (FileContentKind::SymbolicLink, FileMediaState::SymbolicLink),
        (FileContentKind::Submodule, FileMediaState::Submodule),
        (FileContentKind::Unmerged, FileMediaState::Unmerged),
    ] {
        let mut side = selected(include_bytes!("../tests/fixtures/media/tiles.png"), "file");
        let FileComparisonValue::Available(ref mut content) = side.content else {
            unreachable!()
        };
        content.kind = kind;
        let view = present(side);
        assert_eq!(view.state, state);
        assert!(view.data_url.is_none());
    }
    let mut side = selected(b"", "missing");
    side.content = FileComparisonValue::Unavailable(FileComparisonUnavailable {
        kind: "missingObject".into(),
        message: "Selected blob unavailable".into(),
        hint: None,
    });
    let view = present(side);
    assert_eq!(view.state, FileMediaState::Unavailable);
    assert_eq!(view.message.as_deref(), Some("Selected blob unavailable"));
    assert!(view.data_url.is_none());
}

#[test]
fn oversized_or_inconsistent_file_payloads_are_never_encoded() {
    let mut side = selected(b"", "large");
    let FileComparisonValue::Available(ref mut content) = side.content else {
        unreachable!()
    };
    content.over_limit = true;
    content.size = Some(MAX_FILE_CONTENT_BYTES as u64 + 1);
    content.bytes = None;
    let view = present(side);
    assert_eq!(view.state, FileMediaState::OverLimit);
    assert_eq!(view.size, Some((MAX_FILE_CONTENT_BYTES + 1).to_string()));
    assert!(view.data_url.is_none());
    let mut side = selected(b"bytes", "inconsistent");
    let FileComparisonValue::Available(ref mut content) = side.content else {
        unreachable!()
    };
    content.size = Some(999);
    assert_eq!(present(side).state, FileMediaState::Unavailable);
}

#[test]
fn canonical_lfs_pointers_expose_identity_and_declared_length_without_fetching() {
    let hash = "ab".repeat(32);
    for version in [
        "https://git-lfs.github.com/spec/v1",
        "https://hawser.github.com/spec/v1",
    ] {
        let pointer =
            format!("version {version}\next-owned original\noid sha256:{hash}\nsize 12345\n");
        let view = present(selected(pointer.as_bytes(), "photo.png"));
        assert_eq!(view.state, FileMediaState::LfsPointer);
        assert_eq!(
            view.lfs,
            Some(FileLfsPointer {
                sha256: hash.clone(),
                size: "12345".into(),
                availability: None,
            })
        );
        assert!(view.data_url.is_none());
        assert_eq!(view.size, Some(pointer.len().to_string()));
    }
}

#[test]
fn noncanonical_lfs_like_text_is_not_treated_as_a_valid_object_pointer() {
    let valid = format!(
        "version https://git-lfs.github.com/spec/v1\noid sha256:{}\nsize 7\n",
        "a".repeat(64)
    );
    for value in [
        valid.trim_end().into(),
        valid.replace('\n', "\r\n"),
        valid.replace("size 7", "size 07"),
        valid.replace("size 7", "size -7"),
        valid.replace("sha256:", "sha1:"),
        valid.replace(&"a".repeat(64), &"A".repeat(64)),
        valid.replace("size 7", "size 7\nsize 7"),
        valid.replace("spec/v1", "spec/v2"),
    ] {
        assert_eq!(
            present(selected(value.as_bytes(), "image.png")).state,
            FileMediaState::Text
        );
    }
}

#[test]
fn debug_omits_media_payload_while_serialization_preserves_the_selected_response() {
    let side = present(selected(
        include_bytes!("../tests/fixtures/media/tiles.png"),
        "image",
    ));
    let debug = format!("{side:?}");
    assert!(!debug.contains("base64"));
    assert!(!debug.contains(side.data_url.as_ref().unwrap()));
    let json = serde_json::to_value(&side).unwrap();
    assert_eq!(json["state"], "raster");
    assert_eq!(json["dataUrl"], side.data_url.unwrap());
}

#[test]
fn large_lfs_lengths_are_exact_decimal_strings_at_the_javascript_boundary() {
    let pointer = format!(
        "version https://git-lfs.github.com/spec/v1\noid sha256:{}\nsize 18446744073709551615\n",
        "a".repeat(64)
    );
    let view = present(selected(pointer.as_bytes(), "huge.png"));
    assert_eq!(view.state, FileMediaState::LfsPointer);
    let wire = serde_json::to_value(view).unwrap();
    assert_eq!(wire["lfs"]["size"], "18446744073709551615");
}

#[test]
fn markdown_source_is_supplied_only_for_bounded_utf8_markdown_files() {
    let view = present(selected(b"# Title\n", "docs/README.MD"));
    assert_eq!(view.state, FileMediaState::Text);
    assert_eq!(view.markdown_text.as_deref(), Some("# Title\n"));
    assert!(
        present(selected(b"# Title\n", "notes.txt"))
            .markdown_text
            .is_none()
    );
    assert!(present(selected(b"# T\0", "a.md")).markdown_text.is_none());
    assert!(
        present(selected(&[0xff, 0xfe], "a.md"))
            .markdown_text
            .is_none()
    );
    let large = vec![b'a'; MAX_TEXT_PREVIEW_BYTES + 1];
    let view = present(selected(&large, "big.md"));
    assert_eq!(view.state, FileMediaState::Text);
    assert!(view.markdown_text.is_none());
}

#[test]
fn json_preview_requires_complete_bounded_text_on_the_selected_path() {
    let source = br#"{"id":9007199254740993,"id":1e+42}"#;
    let view = present(selected(source, "configs/fixture.JSON"));
    assert_eq!(
        view.json_text.as_deref().map(str::as_bytes),
        Some(source.as_slice())
    );
    assert!(present(selected(source, "fixture.txt")).json_text.is_none());
    assert!(
        present(selected(b"binary\0", "fixture.json"))
            .json_text
            .is_none()
    );
    let large = present(selected(
        &vec![b' '; MAX_TEXT_PREVIEW_BYTES + 1],
        "large.json",
    ));
    assert!(large.json_text.is_none());
    assert!(large.message.unwrap().contains("1 MiB"));
}

#[test]
fn primary_cache_inspection_is_read_only_and_distinguishes_absence_and_size() {
    struct Fixture(PathBuf);
    impl Drop for Fixture {
        fn drop(&mut self) {
            let _ = fs::remove_dir_all(&self.0);
        }
    }
    let mut nonce = [0; 12];
    getrandom::fill(&mut nonce).unwrap();
    let suffix: String = nonce.iter().map(|byte| format!("{byte:02x}")).collect();
    let fixture = Fixture(
        fs::canonicalize(std::env::temp_dir())
            .unwrap()
            .join(format!("khronos-lfs-media-{suffix}")),
    );
    fs::create_dir(&fixture.0).unwrap();
    let git = |args: &[&str]| {
        ensure_success(
            "prepare owned LFS media fixture",
            &run_git(&fixture.0, args).unwrap(),
        )
        .unwrap()
    };
    git(&["init", "--initial-branch=main"]);
    git(&["config", "lfs.storage", "not-created-by-inspection"]);
    let pointer = lfs_pointer(
        format!(
            "version https://git-lfs.github.com/spec/v1\noid sha256:{}\nsize 4\n",
            "abcd".repeat(16)
        )
        .as_bytes(),
    )
    .unwrap();
    let objects = fixture
        .0
        .join(".git")
        .join("not-created-by-inspection")
        .join("objects");
    assert_eq!(primary_lfs_objects(&fixture.0), Some(objects.clone()));
    assert_eq!(
        primary_lfs_cache_state(None, &pointer),
        FileLfsCacheState::Unknown
    );
    assert_eq!(
        primary_lfs_cache_state(Some(&objects), &pointer),
        FileLfsCacheState::Missing
    );
    assert!(!objects.parent().unwrap().exists());
    let prefix = objects.join("ab").join("cd");
    fs::create_dir_all(&prefix).unwrap();
    let object = prefix.join(&pointer.sha256);
    fs::write(&object, b"bad").unwrap();
    assert_eq!(
        primary_lfs_cache_state(Some(&objects), &pointer),
        FileLfsCacheState::SizeMismatch
    );
    fs::write(&object, b"size").unwrap();
    assert_eq!(
        primary_lfs_cache_state(Some(&objects), &pointer),
        FileLfsCacheState::PresentBySize
    );
    assert_eq!(fs::read(&object).unwrap(), b"size");
    #[cfg(unix)]
    {
        fs::remove_file(&object).unwrap();
        let other = fixture.0.join("other");
        fs::write(&other, b"size").unwrap();
        std::os::unix::fs::symlink(other, &object).unwrap();
        assert_eq!(
            primary_lfs_cache_state(Some(&objects), &pointer),
            FileLfsCacheState::Unknown
        );
    }
}

struct LfsPreviewFixture(PathBuf);

impl LfsPreviewFixture {
    fn new() -> Self {
        let mut nonce = [0; 12];
        getrandom::fill(&mut nonce).unwrap();
        let unique: String = nonce.iter().map(|byte| format!("{byte:02x}")).collect();
        let path = fs::canonicalize(std::env::temp_dir())
            .unwrap()
            .join(format!("khronos-verified-lfs-image-{unique}"));
        fs::create_dir(&path).unwrap();
        Self(path)
    }

    fn side(&self, digest: &str, size: u64) -> FileMediaSide {
        let pointer = format!(
            "version https://git-lfs.github.com/spec/v1\noid sha256:{digest}\nsize {size}\n"
        );
        present(selected(pointer.as_bytes(), "no-extension"))
    }

    fn store(&self, side: &FileMediaSide, bytes: &[u8]) -> PathBuf {
        let path = lfs_object_path(&self.0, side.lfs.as_ref().unwrap());
        fs::create_dir_all(path.parent().unwrap()).unwrap();
        fs::write(&path, bytes).unwrap();
        path
    }

    fn inspect(&self, side: &mut FileMediaSide) -> FileLfsCacheState {
        inspect_local_lfs_side(
            side,
            Some(&self.0),
            FileLfsToolState::Unavailable,
            &mut data_url,
        );
        side.lfs
            .as_ref()
            .unwrap()
            .availability
            .as_ref()
            .unwrap()
            .cache
    }
}

impl Drop for LfsPreviewFixture {
    fn drop(&mut self) {
        let _ = fs::remove_dir_all(&self.0);
    }
}

#[test]
fn local_lfs_image_uses_raw_hash_and_existing_raster_limits_without_the_tool() {
    let fixture = LfsPreviewFixture::new();
    let png = include_bytes!("../tests/fixtures/media/tiles.png");
    let digest = raw_lfs_hash(png).unwrap();
    // LFS points to the file's raw SHA-256, not a Git blob object ID.
    assert_ne!(
        digest,
        gix::objs::compute_hash(gix::hash::Kind::Sha256, gix::objs::Kind::Blob, png)
            .unwrap()
            .to_string()
    );
    let mut side = fixture.side(&digest, png.len() as u64);
    let unchanged_git_blob = side.oid.clone();
    assert_eq!(fixture.inspect(&mut side), FileLfsCacheState::Missing);
    assert_eq!(side.state, FileMediaState::LfsPointer);
    assert!(side.data_url.is_none());
    let path = fixture.store(&side, png);
    assert_eq!(fixture.inspect(&mut side), FileLfsCacheState::Verified);
    assert_eq!(side.state, FileMediaState::Raster);
    assert_eq!(side.oid, unchanged_git_blob);
    assert_eq!(side.lfs.as_ref().unwrap().sha256, digest);
    assert_eq!(side.raster.as_ref().unwrap().mime, "image/png");
    assert_eq!(
        base64::engine::general_purpose::STANDARD
            .decode(
                side.data_url
                    .as_deref()
                    .unwrap()
                    .strip_prefix("data:image/png;base64,")
                    .unwrap()
            )
            .unwrap(),
        png
    );
    assert_eq!(fs::read(path).unwrap(), png);
}

#[test]
fn local_lfs_image_refuses_bad_hash_size_and_giant_cache_objects() {
    let fixture = LfsPreviewFixture::new();
    let png = include_bytes!("../tests/fixtures/media/tiles.png");
    let mut corrupt = fixture.side(&"a".repeat(64), png.len() as u64);
    fixture.store(&corrupt, png);
    assert_eq!(
        fixture.inspect(&mut corrupt),
        FileLfsCacheState::HashMismatch
    );
    assert_eq!(corrupt.state, FileMediaState::LfsPointer);
    assert!(corrupt.data_url.is_none());

    let large_size = MAX_FILE_CONTENT_BYTES as u64 + 1;
    let mut huge = fixture.side(&"b".repeat(64), large_size);
    let path = fixture.store(&huge, b"tiny");
    assert_eq!(fixture.inspect(&mut huge), FileLfsCacheState::SizeMismatch);
    assert!(huge.data_url.is_none());
    fs::OpenOptions::new()
        .write(true)
        .open(path)
        .unwrap()
        .set_len(large_size)
        .unwrap();
    assert_eq!(fixture.inspect(&mut huge), FileLfsCacheState::PresentBySize);
    assert!(huge.message.as_deref().unwrap().contains("not opened"));
    assert!(huge.data_url.is_none());
}

#[test]
fn local_lfs_svg_remains_an_image_uri_and_nonimages_remain_pointers() {
    let fixture = LfsPreviewFixture::new();
    for (bytes, state) in [
        (
            b"<svg xmlns='http://www.w3.org/2000/svg'><rect width='2' height='2'/></svg>"
                .as_slice(),
            FileMediaState::Svg,
        ),
        (
            b"ordinary plain text".as_slice(),
            FileMediaState::LfsPointer,
        ),
    ] {
        let mut side = fixture.side(&raw_lfs_hash(bytes).unwrap(), bytes.len() as u64);
        fixture.store(&side, bytes);
        assert_eq!(fixture.inspect(&mut side), FileLfsCacheState::Verified);
        assert_eq!(side.state, state);
        assert_eq!(side.data_url.is_some(), state == FileMediaState::Svg);
        assert!(side.markdown_text.is_none() && side.json_text.is_none());
    }
}

#[cfg(unix)]
#[test]
fn local_lfs_reader_refuses_symlinked_leaf_and_parent_even_with_matching_image_bytes() {
    let fixture = LfsPreviewFixture::new();
    let outside = LfsPreviewFixture::new();
    let png = include_bytes!("../tests/fixtures/media/tiles.png");
    let mut side = fixture.side(&raw_lfs_hash(png).unwrap(), png.len() as u64);
    let valid = outside.store(&side, png);
    let object = lfs_object_path(&fixture.0, side.lfs.as_ref().unwrap());
    fs::create_dir_all(object.parent().unwrap()).unwrap();
    std::os::unix::fs::symlink(&valid, &object).unwrap();
    assert!(read_local_lfs_bytes(&object, png.len()).is_none());
    assert_eq!(fixture.inspect(&mut side), FileLfsCacheState::Unknown);
    assert!(side.data_url.is_none());
    fs::remove_file(&object).unwrap();
    fs::remove_dir(object.parent().unwrap()).unwrap();
    std::os::unix::fs::symlink(valid.parent().unwrap(), object.parent().unwrap()).unwrap();
    assert!(read_local_lfs_bytes(&object, png.len()).is_none());
    assert_eq!(fixture.inspect(&mut side), FileLfsCacheState::Unknown);
    assert!(side.data_url.is_none());
}

#[test]
fn svg_preview_admits_bounded_static_shapes_and_refuses_document_features() {
    let image = |attrs: &str, body: &str| {
        let xml = format!(r#"<svg xmlns="http://www.w3.org/2000/svg" {attrs}>{body}</svg>"#);
        present(selected(xml.as_bytes(), "review.SVG"))
    };
    for attrs in [
        "width='16384px' height='1'",
        "width='8000' height='5000'",
        "viewBox='0 0 24 24'",
    ] {
        let side = image(attrs, "<g><path fill='#123abc' d='M1 1L4 5'/></g>");
        assert_eq!(side.state, FileMediaState::Svg);
        assert!(side.data_url.is_some());
    }
    for (attrs, body) in [
        ("width='16385' height='1'", ""),
        ("width='8001' height='5000'", ""),
        ("width='1' height='0'", ""),
        ("width='1' height='1e200'", ""),
        ("width='1' height='NaN'", ""),
        ("width='20%'", ""),
        ("viewBox='0,0,8001,5000'", ""),
        ("viewBox='0 0 22 0'", ""),
        ("style='width: 2px'", ""),
        ("", "<script/>"),
        ("", "<foreignObject/>"),
        ("", "<image href='https://example.invalid/icon.png'/>"),
        ("", "<rect fill='url(#pattern)'/>"),
        ("", "<animate/>"),
        ("", "<svg/>"),
    ] {
        let side = image(attrs, body);
        assert_eq!(side.state, FileMediaState::Text, "{attrs} {body}");
        assert!(side.data_url.is_none());
        assert!(side.message.unwrap().contains("SVG preview unavailable"));
    }
    for body in [
        "<g>".repeat(64) + &"</g>".repeat(64),
        "<rect/>".repeat(32768),
    ] {
        assert!(image("", &body).data_url.is_none());
    }
}
