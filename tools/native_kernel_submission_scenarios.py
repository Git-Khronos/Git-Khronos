"""Exercise reviewed mail submission through the packaged native bridge."""

import hashlib
import json
import os
from pathlib import Path
import shlex

from native_clipboard_fixture import assert_private_clipboard
from native_comparison_responsiveness_scenarios import held_git_command
from native_folder_picker import respond_to_owned_picker



def kernel_submission(driver, fixtures, report):
    from native_acceptance import open_ui

    repository = fixtures.repository("kernel-submission", commits=2)
    base = fixtures.git(repository, "rev-parse", "HEAD")
    source = repository / "fixture.txt"
    source.write_text("first revision with whitespace \n", encoding="utf-8")
    fixtures.git(repository, "commit", "-qam", "kernel: first patch", "--signoff")
    first = fixtures.git(repository, "rev-parse", "HEAD")
    source.write_text("final revision\n", encoding="utf-8")
    fixtures.git(repository, "commit", "-qam", "kernel: second patch", "--signoff")
    second = fixtures.git(repository, "rev-parse", "HEAD")
    fixtures.git(repository, "branch", "previous-base", base)
    fixtures.git(repository, "branch", "previous-tip", first)
    repo_id = open_ui(driver, repository)

    def invoke(command, **kwargs):
        return driver.invoke(command, repoId=repo_id, **kwargs)

    (repository / "MAINTAINERS").touch()
    (repository / "Kconfig").touch()
    scripts = repository / "scripts"
    scripts.mkdir()
    (scripts / "checkpatch.pl").write_text(
        r"""
use strict;
open my $read, '<', $ARGV[-1] or die $!;
local $/;
my $patch = <$read>;
die 'not a reviewed patch' unless $patch =~ /Subject: \[PATCH v2 [12]\/2\]/;
if ($patch =~ /kernel: first patch/) { print "WARNING: owned first patch\n"; exit 1; }
exit 0;
""",
        encoding="utf-8",
    )
    (scripts / "get_maintainer.pl").write_text(
        r"""
use strict;
open my $read, '<', $ARGV[-1] or die $!;
local $/;
my $patch = <$read>;
die 'not a reviewed patch' unless $patch =~ /Subject: \[PATCH v2 [12]\/2\]/;
print "reviewer\@example.test (maintainer:OWNED)\n";
""",
        encoding="utf-8",
    )
    before = fixtures.git(repository, "status", "--porcelain=v1", "--untracked-files=all")
    index = (repository / ".git" / "index").read_bytes()
    gate = fixtures.history_gate
    (gate / "target").write_text(str(repository))
    responsiveness = report["kernelSubmissionResponsiveness"] = []
    review = held_git_command(
        driver, gate, "review_mail_patch_export", "format-patch",
        {
            "repoId": repo_id, "oids": [first, second], "submissionVersion": 2,
            "coverLetter": "kernel: owned series\n\nSummary.\n\nChanges in v2:\n- Revised fixture.\n",
            "recipients": {"to": ["reviewer@example.test"], "cc": ["list@example.test"]},
            "inReplyTo": "<previous@example.test>",
        },
        responsiveness,
    )
    assert review["baseCommit"] == base and review["request"]["inReplyTo"] == "previous@example.test"
    assert [entry["oid"] for entry in review["commits"]] == [first, second]
    assert all(entry["hasSignOff"] for entry in review["commits"])
    request = review["request"]
    try:
        invoke("check_kernel_mail_patches", request=request, trustCheckout=False)
    except RuntimeError as error:
        assert "trust this checkout" in str(error), str(error)
    else:
        raise AssertionError("Kernel checkpatch ran without checkout consent")
    whitespace = invoke("check_mail_patch_whitespace", request=request)
    assert not whitespace["clean"] and "trailing whitespace" in whitespace["findings"]
    checked = invoke("check_kernel_mail_patches", request=request, trustCheckout=True)
    assert not checked["clean"] and "WARNING: owned first patch" in checked["findings"]
    suggestions = invoke("suggest_kernel_mail_recipients", request=request, trustCheckout=True)
    assert "reviewer@example.test" in suggestions["report"]
    assert suggestions["addresses"] == ["reviewer@example.test"], suggestions
    report["scenarios"].append("native-kernel-review-has-exact-base-signoffs-and-approved-diagnostics")

    comparison = invoke(
        "compare_mail_patch_revisions",
        request=request,
        previousBase=base,
        previousTip=first,
    )
    assert "kernel: first patch" in comparison and "kernel: second patch" in comparison, comparison
    assert any(" = " in line and "kernel: first patch" in line for line in comparison.splitlines()), comparison
    assert any(" > " in line and "kernel: second patch" in line for line in comparison.splitlines()), comparison
    try:
        invoke("compare_mail_patch_revisions", request=request, previousBase=first, previousTip=first)
    except RuntimeError as error:
        assert "1 to 50 patches" in str(error), str(error)
    else:
        raise AssertionError("An empty previous revision was accepted")
    assert fixtures.git(repository, "rev-parse", "HEAD") == second
    assert (repository / ".git" / "index").read_bytes() == index
    report["scenarios"].append("native-kernel-range-diff-compares-exact-revisions-without-mutating-checkout")

    output = fixtures.root / "kernel submission messages"
    assert held_git_command(
        driver, gate, "export_mail_patch_files", "format-patch",
        {"repoId": repo_id, "request": request, "destination": str(output)},
        responsiveness,
    ) == 3
    report["scenarios"].append("native-mail-patch-review-and-export-do-not-block-native-status")
    names = ["0000-cover-letter.patch", "0001.patch", "0002.patch"]
    assert sorted(item.name for item in output.iterdir()) == names
    for index_in_series, name in enumerate(names):
        text = (output / name).read_text(encoding="utf-8")
        assert f"Subject: [PATCH v2 {index_in_series}/2]" in text
        assert "To: reviewer@example.test" in text and "Cc: list@example.test" in text
        assert "In-Reply-To: <previous@example.test>" in text
        preview = invoke("preview_mail_patch_message", request=request, messageIndex=index_in_series)
        assert preview == {
            "filename": name, "text": text, "bytes": len(text.encode("utf-8")),
            "truncated": False, "lossy": False,
        }, name
    report["scenarios"].append("native-kernel-message-preview-matches-exported-cover-and-patch-bytes")

    envelope = invoke("review_mail_delivery_envelope", request=request, sender="sender@example.test")
    assert envelope["sender"] == "sender@example.test"
    assert (envelope["to"], envelope["cc"]) == (["reviewer@example.test"], ["list@example.test"])
    assert [item["filename"] for item in envelope["messages"]] == names
    for index_in_series, item in enumerate(envelope["messages"]):
        assert item["subject"].startswith(f"[PATCH v2 {index_in_series}/2]")
    report["scenarios"].append("native-kernel-envelope-review-verifies-cover-and-patches-without-sending")
    if os.environ.get("GIT_KHRONOS_NATIVE_PROVE_SEND_EMAIL") == "1":
        assert invoke("dry_run_mail_delivery", request=request, sender="sender@example.test") == envelope
        assert (repository / ".git" / "index").read_bytes() == index
        report["scenarios"].append("native-kernel-offline-git-send-email-dry-run-verifies-envelope-without-delivery")
    cover = (output / names[0]).read_text(encoding="utf-8")
    assert f"base-commit: {base}" in cover and "Changes in v2:" in cover
    rfc = invoke(
        "review_mail_patch_export", oids=[first, second], submissionVersion=2,
        coverLetter=request["coverLetter"], requestForComments=True,
    )
    assert rfc["request"]["requestForComments"] is True
    assert rfc["request"]["fingerprint"] != request["fingerprint"]
    rfc_output = fixtures.root / "kernel RFC messages"
    assert invoke("export_mail_patch_files", request=rfc["request"], destination=str(rfc_output)) == 3
    assert sorted(item.name for item in rfc_output.iterdir()) == names
    for number, name in enumerate(names):
        assert f"Subject: [RFC PATCH v2 {number}/2]" in (rfc_output / name).read_text(encoding="utf-8")
    stale_rfc = dict(rfc["request"], requestForComments=False)
    rejected_rfc = fixtures.root / "stale kernel RFC"
    try:
        invoke("export_mail_patch_files", request=stale_rfc, destination=str(rejected_rfc))
    except RuntimeError as error:
        assert "differ from the reviewed series" in str(error), str(error)
    else:
        raise AssertionError("Export accepted changed RFC intent without a new review")
    assert not rejected_rfc.exists()
    report["scenarios"].append("native-kernel-rfc-marks-cover-and-patches-and-refuses-stale-intent")
    try:
        invoke("export_mail_patch_files", request=request, destination=str(output))
    except RuntimeError as error:
        assert "new patch directory" in str(error), str(error)
    else:
        raise AssertionError("Export overwrote an existing folder")
    assert fixtures.git(repository, "rev-parse", "HEAD") == second
    assert fixtures.git(repository, "status", "--porcelain=v1", "--untracked-files=all") == before
    assert (repository / ".git" / "index").read_bytes() == index
    panel = "gk-mail-patch-panel"
    driver.click_visible('[aria-label="Preferences"]')
    driver.click_visible("#preferences-tab-git")
    driver.click_scrolled_text(f"{panel} > details > summary", "Mail patches (format-patch / am)", wait_for_ready=True)
    driver.click_scrolled_text(f"{panel} fieldset label", "Format for email submission", wait_for_ready=True)
    driver.wait("return !!document.querySelector('#mail-submission-version')")
    driver.script("""
      const count = document.querySelector('#mail-export-count');
      count.value = '2';
      count.dispatchEvent(new Event('change', { bubbles: true }));
      const version = document.querySelector('#mail-submission-version');
      version.value = '2';
      version.dispatchEvent(new Event('change', { bubbles: true }));
    """)
    driver.click_scrolled_text(f"{panel} button", "Review series", wait_for_ready=True)
    driver.click_scrolled_text(f"{panel} summary", "Compare with previous patch series", wait_for_ready=True)
    driver.wait("""return [...(document.getElementById('mail-previous-base-reference')?.options ?? [])]
      .some(option => option.textContent.trim() === 'Branch: previous-base')
      && [...(document.getElementById('mail-previous-reference')?.options ?? [])]
      .some(option => option.textContent.trim() === 'Branch: previous-tip')""")
    driver.script("""
      for (const [id, label] of [['mail-previous-base-reference', 'Branch: previous-base'],
        ['mail-previous-reference', 'Branch: previous-tip']]) {
        const field = document.getElementById(id);
        field.selectedIndex = [...field.options].findIndex(option => option.textContent.trim() === label);
        field.dispatchEvent(new Event('change', { bubbles: true }));
      }
    """)
    assert driver.script("""return ['mail-previous-base', 'mail-previous-tip']
      .map(id => document.getElementById(id).value)""") == [base, first]
    fixtures.git(repository, "branch", "-f", "previous-base", second)
    fixtures.git(repository, "branch", "-f", "previous-tip", second)
    driver.click_scrolled_text(f"{panel} button", "Compare patch revisions", wait_for_ready=True)
    actual_comparison = driver.wait("""return document.querySelector('[aria-label="Patch revision comparison"]')?.textContent""")
    assert actual_comparison == comparison
    assert fixtures.git(repository, "rev-parse", "HEAD") == second
    assert fixtures.git(repository, "status", "--porcelain=v1", "--untracked-files=all") == before
    assert (repository / ".git" / "index").read_bytes() == index
    report["scenarios"].append("native-kernel-range-diff-uses-captured-refs-after-they-move")
    driver.click_scrolled_text(f"{panel} button", "Check patch whitespace", wait_for_ready=True)
    driver.wait("""return document.querySelector('[aria-label="Patch whitespace findings"]')?.textContent.includes('trailing whitespace')""")
    expected_copy = driver.script("""return document.querySelector('[aria-label="Patch whitespace findings"]').textContent""")
    driver.click_scrolled_text(f"{panel} button", "Copy whitespace findings", wait_for_ready=True)
    driver.wait("""return [...document.querySelectorAll('gk-mail-patch-panel [role="status"]')]
      .some(status => status.textContent.trim() === 'Copied whitespace findings.');""")
    assert_private_clipboard(driver, expected_copy, panel)
    report["scenarios"].append("native-kernel-whitespace-report-copies-exact-text-to-private-clipboard")
    driver.click_scrolled_text(f"{panel} summary", "Linux kernel submission checks", wait_for_ready=True)
    driver.click_scrolled_text(f"{panel} label", "I trust this checkout's kernel scripts", wait_for_ready=True)
    driver.click_scrolled_text(f"{panel} button", "Suggest kernel recipients", wait_for_ready=True)
    driver.wait("""return document.querySelector('[aria-label="Suggested kernel recipients"]')?.textContent.includes('maintainer:OWNED')""")
    driver.click_scrolled_text(f"{panel} button", "Copy suggested addresses", wait_for_ready=True)
    driver.wait("""return [...document.querySelectorAll('gk-mail-patch-panel [role="status"]')]
      .some(status => status.textContent.trim() === 'Copied suggested addresses.');""")
    assert_private_clipboard(driver, "reviewer@example.test", panel)
    assert driver.script("""return !document.querySelector('#mail-submission-to').value
      && !document.querySelector('#mail-submission-cc').value""")
    report["scenarios"].append("native-kernel-recipient-copy-deduplicates-and-does-not-edit-the-draft")
    driver.script("""
      const choice = document.querySelector('#mail-recipient-choice-0');
      if (choice.labels[0].textContent.trim() !== 'reviewer@example.test') {
        throw new Error('The recipient picker did not expose the native suggestion');
      }
      choice.value = 'to';
    """)
    driver.click_scrolled_text(f"{panel} button", "Add selected recipients to draft", wait_for_ready=True)
    driver.wait("""return document.querySelector('#mail-submission-to')?.value === 'reviewer@example.test'
      && !document.querySelector('#mail-submission-cc')?.value
      && !document.querySelector('[aria-label="Mail-patch export review"]')
      && document.activeElement?.textContent.trim() === 'Review series';""")
    assert not (fixtures.root / "home" / "patch-series").exists()
    report["scenarios"].append("native-kernel-selected-recipient-edits-only-the-draft-until-new-review")
    driver.script("""
      const count = document.querySelector('#mail-export-count');
      count.value = '1';
      count.dispatchEvent(new Event('change', { bubbles: true }));
      const version = document.querySelector('#mail-submission-version');
      version.value = '1';
      version.dispatchEvent(new Event('change', { bubbles: true }));
    """)
    driver.click_scrolled_text(f"{panel} fieldset label", "Request comments instead of application (RFC)", wait_for_ready=True)
    driver.click_scrolled_text(f"{panel} button", "Review series", wait_for_ready=True)
    driver.click_scrolled_text(f"{panel} button", "Save separate patches…", wait_for_ready=True)
    picker = respond_to_owned_picker(
        driver.owned_display, driver.owned_session_application_pid,
        "Name a new patch folder outside the repository", fixtures.root,
    )
    driver.wait("""return document.querySelector('[data-git-operation-status]')?.textContent.includes('Mail-patch export cancelled')""")
    assert not picker["submitKeySent"]
    assert sorted(item.name for item in output.iterdir()) == names
    assert not list(fixtures.root.rglob("patch-series"))
    report["scenarios"].append("native-kernel-separate-export-opens-real-picker-and-cancel-writes-nothing")
    if not driver.script("return !!document.querySelector('gk-mail-patch-panel')"):
        driver.click_visible('[aria-label="Preferences"]')
        driver.click_visible("#preferences-tab-git")
    if not driver.script("return !!document.querySelector('gk-mail-patch-panel > details[open]')"):
        driver.click_scrolled_text(f"{panel} > details > summary", "Mail patches (format-patch / am)", wait_for_ready=True)
    if not driver.script("return !!document.querySelector('#mail-submission-version')"):
        driver.click_scrolled_text(f"{panel} fieldset label", "Format for email submission", wait_for_ready=True)
    if not driver.script("return !!document.querySelector('[aria-label=\"Mail-patch export review\"]')"):
        driver.click_scrolled_text(f"{panel} button", "Review series", wait_for_ready=True)
    driver.click_scrolled_text(f"{panel} button", "Save separate patches…", wait_for_ready=True)
    ui_output = fixtures.root / "home" / "patch-series"
    saved_picker = respond_to_owned_picker(
        driver.owned_display, driver.owned_session_application_pid,
        "Name a new patch folder outside the repository", fixtures.root, save_home_default=ui_output,
    )
    assert saved_picker["submitKeySent"]
    driver.wait("""return document.querySelector('[data-git-operation-status]')?.textContent.includes('Mail-patch series exported')""")
    assert sorted(item.name for item in ui_output.iterdir()) == ["0001.patch"]
    ui_message = (ui_output / "0001.patch").read_text()
    assert "Subject: [RFC PATCH] kernel: second patch" in ui_message
    assert "\nTo: reviewer@example.test\n" in ui_message
    assert "\nCc:" not in ui_message
    assert fixtures.git(repository, "rev-parse", "HEAD") == second
    assert fixtures.git(repository, "status", "--porcelain=v1", "--untracked-files=all") == before
    assert (repository / ".git" / "index").read_bytes() == index
    report["scenarios"].append("native-kernel-separate-export-saves-the-reviewed-patch-from-the-real-picker")
    if not driver.script("return !!document.querySelector('gk-mail-patch-panel')"):
        driver.click_visible('[aria-label="Preferences"]')
        driver.click_visible("#preferences-tab-git")
    if not driver.script("return !!document.querySelector('gk-mail-patch-panel > details[open]')"):
        driver.click_scrolled_text(f"{panel} > details > summary", "Mail patches (format-patch / am)", wait_for_ready=True)
    driver.click_scrolled_text(f"{panel} details summary", "Preview delivery with git send-email", wait_for_ready=True)
    handoff = driver.wait("""return document.querySelector('[aria-label="Send-email dry-run command"]')?.textContent""")
    assert shlex.split(handoff) == [
        "git", "-C", str(repository), "send-email", "--dry-run", "--no-format-patch", "--confirm=never",
        str(ui_output / "0001.patch"),
    ], handoff
    report["scenarios"].append("native-kernel-saved-patch-handoff-uses-originating-checkout-and-exact-files")
    report["kernelSubmission"] = {
        "base": base,
        "patches": [first, second],
        "messageSha256": {name: hashlib.sha256(Path(output, name).read_bytes()).hexdigest() for name in names},
    }
    report["scenarios"].append("native-kernel-submission-saves-exact-new-cover-and-patches-without-git-writes")
    if capture := os.environ.get("GIT_KHRONOS_NATIVE_SENDMAIL_CAPTURE"):
        capture_path = Path(capture).resolve(strict=True)
        owned = Path(__file__).resolve().parent.parent / "target/local-review"
        assert capture_path.is_relative_to(owned) and capture_path.parent.name.startswith("sendmail-fixture.")
        assert Path("/usr/sbin/sendmail").samefile(capture_path), "Refusing to test delivery against a real sendmail"
        interfaces = {line.split(":", 1)[0].strip() for line in Path("/proc/net/dev").read_text().splitlines()[2:]}
        assert interfaces == {"lo"}, "Refusing to test delivery outside an isolated loopback namespace"
        assert os.environ.get("GIT_KHRONOS_NATIVE_PROVE_SEND_EMAIL") == "1"
        ledger = Path(os.environ["GIT_KHRONOS_NATIVE_SENDMAIL_LEDGER"])
        assert not ledger.exists(), "Use a clean owned capture"
        retired = invoke("prepare_system_mail_delivery", request=request, sender="sender@example.test")["token"]
        assert invoke("discard_mail_delivery_review", token="not-the-review") is False
        assert invoke("discard_mail_delivery_review", token=retired) is True
        assert invoke("discard_mail_delivery_review", token=retired) is False
        try:
            invoke("confirm_system_mail_delivery", token=retired)
        except RuntimeError as fault:
            assert "already used" in str(fault), str(fault)
        else:
            raise AssertionError("A discarded review authorized delivery")
        planned = invoke("prepare_system_mail_delivery", request=request, sender="sender@example.test")
        assert not ledger.exists()
        try:
            invoke("confirm_system_mail_delivery", token="not-the-review")
        except RuntimeError as fault:
            assert "already used" in str(fault), str(fault)
        else:
            raise AssertionError("A wrong review token authorized delivery")
        assert not ledger.exists()
        assert invoke("confirm_system_mail_delivery", token=planned["token"]) == 3
        delivered = ledger.read_bytes()
        try:
            invoke("confirm_system_mail_delivery", token=planned["token"])
        except RuntimeError as fault:
            assert "already used" in str(fault), str(fault)
        else:
            raise AssertionError("A consumed review authorized an extra delivery")
        assert ledger.read_bytes() == delivered
        records = [json.loads(line) for line in delivered.splitlines()]
        assert len(records) == 3
        for i, entry in enumerate(records):
            assert entry["args"] == ["-i", "reviewer@example.test", "list@example.test"]
            assert entry["sender"] == "sender@example.test"
            assert entry["to"] == ["reviewer@example.test"] and entry["cc"] == ["list@example.test"]
            assert entry["reply"] == "<previous@example.test>"
            assert entry["subject"].startswith(f"[PATCH v2 {i}/2]")
        assert fixtures.git(repository, "rev-parse", "HEAD") == second
        assert fixtures.git(repository, "status", "--porcelain=v1", "--untracked-files=all") == before
        assert (repository / ".git" / "index").read_bytes() == index
        report["scenarios"].append("native-system-sendmail-submits-reviewed-series-once-to-owned-capture")
    if smtp_fixture := os.environ.get("GIT_KHRONOS_NATIVE_SMTP_FIXTURE"):
        from native_smtp_journey import packaged_smtp_journey
        packaged_smtp_journey(driver, smtp_fixture, report)
        assert fixtures.git(repository, "rev-parse", "HEAD") == second
        assert fixtures.git(repository, "status", "--porcelain=v1", "--untracked-files=all") == before
        assert (repository / ".git" / "index").read_bytes() == index
    return repository, repo_id
