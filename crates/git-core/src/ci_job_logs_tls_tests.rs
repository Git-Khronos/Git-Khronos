use super::*;
use serde_json::Value;
use std::io::{BufRead, BufReader};
use std::process::Child;
use std::time::Instant;

struct Fixture {
    root: PathBuf,
    child: Child,
    api: String,
    blob: String,
}

impl Fixture {
    fn new() -> Self {
        let mut nonce = [0; 16];
        getrandom::fill(&mut nonce).unwrap();
        let unique: String = nonce.iter().map(|byte| format!("{byte:02x}")).collect();
        let root = std::env::temp_dir().join(format!("khronos-ci-log-{unique}"));
        std::os::unix::fs::DirBuilderExt::mode(&mut fs::DirBuilder::new(), 0o700)
            .create(&root)
            .unwrap();
        fs::write(
            root.join("fixture.py"),
            include_str!("ci_job_logs_fixture.py"),
        )
        .unwrap();
        fs::write(root.join("mode"), "normal").unwrap();
        let child = Command::new("python3")
            .arg(root.join("fixture.py"))
            .arg(&root)
            .current_dir(&root)
            .stdin(Stdio::null())
            .stdout(Stdio::piped())
            .stderr(Stdio::null())
            .spawn()
            .unwrap();
        let mut fixture = Self {
            root,
            child,
            api: String::new(),
            blob: String::new(),
        };
        let stdout = fixture.child.stdout.take().unwrap();
        let (sender, receiver) = std::sync::mpsc::channel();
        let reader = std::thread::spawn(move || {
            let mut line = String::new();
            let result = BufReader::new(stdout).read_line(&mut line).map(|_| line);
            let _ = sender.send(result);
        });
        let ready = receiver
            .recv_timeout(Duration::from_secs(10))
            .unwrap()
            .unwrap();
        reader.join().unwrap();
        let ready: Value = serde_json::from_str(&ready).unwrap();
        fixture.api = ready["api"].as_str().unwrap().into();
        fixture.blob = ready["blob"].as_str().unwrap().into();
        fixture
    }

    fn mode(&self, name: &str) {
        fs::write(self.root.join("mode"), name).unwrap();
        fs::write(self.root.join("requests.jsonl"), "").unwrap();
    }

    fn requests(&self) -> Vec<Value> {
        fs::read_to_string(self.root.join("requests.jsonl"))
            .unwrap_or_default()
            .lines()
            .map(|line| serde_json::from_str(line).unwrap())
            .collect()
    }

    fn read(&self, cancellation: &CancellationToken) -> Result<CiJobLogPreview, AppError> {
        let runtime = tokio::runtime::Builder::new_current_thread()
            .enable_all()
            .build()
            .unwrap();
        let result = runtime.block_on(cancellable(
            async {
                let cert = reqwest::Certificate::from_pem(
                    &fs::read(self.root.join("certificate.pem")).unwrap(),
                )
                .unwrap();
                let api = http_builder()
                    .tls_certs_merge([cert.clone()])
                    .build()
                    .unwrap();
                let download = http_builder().tls_certs_merge([cert]).build().unwrap();
                // The test admits only its two loopback origins with its owned CA.
                // Production uses the separately tested HTTPS storage-host policy.
                let expected = format!("{}/owned-log?sig=owned-fixture-signature", self.blob);
                let allow =
                    |value: &str| (value == expected).then(|| url::Url::parse(value).unwrap());
                let session = JobLogHttp {
                    api: &api,
                    download: &download,
                    origin: &self.api,
                    approve_location: &allow,
                };
                let mut auth = HeaderValue::from_static("Bearer owned-fixture-token");
                auth.set_sensitive(true);
                request_log(
                    &session,
                    &auth,
                    "owned/ci",
                    &CiRunSelection {
                        repository: "owned/ci".into(),
                        run_id: "42".into(),
                        run_attempt: 2,
                        head_oid: "a".repeat(40),
                    },
                    1,
                    7,
                )
                .await
            },
            cancellation,
        ));
        runtime.shutdown_background();
        result
    }
}

impl Drop for Fixture {
    fn drop(&mut self) {
        let _ = self.child.kill();
        let _ = self.child.wait();
        let _ = fs::remove_dir_all(&self.root);
    }
}

#[test]
fn ci_job_logs_https_separates_authorization_and_rejects_stale_jobs_and_redirects() {
    let fixture = Fixture::new();
    let token = CancellationToken::default();
    let preview = fixture.read(&token).unwrap();
    assert_eq!(preview.text, "failed\n<b>literal log</b>\n");
    assert!(!preview.truncated);
    let requests = fixture.requests();
    assert_eq!(requests.len(), 4);
    for (request, endpoint) in requests[..3].iter().zip([
        "/repos/owned/ci/actions/runs/42/attempts/2",
        "/repos/owned/ci/actions/runs/42/attempts/2/jobs",
        "/repos/owned/ci/actions/jobs/7/logs",
    ]) {
        assert_eq!(request["path"], endpoint);
        assert_eq!(request["destination"], "api");
        assert_eq!(request["fixtureAuthorization"], true);
    }
    assert_eq!(requests[3]["destination"], "download");
    assert_eq!(requests[3]["hasAuthorization"], false);
    assert_eq!(requests[3]["hasReferer"], false);
    assert_eq!(requests[3]["fixtureSignature"], true);
    for (mode, kind, expected) in [
        ("changed-attempt", "hostingStale", 2),
        ("changed-job", "hostingStale", 2),
        ("pending", "ciLogUnavailable", 2),
        ("api-denial", "ciLogAccess", 3),
        ("foreign-location", "ciLogLocation", 3),
        ("expired", "ciLogExpired", 4),
        ("missing", "ciLogLinkUnavailable", 4),
        ("second-hop", "ciLogConnection", 4),
    ] {
        fixture.mode(mode);
        let failure = fixture.read(&token).unwrap_err();
        assert_eq!(failure.kind, kind, "{mode}");
        let debug = format!("{failure:?}");
        for sensitive in [
            "owned-fixture-token",
            "owned-fixture-signature",
            "owned refusal",
        ] {
            assert!(!debug.contains(sensitive), "{mode}");
        }
        assert_eq!(fixture.requests().len(), expected, "{mode}");
    }
    fixture.mode("oversized");
    let preview = fixture.read(&token).unwrap();
    assert_eq!(preview.text.len(), MAX_LOG_BYTES);
    assert!(preview.truncated);
}

#[test]
fn ci_job_logs_https_cancel_retires_a_held_download() {
    let fixture = Fixture::new();
    fixture.mode("hold");
    let cancellation = CancellationToken::default();
    std::thread::scope(|scope| {
        let read = scope.spawn(|| fixture.read(&cancellation));
        let deadline = Instant::now() + Duration::from_secs(3);
        while fixture.requests().len() < 4 && Instant::now() < deadline {
            std::thread::sleep(Duration::from_millis(10));
        }
        assert_eq!(fixture.requests().len(), 4);
        cancellation.cancel();
        assert_eq!(read.join().unwrap().unwrap_err().kind, "operationCancelled");
    });
}
