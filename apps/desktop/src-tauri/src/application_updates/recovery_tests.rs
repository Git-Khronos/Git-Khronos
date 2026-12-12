//! Test-only publisher and loopback responses; no installer or production feed.
use super::*;

struct Release {
    version: &'static str,
    bytes: &'static [u8],
    signature: &'static str,
}

macro_rules! release {
    ($version:literal, $arch:literal) => {
        Release {
            version: $version,
            bytes: include_bytes!(concat!(
                "fixtures/recovery/Git-Khronos_",
                $version,
                "_",
                $arch,
                ".deb"
            )),
            signature: include_str!(concat!(
                "fixtures/recovery/Git-Khronos_",
                $version,
                "_",
                $arch,
                ".deb.sig"
            )),
        }
    };
}

#[cfg(target_arch = "x86_64")]
const RELEASES: (Release, Release) = (release!("0.2.0", "amd64"), release!("0.3.0", "amd64"));
#[cfg(target_arch = "aarch64")]
const RELEASES: (Release, Release) = (release!("0.2.0", "arm64"), release!("0.3.0", "arm64"));

fn owned_response(
    resource: transport::Resource,
    body: &[u8],
    advertised_size: usize,
) -> Result<Vec<u8>, String> {
    let mut response = format!(
        "HTTP/1.1 200 OK\r\nContent-Length: {advertised_size}\r\nConnection: close\r\n\r\n"
    )
    .into_bytes();
    response.extend_from_slice(body);
    transport::consume_owned_response(&response, 16 * 1024, resource, |_, _| {})?
        .ok_or_else(|| "The owned response was empty.".into())
}

fn check(
    runtime: &mut Runtime,
    updater: &tauri_plugin_updater::Updater,
    release: &Release,
) -> String {
    let lease = start_check(runtime, Origin::Manual).unwrap();
    let feed = serde_json::to_vec(&manifest(release.version, release.signature)).unwrap();
    let response = owned_response(transport::Resource::Manifest, &feed, feed.len()).unwrap();
    let result = restore_stable_offer(updater, serde_json::from_slice(&response).unwrap());
    assert!(matches!(&result, Ok(Some(update)) if update.version == release.version));
    assert!(settle_check(runtime, lease, Origin::Manual, result).is_none());
    assert!(matches!(runtime.model.phase, UpdatePhase::Available));
    runtime.model.offer.as_ref().unwrap().token.clone()
}

fn package(
    candidate: &Update,
    body: &[u8],
    advertised_size: usize,
) -> Result<VerifiedDownload, String> {
    let bytes = owned_response(transport::Resource::Package, body, advertised_size)?;
    verify_downloaded_package(candidate, bytes, Some("deb"))
}

fn assert_not_installable(runtime: &mut Runtime, token: &str) {
    assert!(runtime.bytes.is_none());
    assert!(matches!(
        install_readiness(runtime, None, None),
        InstallReadiness::NotReady
    ));
    assert!(
        admit_install(
            runtime,
            token,
            Origin::Manual,
            true,
            "owned-attempt".into(),
            |_, _| panic!("Unverified data must not reach receipt persistence"),
            || panic!("Unverified data must not reach installation admission"),
        )
        .is_err()
    );
    assert!(runtime.model.preferences.attempt.is_none());
    assert!(!runtime.store.exists());
}

fn assert_ready(runtime: &Runtime, token: &str, release: &Release) {
    assert!(matches!(runtime.model.phase, UpdatePhase::Ready));
    let (owner, bytes) = runtime.bytes.as_ref().unwrap();
    assert_eq!(owner, token);
    assert_eq!(bytes.as_slice(), release.bytes);
    assert_eq!(runtime.downloaded, release.bytes.len());
    assert_eq!(
        runtime.model.offer.as_ref().unwrap().version,
        release.version
    );
    assert!(matches!(
        install_readiness(runtime, None, None),
        InstallReadiness::Ready
    ));
    assert!(!runtime.store.exists());
}

#[test]
fn application_update_interrupted_transfer_retries_the_reviewed_signed_release() {
    let directory = tempfile::tempdir().unwrap();
    let mut runtime = runtime_with_model(
        directory.path().join("settings"),
        UpdateModel::new(UpdatePreferences::default(), true),
    );
    let (_app, updater) = updater_with_key(include_str!("fixtures/recovery/public.key"));
    let (reviewed, _) = RELEASES;
    let token = check(&mut runtime, &updater, &reviewed);
    let (lease, candidate) = start_download(&mut runtime, &token, Origin::Manual).unwrap();
    let partial = &reviewed.bytes[..reviewed.bytes.len() / 2];
    let interrupted = package(&candidate, partial, reviewed.bytes.len());
    assert!(matches!(&interrupted, Err(message) if message.contains("interrupted")));
    assert!(settle_download(&mut runtime, lease, &token, interrupted));
    assert!(matches!(runtime.model.phase, UpdatePhase::Failed));
    assert_not_installable(&mut runtime, &token);

    let (retry, candidate) = start_download(&mut runtime, &token, Origin::Manual).unwrap();
    assert_ne!(lease, retry);
    assert_eq!(candidate.version, reviewed.version);
    let verified = package(&candidate, reviewed.bytes, reviewed.bytes.len());
    assert!(verified.is_ok(), "{:?}", verified.as_ref().err());
    assert!(settle_download(&mut runtime, retry, &token, verified));
    assert_ready(&runtime, &token, &reviewed);
}

#[test]
fn application_update_changed_digest_requires_a_fresh_review_for_the_new_release() {
    let directory = tempfile::tempdir().unwrap();
    let mut runtime = runtime_with_model(
        directory.path().join("settings"),
        UpdateModel::new(UpdatePreferences::default(), true),
    );
    let (_app, updater) = updater_with_key(include_str!("fixtures/recovery/public.key"));
    let (earlier, newer) = RELEASES;
    let earlier_token = check(&mut runtime, &updater, &earlier);
    let (earlier_lease, earlier_candidate) =
        start_download(&mut runtime, &earlier_token, Origin::Manual).unwrap();

    // A complete transfer of authentic bytes from a different release still
    // must not satisfy the metadata for the earlier reviewed release.
    let mismatched = package(&earlier_candidate, newer.bytes, newer.bytes.len());
    assert!(matches!(&mismatched, Err(message) if message.contains("signature")));
    assert!(settle_download(
        &mut runtime,
        earlier_lease,
        &earlier_token,
        mismatched
    ));
    assert!(matches!(runtime.model.phase, UpdatePhase::Failed));
    assert_not_installable(&mut runtime, &earlier_token);

    let newer_token = check(&mut runtime, &updater, &newer);
    assert_ne!(earlier_token, newer_token);
    assert!(start_download(&mut runtime, &earlier_token, Origin::Manual).is_err());
    let (newer_lease, newer_candidate) =
        start_download(&mut runtime, &newer_token, Origin::Manual).unwrap();

    let late = package(&earlier_candidate, earlier.bytes, earlier.bytes.len());
    assert!(late.is_ok(), "{:?}", late.as_ref().err());
    assert!(!settle_download(
        &mut runtime,
        earlier_lease,
        &earlier_token,
        late
    ));
    assert!(matches!(runtime.model.phase, UpdatePhase::Downloading));
    assert_not_installable(&mut runtime, &newer_token);

    let verified = package(&newer_candidate, newer.bytes, newer.bytes.len());
    assert!(verified.is_ok(), "{:?}", verified.as_ref().err());
    assert!(settle_download(
        &mut runtime,
        newer_lease,
        &newer_token,
        verified
    ));
    assert_ready(&runtime, &newer_token, &newer);
    assert!(
        runtime
            .model
            .prepare_install(
                &earlier_token,
                Origin::Manual,
                true,
                "expired-attempt".into()
            )
            .is_err()
    );
}
