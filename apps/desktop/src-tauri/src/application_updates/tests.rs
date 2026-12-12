//! Owned public fixtures; no test invokes an installer or uses production trust.
use super::*;

const PAYLOAD: &[u8] = include_bytes!("fixtures/payload");
const SIGNATURE: &str = include_str!("fixtures/payload.sig");
const PUBLIC_KEY: &str = include_str!("fixtures/public.key");
// The signed fixtures offer 0.2.0; model an older installation regardless of the crate version.
const INSTALLED_VERSION: &str = "0.1.0";

fn updater() -> (
    tauri::App<tauri::test::MockRuntime>,
    tauri_plugin_updater::Updater,
) {
    updater_with_key(PUBLIC_KEY)
}

fn updater_with_key(
    public_key: &str,
) -> (
    tauri::App<tauri::test::MockRuntime>,
    tauri_plugin_updater::Updater,
) {
    let mut context = tauri::test::mock_context(tauri::test::noop_assets());
    context.package_info_mut().version = INSTALLED_VERSION.parse().unwrap();
    context.config_mut().plugins.0.insert(
        "updater".into(),
        serde_json::json!({"pubkey":public_key.trim(),"requireSignedVersion":true}),
    );
    let app = tauri::test::mock_builder()
        .plugin(
            tauri_plugin_updater::Builder::new()
                .pubkey(public_key.trim())
                .build(),
        )
        .build(context)
        .unwrap();
    let updater = app
        .updater_builder()
        .target("owned-test-target")
        .endpoints(vec![transport::MANIFEST.parse().unwrap()])
        .unwrap()
        .build()
        .unwrap();
    (app, updater)
}
fn manifest(version: &str, signature: &str) -> serde_json::Value {
    serde_json::json!({"version": version, "url": transport::MANIFEST, "signature": signature.trim()})
}

#[test]
fn application_update_signatures_bind_both_payload_and_announced_version() {
    let (_app, updater) = updater();
    let update = updater
        .restore_update(manifest("0.2.0", SIGNATURE))
        .unwrap()
        .unwrap();
    assert!(update.verify(PAYLOAD).is_ok());
    let mut advertised_key = manifest("0.2.0", SIGNATURE);
    advertised_key["pubkey"] = serde_json::json!(PUBLIC_KEY.trim());
    let wrong_key_updater = _app
        .updater_builder()
        .pubkey(include_str!("fixtures/other-public.key").trim())
        .endpoints(vec![transport::MANIFEST.parse().unwrap()])
        .unwrap()
        .target("owned-test-target")
        .build()
        .unwrap();
    let untrusted = wrong_key_updater
        .restore_update(advertised_key)
        .unwrap()
        .unwrap();
    assert!(
        untrusted.verify(PAYLOAD).is_err(),
        "A manifest-supplied key cannot replace application trust"
    );

    let mut tampered = PAYLOAD.to_vec();
    tampered[5] ^= 1;
    assert!(update.verify(&tampered).is_err());
    let mismatched = updater
        .restore_update(manifest("0.3.0", SIGNATURE))
        .unwrap()
        .unwrap();
    assert!(mismatched.verify(PAYLOAD).is_err());
    let unversioned = updater
        .restore_update(manifest("0.2.0", include_str!("fixtures/unversioned.sig")))
        .unwrap()
        .unwrap();
    assert!(unversioned.verify(PAYLOAD).is_err());
    let malformed = updater
        .restore_update(manifest("0.2.0", "not-a-signature"))
        .unwrap()
        .unwrap();
    assert!(malformed.verify(PAYLOAD).is_err());
}

#[test]
fn application_update_restoration_rejects_old_versions_and_malformed_manifests() {
    let (_app, updater) = updater();
    assert!(
        updater
            .restore_update(manifest("0.0.0", SIGNATURE))
            .unwrap()
            .is_none()
    );
    assert!(
        updater
            .restore_update(manifest(INSTALLED_VERSION, SIGNATURE))
            .unwrap()
            .is_none()
    );
    assert!(
        updater
            .restore_update(serde_json::json!({"version":"not-a-version"}))
            .is_err()
    );
}

#[test]
fn application_update_staging_verifies_before_accepting_a_package_format() {
    let (_app, updater) = updater();
    let update = updater
        .restore_update(manifest("0.2.0", SIGNATURE))
        .unwrap()
        .unwrap();
    assert!(installer::prepare(&update, b"tampered", "appimage").is_err());
    assert!(installer::prepare(&update, PAYLOAD, "unsupported").is_err());
    // Even a signed ELF fixture cannot impersonate a Debian or macOS package.
    assert!(installer::prepare(&update, PAYLOAD, "app").is_err());
    #[cfg(target_os = "linux")]
    {
        assert!(installer::prepare(&update, PAYLOAD, "deb").is_err());
        assert!(installer::prepare(&update, PAYLOAD, "appimage").is_ok());
    }
}

#[cfg(target_os = "linux")]
#[test]
fn application_update_debian_metadata_is_checked_after_real_signature_verification() {
    let (_app, updater) = updater();
    let fixtures: &[(&[u8], &str, bool)] = &[
        (
            include_bytes!("fixtures/matching-amd64.deb"),
            include_str!("fixtures/matching-amd64.deb.sig"),
            cfg!(target_arch = "x86_64"),
        ),
        (
            include_bytes!("fixtures/matching-arm64.deb"),
            include_str!("fixtures/matching-arm64.deb.sig"),
            cfg!(target_arch = "aarch64"),
        ),
        (
            include_bytes!("fixtures/wrong-package.deb"),
            include_str!("fixtures/wrong-package.deb.sig"),
            false,
        ),
        (
            include_bytes!("fixtures/wrong-version.deb"),
            include_str!("fixtures/wrong-version.deb.sig"),
            false,
        ),
    ];
    for (bytes, signature, accepted) in fixtures {
        let update = updater
            .restore_update(manifest("0.2.0", signature))
            .unwrap()
            .unwrap();
        assert!(
            update.verify(bytes).is_ok(),
            "Every fixture is genuinely signed for the announced 0.2.0"
        );
        assert_eq!(installer::prepare(&update, bytes, "deb").is_ok(), *accepted);
    }
}

fn ready_runtime(store: PathBuf) -> Runtime {
    let mut model = UpdateModel::new(UpdatePreferences::default(), true);
    let check = model.begin_check(Origin::Manual).unwrap();
    assert!(model.checked(
        check,
        Some(UpdateOffer {
            token: "owned".into(),
            version: "0.2.0".into()
        })
    ));
    let download = model.begin_download("owned", Origin::Manual).unwrap();
    assert!(model.downloaded_and_verified(download));
    runtime_with_model(store, model)
}

fn runtime_with_model(store: PathBuf, model: UpdateModel) -> Runtime {
    Runtime {
        model,
        store,
        revision: 1,
        update: None,
        bytes: None,
        installed_version: None,
        notes: String::new(),
        downloaded: 0,
        total: None,
        message: String::new(),
        storage_error: None,
        install_diagnostic: None,
        update_log: UpdateLog::default(),
        next_check: Instant::now(),
    }
}

#[test]
fn application_update_live_log_bounds_entries_and_deduplicates_polling() {
    let mut log = UpdateLog::default();
    for _ in 0..50 {
        log.record_phase(UpdatePhase::Downloading);
    }
    assert_eq!(log.entries.len(), 1);
    assert!(log.entries[0].ends_with("Downloading the update package"));
    for index in 0..UPDATE_LOG_LIMIT {
        log.record(&format!("Owned stage {index}"));
    }
    log.record_phase(UpdatePhase::Uncertain);
    assert_eq!(log.entries.len(), UPDATE_LOG_LIMIT);
    assert!(log.entries[0].ends_with("Owned stage 1"));
    assert!(
        log.entries
            .back()
            .unwrap()
            .ends_with("the installer will not be replayed")
    );
}

#[test]
fn application_update_background_check_cannot_replace_verified_or_refused_manual_offer() {
    for refused in [false, true] {
        let mut runtime = ready_runtime(PathBuf::new());
        if refused {
            let install = runtime
                .model
                .prepare_install("owned", Origin::Manual, true, "attempt".into())
                .unwrap();
            assert!(runtime.model.accept_persisted_install(install, true));
            assert!(runtime.model.finish_install(
                "attempt",
                InstallOutcome::RefusedBeforeExecution,
                true,
            ));
        }
        runtime.model.set_automatic(true).unwrap();
        let before = runtime.model.phase;
        assert!(
            runtime
                .model
                .begin_check(runtime.model.automatic_origin())
                .is_err()
        );
        assert_eq!(runtime.model.phase, before);
        assert!(runtime.model.verified);
        assert_eq!(runtime.model.offer.as_ref().unwrap().token, "owned");
        assert!(!runtime.model.can_automatically_install());
        assert!(
            runtime
                .model
                .prepare_install("owned", Origin::Manual, true, "manual-retry".into())
                .is_ok()
        );
        // A deliberate manual check still replaces the reviewed offer.
        assert!(runtime.model.begin_check(Origin::Manual).is_ok());
        assert_eq!(runtime.model.phase, UpdatePhase::Checking);
        assert!(!runtime.model.verified && runtime.model.offer.is_none());
    }
}

#[test]
fn application_update_blockers_require_verified_bytes_and_preserve_installer_feedback() {
    let mut runtime = ready_runtime(PathBuf::new());
    assert_eq!(
        install_readiness(&runtime, None, Some(TERMINAL_BLOCKER)),
        InstallReadiness::NotReady
    );
    runtime.bytes = Some(("owned".into(), Arc::new(vec![1])));
    for message in [
        EDITOR_BLOCKER,
        FILE_TOOL_BLOCKER,
        TERMINAL_BLOCKER,
        GIT_BLOCKER,
    ] {
        assert_eq!(
            install_readiness(&runtime, None, Some(message)),
            InstallReadiness::Blocked(message)
        );
    }
    assert_eq!(
        install_readiness(&runtime, Some("Unsupported bundle"), Some(EDITOR_BLOCKER)),
        InstallReadiness::Blocked("Unsupported bundle")
    );
    runtime.model.phase = UpdatePhase::Refused;
    runtime.message = "The installer was not started.".into();
    assert_eq!(
        install_readiness(&runtime, None, Some(TERMINAL_BLOCKER)),
        InstallReadiness::Blocked(TERMINAL_BLOCKER)
    );
    assert_eq!(
        install_readiness(&runtime, None, None),
        InstallReadiness::Ready
    );
    assert_eq!(runtime.message, "The installer was not started.");
    runtime.storage_error = Some("Fixture storage failed".into());
    assert!(matches!(
        install_readiness(&runtime, None, None),
        InstallReadiness::Blocked(_)
    ));
    runtime.model.phase = UpdatePhase::Uncertain;
    assert_eq!(
        install_readiness(&runtime, None, None),
        InstallReadiness::NotReady
    );
}

#[cfg(all(
    target_os = "linux",
    any(target_arch = "x86_64", target_arch = "aarch64")
))]
fn matching_debian_fixture() -> (&'static [u8], &'static str) {
    #[cfg(target_arch = "x86_64")]
    let fixture: (&[u8], &str) = (
        include_bytes!("fixtures/matching-amd64.deb"),
        include_str!("fixtures/matching-amd64.deb.sig"),
    );
    #[cfg(target_arch = "aarch64")]
    let fixture: (&[u8], &str) = (
        include_bytes!("fixtures/matching-arm64.deb"),
        include_str!("fixtures/matching-arm64.deb.sig"),
    );
    fixture
}

#[cfg(all(
    target_os = "linux",
    any(target_arch = "x86_64", target_arch = "aarch64")
))]
fn start_fixture_download(
    runtime: &mut Runtime,
    id: &str,
    update: Update,
    origin: Origin,
) -> ReadLease {
    let check = runtime.model.begin_check(origin).unwrap();
    assert!(runtime.model.checked(
        check,
        Some(UpdateOffer {
            token: id.into(),
            version: update.version.clone(),
        })
    ));
    runtime.update = Some((id.into(), update));
    runtime.model.begin_download(id, origin).unwrap()
}

#[cfg(all(
    target_os = "linux",
    any(target_arch = "x86_64", target_arch = "aarch64")
))]
#[test]
fn application_update_controller_keeps_signed_bytes_bound_to_an_explicit_opt_out() {
    let directory = tempfile::tempdir().unwrap();
    let mut runtime = runtime_with_model(
        directory.path().join("settings"),
        UpdateModel::new(UpdatePreferences::default(), true),
    );
    runtime.model.set_automatic(true).unwrap();
    let origin = runtime.model.automatic_origin();
    let (_app, updater) = updater();
    let (payload, signature) = matching_debian_fixture();
    let candidate = updater
        .restore_update(manifest("0.2.0", signature))
        .unwrap()
        .unwrap();
    let lease = start_fixture_download(&mut runtime, "owned-verified", candidate.clone(), origin);

    runtime.model.set_automatic(false).unwrap();
    let verified = verify_downloaded_package(&candidate, payload.to_vec(), Some("deb"));
    assert!(settle_download(
        &mut runtime,
        lease,
        "owned-verified",
        verified
    ));
    runtime.model.set_automatic(true).unwrap();
    assert!(
        runtime
            .model
            .begin_check(runtime.model.automatic_origin())
            .is_err()
    );
    assert_eq!(runtime.model.phase, UpdatePhase::Ready);
    assert_eq!(runtime.downloaded, payload.len());
    let (owner, bytes) = runtime.bytes.as_ref().unwrap();
    assert_eq!(owner, "owned-verified");
    assert_eq!(bytes.as_slice(), payload);
    assert!(!runtime.model.can_automatically_install());
    assert!(
        runtime
            .model
            .prepare_install(
                "owned-verified",
                Origin::Manual,
                true,
                "owned-attempt".into()
            )
            .is_ok()
    );
    assert!(
        !runtime.store.exists(),
        "Verification alone must not record or invoke an install"
    );
}

#[cfg(all(
    target_os = "linux",
    any(target_arch = "x86_64", target_arch = "aarch64")
))]
#[test]
fn application_update_controller_rejects_wrong_metadata_and_a_stale_verified_reply() {
    let directory = tempfile::tempdir().unwrap();
    let mut runtime = runtime_with_model(
        directory.path().join("settings"),
        UpdateModel::new(UpdatePreferences::default(), true),
    );
    let (_app, updater) = updater();
    let bad_signature = include_str!("fixtures/wrong-package.deb.sig");
    let wrong = updater
        .restore_update(manifest("0.2.0", bad_signature))
        .unwrap()
        .unwrap();
    let wrong_bytes = include_bytes!("fixtures/wrong-package.deb");
    assert!(wrong.verify(wrong_bytes).is_ok());
    let wrong_lease = start_fixture_download(&mut runtime, "first", wrong.clone(), Origin::Manual);
    let rejected = verify_downloaded_package(&wrong, wrong_bytes.to_vec(), Some("deb"));
    assert!(rejected.is_err());
    assert!(settle_download(
        &mut runtime,
        wrong_lease,
        "first",
        rejected
    ));
    assert_eq!(runtime.model.phase, UpdatePhase::Failed);
    assert!(!runtime.model.verified);
    assert!(runtime.bytes.is_none());

    let (payload, signature) = matching_debian_fixture();
    let candidate = updater
        .restore_update(manifest("0.2.0", signature))
        .unwrap()
        .unwrap();
    let lease = start_fixture_download(&mut runtime, "retired", candidate.clone(), Origin::Manual);
    let verified = verify_downloaded_package(&candidate, payload.to_vec(), Some("deb"));
    assert!(verified.is_ok());
    assert!(runtime.model.read_failed(lease));
    let _current = start_fixture_download(&mut runtime, "current", candidate, Origin::Manual);
    assert!(!settle_download(&mut runtime, lease, "retired", verified));
    assert_eq!(runtime.model.phase, UpdatePhase::Downloading);
    assert_eq!(runtime.model.offer.as_ref().unwrap().token, "current");
    assert!(runtime.bytes.is_none());
}

#[test]
fn application_update_uncertain_receipt_write_never_admits_or_replays_installation() {
    let directory = tempfile::tempdir().unwrap();
    let mut runtime = ready_runtime(directory.path().join("preferences.json"));
    let result = admit_install(
        &mut runtime,
        "owned",
        Origin::Manual,
        true,
        "attempt".into(),
        |path, preferences| {
            // Real durable rename followed by a simulated directory-flush error.
            model::save_preferences(path, preferences)?;
            Err("Owned post-rename flush uncertainty".into())
        },
        || panic!("An unconfirmed write cannot reach the activity recheck or OS boundary"),
    );
    assert!(result.is_err());
    assert_eq!(runtime.model.phase, UpdatePhase::Uncertain);
    assert!(runtime.storage_error.is_some());
    assert!(runtime.model.preferences.attempt.is_some());
    assert!(
        model::load_preferences(&runtime.store)
            .unwrap()
            .attempt
            .is_some()
    );
    assert!(
        admit_install(
            &mut runtime,
            "owned",
            Origin::Manual,
            true,
            "replay".into(),
            |_, _| panic!("Replay must not reach persistence"),
            || true
        )
        .is_err()
    );
}

#[test]
fn application_update_admission_retires_its_receipt_if_new_activity_prevents_launch() {
    let directory = tempfile::tempdir().unwrap();
    let mut runtime = ready_runtime(directory.path().join("preferences.json"));
    runtime.model.set_automatic(true).unwrap();
    runtime.model.preferences.deferred_version = Some("0.1.9".into());
    let original = runtime.model.preferences.clone();
    let path = runtime.store.clone();
    assert!(
        admit_install(
            &mut runtime,
            "owned",
            Origin::Manual,
            true,
            "attempt".into(),
            model::save_preferences,
            || {
                assert_eq!(
                    model::load_preferences(&path)
                        .unwrap()
                        .attempt
                        .unwrap()
                        .token,
                    "attempt"
                );
                false
            }
        )
        .is_err()
    );
    assert_eq!(runtime.model.phase, UpdatePhase::Ready);
    assert_eq!(runtime.model.preferences, original);
    assert_eq!(model::load_preferences(&path).unwrap(), original);
    assert!(runtime.storage_error.is_none());
    assert!(runtime.message.contains("No installer was started"));
    assert!(!runtime.model.can_automatically_install());

    // Retrying when idle can create a new, independently prepared attempt.
    admit_install(
        &mut runtime,
        "owned",
        Origin::Manual,
        true,
        "after-activity".into(),
        model::save_preferences,
        || true,
    )
    .unwrap();
    assert_eq!(runtime.model.phase, UpdatePhase::Installing);
    assert_eq!(
        model::load_preferences(&path)
            .unwrap()
            .attempt
            .unwrap()
            .token,
        "after-activity"
    );
}

#[test]
fn application_update_admission_automatic_retry_still_requires_current_consent() {
    let directory = tempfile::tempdir().unwrap();
    let mut model = UpdateModel::new(
        UpdatePreferences {
            automatic: true,
            ..UpdatePreferences::default()
        },
        true,
    );
    let origin = model.automatic_origin();
    let check = model.begin_check(origin).unwrap();
    assert!(model.checked(
        check,
        Some(UpdateOffer {
            token: "owned".into(),
            version: "0.2.0".into()
        })
    ));
    let download = model.begin_download("owned", origin).unwrap();
    assert!(model.downloaded_and_verified(download));
    let mut runtime = runtime_with_model(directory.path().join("preferences.json"), model);

    assert!(
        admit_install(
            &mut runtime,
            "owned",
            origin,
            true,
            "attempt".into(),
            model::save_preferences,
            || false,
        )
        .is_err()
    );
    assert!(runtime.model.can_automatically_install());
    assert!(
        !runtime.model.can_check(origin),
        "Waiting for idle must keep the verified offer"
    );
    assert!(
        model::load_preferences(&runtime.store)
            .unwrap()
            .attempt
            .is_none()
    );
    runtime.model.set_automatic(false).unwrap();
    assert!(
        admit_install(
            &mut runtime,
            "owned",
            origin,
            true,
            "revoked".into(),
            |_, _| panic!("Retired consent must not reach receipt persistence"),
            || true,
        )
        .is_err()
    );
    assert!(!runtime.model.can_automatically_install());
}

#[test]
fn application_update_admission_busy_before_persistence_creates_no_receipt() {
    let directory = tempfile::tempdir().unwrap();
    let mut runtime = ready_runtime(directory.path().join("other.json"));
    assert!(
        admit_install(
            &mut runtime,
            "owned",
            Origin::Manual,
            false,
            "busy".into(),
            |_, _| panic!("Busy native work must refuse before writing a receipt"),
            || true
        )
        .is_err()
    );
    assert!(runtime.model.preferences.attempt.is_none());
}

#[test]
fn application_update_admission_uncertain_retirement_blocks_new_attempts() {
    for simulate_post_rename in [false, true] {
        let directory = tempfile::tempdir().unwrap();
        let mut runtime = ready_runtime(directory.path().join("preferences.json"));
        assert!(
            admit_install(
                &mut runtime,
                "owned",
                Origin::Manual,
                true,
                "attempt".into(),
                |path, preferences| {
                    if preferences.attempt.is_some() {
                        return model::save_preferences(path, preferences);
                    }
                    if simulate_post_rename {
                        model::save_preferences(path, preferences)?;
                    }
                    Err("Owned receipt retirement could not be confirmed".into())
                },
                || false,
            )
            .is_err()
        );
        assert_eq!(runtime.model.phase, UpdatePhase::Uncertain);
        assert!(runtime.storage_error.is_some());
        assert!(runtime.model.preferences.attempt.is_some());
        assert_eq!(
            model::load_preferences(&runtime.store)
                .unwrap()
                .attempt
                .is_none(),
            simulate_post_rename
        );
        assert!(
            admit_install(
                &mut runtime,
                "owned",
                Origin::Manual,
                true,
                "replay".into(),
                |_, _| panic!("Unconfirmed retirement must not allow replay"),
                || true,
            )
            .is_err()
        );
    }
}

#[test]
fn application_update_admission_never_retires_a_replaced_receipt() {
    let directory = tempfile::tempdir().unwrap();
    let path = directory.path().join("preferences.json");
    let mut runtime = ready_runtime(path.clone());
    let mut replacement = runtime.model.preferences.clone();
    replacement.attempt = Some(model::InstallAttempt {
        token: "different-receipt".into(),
        version: "0.3.0".into(),
    });
    assert!(
        admit_install(
            &mut runtime,
            "owned",
            Origin::Manual,
            true,
            "attempt".into(),
            model::save_preferences,
            || {
                model::save_preferences(&path, &replacement).unwrap();
                false
            },
        )
        .is_err()
    );
    assert_eq!(model::load_preferences(&path).unwrap(), replacement);
    assert_eq!(runtime.model.phase, UpdatePhase::Uncertain);
    assert!(runtime.storage_error.is_some());
}

#[test]
fn application_update_worker_failure_releases_installing_ui_but_retains_uncertain_receipt() {
    let directory = tempfile::tempdir().unwrap();
    let mut runtime = ready_runtime(directory.path().join("preferences.json"));
    assert!(!install_worker_failed(&mut runtime, "retired"));
    assert_eq!(runtime.model.phase, UpdatePhase::Ready);
    admit_install(
        &mut runtime,
        "owned",
        Origin::Manual,
        true,
        "attempt".into(),
        model::save_preferences,
        || true,
    )
    .unwrap();
    assert_eq!(runtime.model.phase, UpdatePhase::Installing);
    assert!(install_worker_failed(&mut runtime, "owned"));
    assert_eq!(runtime.model.phase, UpdatePhase::Uncertain);
    assert!(!runtime.model.busy());
    assert_eq!(
        runtime.install_diagnostic.as_deref(),
        Some("The installer worker ended without reporting a result")
    );
    record_installation_observation(&mut runtime, "0.1.9".into(), "0.1.9").unwrap();
    assert_eq!(runtime.installed_version.as_deref(), Some("0.1.9"));
    assert_eq!(runtime.model.phase, UpdatePhase::Uncertain);
    assert!(runtime.install_diagnostic.is_some());
    assert_eq!(
        runtime.model.preferences.attempt.as_ref().unwrap().token,
        "attempt"
    );
    assert_eq!(
        model::load_preferences(&runtime.store)
            .unwrap()
            .attempt
            .unwrap()
            .token,
        "attempt"
    );
    assert!(
        runtime
            .model
            .prepare_install("owned", Origin::Manual, true, "replay".into())
            .is_err()
    );
}

#[test]
fn application_update_worker_failure_does_not_overwrite_native_success_or_retry_preflight_automatically()
 {
    let directory = tempfile::tempdir().unwrap();
    let mut runtime = ready_runtime(directory.path().join("first.json"));
    assert!(install_worker_failed(&mut runtime, "owned"));
    assert_eq!(runtime.model.phase, UpdatePhase::Failed);
    assert!(runtime.model.preferences.attempt.is_none());
    assert!(!runtime.model.can_automatically_install());
    let mut runtime = ready_runtime(directory.path().join("second.json"));
    admit_install(
        &mut runtime,
        "owned",
        Origin::Manual,
        true,
        "attempt".into(),
        model::save_preferences,
        || true,
    )
    .unwrap();
    assert!(
        runtime
            .model
            .finish_install("attempt", InstallOutcome::Confirmed, true)
    );
    assert!(!install_worker_failed(&mut runtime, "owned"));
    assert_eq!(runtime.model.phase, UpdatePhase::Installed);
}

#[test]
fn application_update_missing_package_db_proof_cannot_be_replaced_by_a_running_binary() {
    for format in [Some("deb"), Some("rpm"), None] {
        assert_eq!(native_installation_observation(format, "0.2.0", None), None);
    }
    assert_eq!(
        native_installation_observation(Some("deb"), "0.1.6", Some("0.2.0".into())),
        Some("0.2.0".into())
    );
}

#[test]
fn application_update_confirmed_restart_resumes_checks_without_requiring_a_second_restart() {
    let preferences = UpdatePreferences {
        automatic: true,
        attempt: Some(model::InstallAttempt {
            token: "owned".into(),
            version: "0.2.0".into(),
        }),
        ..UpdatePreferences::default()
    };
    let mut model = UpdateModel::new(preferences.clone(), true);
    assert!(model.reconcile_confirmed_install("0.2.0", "0.2.0", true));
    assert_eq!(model.phase, UpdatePhase::Idle);
    assert!(model.begin_check(model.automatic_origin()).is_ok());
    let mut pending = UpdateModel::new(preferences, true);
    assert!(pending.reconcile_confirmed_install("0.2.0", "0.2.0", false));
    assert!(pending.preferences.attempt.is_some());
    assert!(pending.begin_check(Origin::Manual).is_err());
}

#[test]
fn application_update_status_explains_persisted_deferral_after_restart() {
    let directory = tempfile::tempdir().unwrap();
    let store = directory.path().join("preferences.json");
    let preferences = UpdatePreferences {
        automatic: true,
        deferred_version: Some("0.2.0".into()),
        attempt: None,
    };
    model::save_preferences(&store, &preferences).unwrap();
    let mut runtime = runtime_with_model(
        store.clone(),
        UpdateModel::new(model::load_preferences(&store).unwrap(), true),
    );
    let origin = runtime.model.automatic_origin();
    let check = runtime.model.begin_check(origin).unwrap();
    runtime.model.checked(
        check,
        Some(UpdateOffer {
            token: "owned".into(),
            version: "0.2.0".into(),
        }),
    );
    runtime.message = "Generic status".into();
    assert!(update_status_message(&runtime).contains("Download and verify"));
    let download = runtime
        .model
        .begin_download("owned", Origin::Manual)
        .unwrap();
    assert!(settle_download(
        &mut runtime,
        download,
        "owned",
        Ok(VerifiedDownload(vec![1])),
    ));
    assert!(update_status_message(&runtime).contains("a manual retry is required"));
    assert!(!runtime.model.can_automatically_install());
    runtime.model.preferences.deferred_version = Some("0.1.9".into());
    assert_eq!(update_status_message(&runtime), runtime.message);
}

#[cfg(all(
    target_os = "linux",
    any(target_arch = "x86_64", target_arch = "aarch64")
))]
#[path = "recovery_tests.rs"]
mod recovery;
