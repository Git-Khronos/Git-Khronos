"""Refuse unavailable OpenPGP and X.509 identities in packaged commit/tag UI."""

import json
import subprocess

from native_acceptance import open_ui, run, seed_commit_draft
from native_signed_tag_scenarios import _create_tag_through_ui, _submit_tag
from native_worktree_scenarios import checkout_footprint
from native_x509_signing_fixture import configure_x509_signing


def _configure_openpgp(fixtures, repo):
    identity = 'Native Refusal Fixture <native-unavailable@example.test>'
    run('gpg', '--batch', '--pinentry-mode', 'loopback', '--passphrase', '',
        '--quick-generate-key', identity, 'ed25519', 'sign', '0', env=fixtures.env)
    listing = run('gpg', '--batch', '--with-colons', '--list-secret-keys', identity,
                  env=fixtures.env)
    fingerprint = next(line.split(':')[9] for line in listing.splitlines() if line.startswith('fpr:'))
    fixtures.git(repo, 'config', '--local', 'user.signingkey', fingerprint)
    fixtures.git(repo, 'config', '--local', 'gpg.format', 'openpgp')
    fixtures.git(repo, 'config', '--local', 'commit.gpgsign', 'false')
    fixtures.git(repo, 'config', '--local', 'tag.gpgsign', 'false')


def _verify_signer(fixtures, repo, kind, object_name, fingerprint):
    result = subprocess.run(
        ['git', '-C', str(repo), f'verify-{kind}', '--raw', object_name],
        capture_output=True, text=True, timeout=30, env=fixtures.env,
    )
    output = result.stdout + result.stderr
    assert result.returncode == 0, output
    verified = [line.split()[2].upper() for line in output.splitlines()
                if line.startswith('[GNUPG:] VALIDSIG ')]
    assert verified == [fingerprint.upper()], output
    return verified[0]


def unavailable_signing_identities(driver, fixtures, report):
    evidence = report['unavailableSigning'] = {}
    filename = 'fixture.txt'
    commit_form = '.commit-form'
    tag_form = '.tag-creation-dialog'
    missing = 'F0' * 20  # The suite's private keyring contains no such identity.

    def stage_and_edit(repo, label):
        file = repo / filename
        file.write_text(f'Staged {label}\n')
        fixtures.git(repo, 'add', '--', filename)
        file.write_text(f'Staged {label}\nUnstaged {label}\n')
        return file.read_bytes()

    def snapshot(repo):
        return checkout_footprint(fixtures, repo, (filename,))

    def assert_missing_identity(message):
        # Assert GnuPG's nonlocalized invalid-signer status for this exact
        # selector; an unrelated Git error must not qualify the refusal.
        assert any(line.startswith('[GNUPG:] INV_SGNR ') and line.endswith(' ' + missing)
                   for line in message.splitlines()), message

    def restore_signer(repo, intended, before):
        fixtures.git(repo, 'config', '--local', 'user.signingkey', intended)
        ready = snapshot(repo)
        assert ready['configSha256'] != before['configSha256']
        assert {k: v for k, v in ready.items() if k != 'configSha256'} == {
            k: v for k, v in before.items() if k != 'configSha256'}
        return ready

    for format_name, configure in (('openpgp', _configure_openpgp), ('x509', configure_x509_signing)):
        repo = fixtures.repository(f'owned-{format_name}-unavailable-signing', commits=3)
        configure(fixtures, repo)
        intended = fixtures.git(repo, 'config', '--local', '--get', 'user.signingkey')
        assert len(intended) == 40 and intended.upper() != missing
        evidence[format_name] = data = {}

        # Start with a both-staged-and-unstaged file to catch accidental
        # implicit staging, cleanup, or any fallback to an unsigned commit.
        dirty = stage_and_edit(repo, 'commit payload')
        staged_tree = fixtures.git(repo, 'write-tree')
        fixtures.git(repo, 'config', '--local', 'user.signingkey', missing)
        repo_id = open_ui(driver, repo)
        draft = f'Retry the {format_name} signature explicitly'
        seed_commit_draft(driver, repo, draft)
        driver.click_visible(commit_form + ' input[name=signCommit]')
        commit_state = """const form = document.querySelector('.commit-form');
          return [form.querySelector('#commit-summary').value, form.elements.signCommit.checked];"""
        assert driver.script(commit_state) == [draft, True]
        before = snapshot(repo)
        driver.activate_visible_by_key(commit_form + ' button[type=submit]')
        error = driver.wait("""const text = document.querySelector('gk-error-toast [role=alert]')?.textContent.trim();
          return /sign/i.test(text ?? '') && !document.querySelector('.commit-form button[type=submit]')?.disabled
            && text;""")
        assert_missing_identity(error)
        assert driver.script(commit_state) == [draft, True]
        assert snapshot(repo) == before
        data['commitRefusal'] = {'message': error, 'unchanged': before, 'draftRetained': True}
        report['scenarios'].append(f'native-{format_name}-missing-identity-keeps-commit-draft-and-checkout')

        ready = restore_signer(repo, intended, before)
        assert driver.script(commit_state) == [draft, True]
        driver.activate_visible_by_key(commit_form + ' button[type=submit]')
        driver.wait("return [...document.querySelectorAll('.commit-row[data-commit-oid]')]"
                    f".some(row => row.textContent.includes({json.dumps(draft)}))")
        oid = fixtures.git(repo, 'rev-parse', 'HEAD')
        assert fixtures.git(repo, 'rev-parse', 'HEAD^') == before['head']
        assert fixtures.git(repo, 'rev-parse', 'HEAD^{tree}') == staged_tree
        assert fixtures.git(repo, 'log', '-1', '--format=%s') == draft
        assert (repo / filename).read_bytes() == dirty
        assert fixtures.git(repo, 'diff', '--cached', '--name-only') == ''
        after = snapshot(repo)
        assert after['references'] == f'{oid} refs/heads/main'
        assert after['configSha256'] == ready['configSha256']
        data['commitRetry'] = {'oid': oid, 'verifiedFingerprint': _verify_signer(fixtures, repo, 'commit', oid, intended)}
        report['scenarios'].append(f'native-{format_name}-commit-explicit-retry-signs-exact-staged-tree')

        stage_and_edit(repo, 'tag payload')
        fixtures.git(repo, 'config', '--local', 'user.signingkey', missing)
        tag = f'v9.8.7-{format_name}-explicit-retry'
        annotation = f'Keep the reviewed {format_name} tag annotation'
        repo_id = _create_tag_through_ui(driver, repo, tag, message=annotation, signed=True, submit=False)
        tag_state = """const form = document.querySelector('.tag-creation-dialog');
          return [form.elements.tagName.value, form.elements.tagMessage.value, form.elements.signTag.checked];"""
        assert driver.script(tag_state) == [tag, annotation, True]
        before = snapshot(repo)
        driver.activate_visible_by_key(tag_form + ' button.confirm-action')
        error = driver.wait("""const error = document.querySelector('.tag-creation-dialog #tag-creation-error');
          const submit = document.querySelector('.tag-creation-dialog button.confirm-action');
          return /sign/i.test(error?.textContent ?? '') && !!submit && !submit.disabled
            && submit.getAttribute('aria-describedby') === error.id && error.textContent.trim();""")
        assert_missing_identity(error)
        assert driver.script(tag_state) == [tag, annotation, True]
        assert snapshot(repo) == before
        data['tagRefusal'] = {'message': error, 'unchanged': before, 'reviewRetained': True}
        report['scenarios'].append(f'native-{format_name}-missing-identity-keeps-tag-review-and-checkout')

        ready = restore_signer(repo, intended, before)
        assert driver.script(tag_state) == [tag, annotation, True]
        _submit_tag(driver)
        reference = f'refs/tags/{tag}'
        tag_oid = fixtures.git(repo, 'rev-parse', reference)
        assert fixtures.git(repo, 'cat-file', '-t', tag_oid) == 'tag'
        assert fixtures.git(repo, 'rev-parse', reference + '^{}') == before['head']
        assert annotation in fixtures.git(repo, 'cat-file', 'tag', tag_oid)
        after = snapshot(repo)
        assert set(after['references'].splitlines()) == {ready['references'], f'{tag_oid} {reference}'}
        assert {k: v for k, v in after.items() if k != 'references'} == {
            k: v for k, v in ready.items() if k != 'references'}
        data['tagRetry'] = {'oid': tag_oid, 'verifiedFingerprint': _verify_signer(fixtures, repo, 'tag', tag, intended)}
        report['scenarios'].append(f'native-{format_name}-tag-explicit-retry-signs-reviewed-annotation-and-target')
    return repo, repo_id
