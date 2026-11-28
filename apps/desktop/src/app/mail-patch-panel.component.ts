import { ChangeDetectionStrategy, Component, DestroyRef, ElementRef, Injectable, computed, effect, inject, input, signal, untracked, viewChild } from '@angular/core';
import { ipc } from '@git-khronos/contracts';
import { open, save } from '@tauri-apps/plugin-dialog';
import type { CommitSummary, KernelMailRecipientSuggestions, MailDeliveryEnvelope, MailSmtpTransport, MailPatchAction, MailPatchImportReview, MailPatchMessagePreview, MailPatchProgress, MailPatchReview, MailPatchWhitespaceReport } from '@git-khronos/contracts';
import { GitKhronosService, type ActivityReporter } from './git-khronos.service';
import { GitHelpComponent } from './git-help.component';
import { repositoryOperationState } from './repository-operation';

const MAX_SERIES = 500;
const shellQuote = (value: string) => "'" + value.replaceAll("'", "'\"'\"'") + "'";
const isPosixHandoffPath = (value: string) =>
  value.startsWith('/') && !value.startsWith('//') && !/[\u0000-\u001f\u007f]/u.test(value);

function sendEmailDryRun(checkout: string, destination: string, review: MailPatchReview, count: number): string {
  const hasCover = Boolean(review.request.coverLetter);
  if (!isPosixHandoffPath(checkout) || !isPosixHandoffPath(destination)
    || count !== review.commits.length + Number(hasCover)) return '';
  const directory = destination.replace(/\/+$/, '');
  const names = review.commits.map((_, index) => String(index + 1).padStart(4, '0') + '.patch');
  if (hasCover) names.unshift('0000-cover-letter.patch');
  return 'git -C ' + shellQuote(checkout) + ' send-email --dry-run --no-format-patch --confirm=never '
    + names.map(name => shellQuote(directory + '/' + name)).join(' ');
}

type SubmissionDraft = {
  enabled: boolean; version: number; rfc: boolean; cover: string; to: string; cc: string; reply: string; notes: string;
};
const emptySubmissionDraft: SubmissionDraft = { enabled: false, version: 1, rfc: false, cover: '', to: '', cc: '', reply: '', notes: '' };

type SmtpDraft = { sender: string; host: string; port: string; tls: 'startTls' | 'implicitTls'; username: string };
const emptySmtpDraft: SmtpDraft = { sender: '', host: '', port: '587', tls: 'startTls', username: '' };

@Injectable({ providedIn: 'root' })
class MailSubmissionDrafts {
  private readonly drafts = new Map<string, SubmissionDraft>();
  private readonly smtpDrafts = new Map<string, SmtpDraft>();
  readSmtp(repoId: string): SmtpDraft { return this.smtpDrafts.get(repoId) ?? emptySmtpDraft; }
  writeSmtp(repoId: string, draft: SmtpDraft): void {
    this.smtpDrafts.delete(repoId);
    this.smtpDrafts.set(repoId, draft);
    if (this.smtpDrafts.size > 8) {
      const oldest = this.smtpDrafts.keys().next().value;
      if (oldest !== undefined) this.smtpDrafts.delete(oldest);
    }
  }
  private readonly lastHandoff = signal<{ scope: string; destination: string; command: string } | null>(null);
  handoff(scope: string) {
    const saved = this.lastHandoff();
    return saved?.scope === scope ? saved : null;
  }
  setHandoff(scope: string, destination: string, command: string): void {
    this.lastHandoff.set({ scope, destination, command });
  }
  read(key: string): SubmissionDraft { return this.drafts.get(key) ?? emptySubmissionDraft; }
  clear(key: string): void { this.drafts.delete(key); }
  write(key: string, draft: SubmissionDraft): void {
    this.drafts.delete(key);
    this.drafts.set(key, draft);
    if (this.drafts.size > 8) {
      const oldest = this.drafts.keys().next().value;
      if (oldest !== undefined) this.drafts.delete(oldest);
    }
  }
}

@Component({
  selector: 'gk-mail-patch-panel',
  imports: [GitHelpComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <details #panel class="form-disclosure" [attr.aria-busy]="pending()">
      <summary>Mail patches (format-patch / am)</summary>
      <p>Exchange commits as email-formatted patches that keep each author, date and message.
        Applying records you as committer; signatures, notes and merge commits are not carried.</p>
      @if (error()) { <p role="alert" tabindex="-1">{{ error() }}</p> }
      @if (pending()) { <p role="status">{{ git.activity() }}</p> }
      @if (notice()) { <p #noticeRegion role="status" tabindex="-1">{{ notice() }}</p> }
      @if (completedReport()) { <pre tabindex="0" aria-label="Git am report">{{ completedReport() }}</pre> }
      @if (handoff(); as saved) {
        <p>Last separate patch export: <code>{{ saved.destination }}</code></p>
        <button type="button" [disabled]="disabled() || pending()" (click)="copyHandoff('destination')">Copy patch folder path</button>
        @if (saved.command; as command) {
          <details>
            <summary>Preview delivery with git send-email</summary>
            <p>Run this dry-run command in a POSIX shell to review your mail configuration and recipients. It uses the checkout you exported from. Git may run local validation hooks. Git Khronos does not run it or send mail.</p>
            <pre tabindex="0" aria-label="Send-email dry-run command">{{ command }}</pre>
            <button type="button" [disabled]="disabled() || pending()" (click)="copyHandoff('command')">Copy dry-run command</button>
          </details>
        }
        @if (handoffFeedback()) { <p role="status">{{ handoffFeedback() }}</p> }
      }
      @if (active()) {
        <section #stopRegion role="region" aria-label="Mail-patch application paused" tabindex="-1">
          <strong>Patch application paused</strong>
          @if (progress(); as state) {
            <p>Patch {{ state.current ?? '?' }} of {{ state.total ?? '?' }}.</p>
            @if (state.message) { <pre tabindex="0" aria-label="Git am report">{{ state.message }}</pre> }
          }
          <p>Resolve conflicts or fix the reported problem, stage the result, then Continue.
            Skip discards the current patch and resumes the series. Abort asks Git to restore the
            pre-application state; Git may decline to rewind if HEAD moved. Ordinary commits are
            refused until this finishes.</p>
          <div class="actions">
            <button type="button" [disabled]="disabled() || pending()" (click)="control('continue')">Continue</button>
            <button type="button" [disabled]="disabled() || pending()" (click)="control('skip')">Skip this patch</button>
            <button type="button" [disabled]="disabled() || pending()" (click)="control('abort')">Abort</button>
          </div>
        </section>
      } @else {
        <fieldset [disabled]="disabled() || pending()">
          <legend>Export recent commits of {{ branchName() || 'HEAD' }}</legend>
          <label for="mail-export-count">Number of commits ending at HEAD</label>
          <input id="mail-export-count" type="number" min="1" [max]="chain().length || 1"
            [value]="count()" (change)="setCount(countInput.value); countInput.value = '' + count()" #countInput aria-describedby="mail-export-scope" />
          @if (baseOptions().length) {
            <label for="mail-export-base">Start after base commit</label>
            <select id="mail-export-base" #baseInput [value]="'' + chosen().length"
              (change)="setCount(baseInput.value)" aria-describedby="mail-export-scope">
              @for (base of baseOptions(); track base.count) {
                <option [value]="'' + base.count" [selected]="base.count === chosen().length">{{ base.label }}</option>
              }
            </select>
          }
          <p id="mail-export-scope">{{ chain().length ? chosen().length + ' of ' + chain().length + ' available ordinary commits, oldest first.' : 'No exportable commits are loaded. Merge commits stop the range.' }}</p>
          <ol tabindex="0" aria-label="Commits to export">
            @for (commit of chosen(); track commit.oid) { <li>{{ commit.subject }} <span>{{ commit.oid.slice(0, 10) }}</span></li> }
          </ol>
          <label><input #submitMode type="checkbox" [checked]="submissionMode()"
            (change)="updateDraft({ enabled: submitMode.checked })" /> Format for email submission</label>
          @if (submissionMode()) {
            <label for="mail-submission-version">Patch series version</label>
            <input id="mail-submission-version" #versionInput type="number" min="1" max="999"
              [value]="submissionVersion()" (change)="setSubmissionVersion(versionInput.value); versionInput.value = '' + submissionVersion()" />
            <label><input #rfc type="checkbox" [checked]="submissionDraft().rfc"
              (change)="updateDraft({ rfc: rfc.checked })" /> Request comments instead of application (RFC)</label>
            <label for="mail-submission-cover">Cover letter (optional)</label>
            <textarea id="mail-submission-cover" #coverInput rows="5" maxlength="32768"
              [value]="coverLetter()" (input)="updateDraft({ cover: coverInput.value })"
              aria-describedby="mail-submission-cover-help"></textarea>
            <p id="mail-submission-cover-help">Enter a subject, a blank line, then a summary and any changes since the previous version. Cover letters require Git 2.43 or newer.</p>
            @if (singlePatchNotesAvailable()) {
              <label for="mail-submission-notes">Single-patch revision notes (optional)</label>
              <textarea id="mail-submission-notes" #notesInput rows="4" maxlength="8192"
                [value]="submissionDraft().notes" (input)="updateDraft({ notes: notesInput.value })"
                aria-describedby="mail-submission-notes-help"></textarea>
              <p id="mail-submission-notes-help">These notes appear below the patch divider for reviewers and are not part of the applied commit message.</p>
            } @else if (submissionDraft().notes.trim()) {
              <p>Draft revision notes are kept but not included. Use one patch, version 2 or newer, and leave the cover letter empty to include them.</p>
            }
            <label for="mail-submission-to">To addresses (optional)</label>
            <input id="mail-submission-to" #toInput type="text" maxlength="4096" [value]="toAddresses()"
              (input)="updateDraft({ to: toInput.value })" aria-describedby="mail-recipient-help" />
            <label for="mail-submission-cc">Cc addresses (optional)</label>
            <input id="mail-submission-cc" #ccInput type="text" maxlength="4096" [value]="ccAddresses()"
              (input)="updateDraft({ cc: ccInput.value })" aria-describedby="mail-recipient-help" />
            <p id="mail-recipient-help">Enter bare addresses separated by commas. The same headers are included on each exported message.</p>
            <label for="mail-submission-reply">Reply to Message-ID (optional)</label>
            <input id="mail-submission-reply" #replyInput type="text" maxlength="1024" [value]="replyMessageId()"
              (input)="updateDraft({ reply: replyInput.value })" aria-describedby="mail-reply-help" />
            <p id="mail-reply-help">Use a Message-ID to reply to an earlier discussion, such as a bug report. You can extract the ID from a lore.kernel.org message link without opening it. To point reviewers to a previous revision, add a link to your cover letter or single-patch revision notes instead.</p>
            @if (loreMessageId(); as archiveId) {
              <button type="button" (click)="useLoreMessageId(archiveId)">Use Message-ID from lore link</button>
            }
            @if (loreRevisionLink(); as archive) {
              <button type="button" (click)="moveReplyToRevision(archive)">
                {{ archive.destination === 'cover' ? 'Link previous revision in cover instead' : 'Link previous revision in notes instead' }}
              </button>
            }
            <gk-git-help topic="kernel-submission" label="Learn about kernel patch submission…" [disabled]="disabled() || pending()" />
            <p>Draft fields are kept in this app session for this repository and HEAD. A saved draft is not a review.</p>
            <button type="button" (click)="clearDraft()">Clear submission draft</button>
            <p>Adds a PATCH subject prefix and records the base in one exported mailbox file. Nothing is sent.</p>
          }
          <button #reviewExportButton type="button" [disabled]="!chosen().length" (click)="reviewExport()">Review series</button>
        </fieldset>
        @if (currentExportReview(); as checked) {
          <section #exportRegion role="region" aria-label="Mail-patch export review" tabindex="-1">
            <strong>{{ checked.commits.length }} patches, {{ checked.request.bytes }} bytes</strong>
            @if (checked.request.submissionVersion; as version) {
              <p>Email submission format · version {{ version }}. Saving does not send mail.</p>
              @if (checked.request.requestForComments) { <p>Subject prefix: <code>RFC PATCH</code> (request for comments).</p> }
              @if (checked.request.recipients; as recipients) {
                @if (recipients.to.length) { <p>To: {{ recipients.to.join(', ') }}</p> }
                @if (recipients.cc.length) { <p>Cc: {{ recipients.cc.join(', ') }}</p> }
              }
              @if (checked.request.inReplyTo; as original) { <p>Replies to: <code>&lt;{{ original }}&gt;</code></p> }
              @if (checked.request.coverLetter; as cover) {
                <p>Cover letter:</p>
                <pre>{{ cover }}</pre>
              }
              @if (checked.request.revisionNotes; as notes) {
                <p>Single-patch revision notes:</p>
                <pre>{{ notes }}</pre>
              }
            }
            @if (checked.baseCommit; as base) {
              <p>Base commit: <code>{{ base }}</code>. Start from this commit to reproduce the series on its original base.</p>
              <button type="button" [disabled]="disabled() || pending()" (click)="copyReviewText(checked, base, 'base commit')">Copy base commit</button>
            } @else {
              <p>This series starts with the root commit and has no base commit.</p>
            }
            <p>Check sign-offs before submitting upstream. Git Khronos only checks whether a nonempty
              <code>Signed-off-by:</code> trailer is present; it does not verify identity or consent.</p>
            <ol aria-label="Patch sign-offs">
              @for (commit of checked.commits; track commit.oid) {
                <li>{{ commit.subject }} — {{ commit.hasSignOff ? 'Sign-off present' : 'No sign-off trailer' }}</li>
              }
            </ol>
            @for (commit of checked.commits; track commit.oid) {
              @if (commit.empty) { <p>“{{ commit.subject }}” has no changes; Git am will stop on it.</p> }
            }
            <p>Committed contents, including secrets, are written in plain text. Save a new file outside
              the repository; existing files are never overwritten.</p>
            <p>Git checks whitespace in each patch. This is not the kernel's full checkpatch review.</p>
            @if (whitespaceResult(); as result) {
              @if (result.review === checked) {
                <p role="status">{{ result.report.clean ? 'Git found no whitespace issues.' : 'Git found whitespace issues.' }}</p>
                @if (!result.report.clean && result.report.findings) {
                  <pre tabindex="0" aria-label="Patch whitespace findings">{{ result.report.findings }}</pre>
                  <button type="button" [disabled]="disabled() || pending()"
                    (click)="copyReviewText(checked, result.report.findings, 'whitespace findings')">Copy whitespace findings</button>
                }
              }
            }
            @if (checked.baseCommit; as currentBase) {
              <details>
                <summary>Compare with previous patch series</summary>
                <p>Enter full commit IDs or choose saved refs to capture the previous base and tip. Git compares the two committed series without changing either. The output is for review, not a patch to apply.</p>
                <label for="mail-previous-base">Previous base commit ID</label>
                <input id="mail-previous-base" #previousBaseInput type="text" maxlength="64"
                  [value]="previousBase()" [disabled]="pending() || disabled()"
                  (input)="previousBase.set(previousBaseInput.value.trim()); rangeComparison.set(null)" />
                <button type="button" [disabled]="pending() || disabled()"
                  (click)="previousBase.set(currentBase); rangeComparison.set(null)">Use current base</button>
                @if (savedRevisionChoices().length) {
                  <label for="mail-previous-base-reference">Previous base from a saved ref</label>
                  <select id="mail-previous-base-reference" #previousBaseReference [disabled]="pending() || disabled()"
                    (change)="choosePreviousRevision(checked, 'base', previousBaseReference.value); previousBaseReference.value = ''">
                    <option value="">Choose a local branch or loaded tag</option>
                    @for (choice of savedRevisionChoices(); track choice.ref) {
                      <option [value]="choice.oid">{{ choice.label }}</option>
                    }
                  </select>
                }
                <label for="mail-previous-tip">Previous tip commit ID</label>
                <input id="mail-previous-tip" #previousTipInput type="text" maxlength="64"
                  [value]="previousTip()" [disabled]="pending() || disabled()"
                  (input)="previousTip.set(previousTipInput.value.trim()); rangeComparison.set(null)" />
                @if (savedRevisionChoices().length) {
                  <label for="mail-previous-reference">Previous tip from a saved ref</label>
                  <select id="mail-previous-reference" #previousReference [disabled]="pending() || disabled()"
                    (change)="choosePreviousRevision(checked, 'tip', previousReference.value); previousReference.value = ''">
                    <option value="">Choose a local branch or loaded tag</option>
                    @for (choice of savedRevisionChoices(); track choice.ref) {
                      <option [value]="choice.oid">{{ choice.label }}</option>
                    }
                  </select>
                }
                <button type="button" [disabled]="pending() || disabled() || !previousRangeReady()"
                  (click)="compareRevisions()">Compare patch revisions</button>
                @if (rangeComparison(); as result) {
                  @if (result.review === checked) {
                    <p role="status">Range comparison ready.</p>
                    <pre tabindex="0" aria-label="Patch revision comparison">{{ result.text }}</pre>
                    <button type="button" [disabled]="pending() || disabled()"
                      (click)="copyReviewText(checked, result.text, 'patch revision comparison')">Copy range comparison</button>
                  }
                }
              </details>
            }
            @if (checked.request.submissionVersion) {
              <details>
                <summary>Review sender and recipients</summary>
                <p>Verify the intended addresses against every message in the reviewed series. This does not check mail transport settings or send anything.</p>
                <label for="mail-delivery-sender">Intended sender email address</label>
                <input id="mail-delivery-sender" type="email" #senderInput maxlength="254"
                  [value]="smtpDraft().sender" [disabled]="disabled() || pending()" (input)="updateSmtpDraft({ sender: senderInput.value })" />
                <button type="button" [disabled]="disabled() || pending() || !senderInput.value.trim() || !checked.request.recipients?.to.length"
                  (click)="reviewDelivery(checked, senderInput.value)">Verify sender and recipients</button>
                <button type="button" [disabled]="disabled() || pending() || !senderInput.value.trim() || !checked.request.recipients?.to.length"
                  (click)="reviewDelivery(checked, senderInput.value, true)">Run offline git send-email dry run</button>
                <p>Requires git-send-email. The offline dry run ignores mail settings and does not connect to a server.</p>
                <button #prepareSendmailButton type="button" [disabled]="disabled() || pending() || !senderInput.value.trim() || !checked.request.recipients?.to.length"
                  (click)="prepareSystemDelivery(checked, senderInput.value)">Prepare delivery with system sendmail</button>
                <details>
                  <summary #smtpDisclosure>Direct SMTP delivery</summary>
                  <label for="mail-smtp-host">SMTP server hostname</label>
                  <input id="mail-smtp-host" #smtpHost type="text" maxlength="253" spellcheck="false" [disabled]="disabled() || pending()"
                    [value]="smtpDraft().host" (input)="updateSmtpDraft({ host: smtpHost.value })" />
                  <label for="mail-smtp-tls">SMTP encryption</label>
                  <select id="mail-smtp-tls" #smtpTls [disabled]="disabled() || pending()"
                    (change)="setSmtpTls(smtpTls.value)">
                    <option value="startTls" [selected]="smtpDraft().tls === 'startTls'">STARTTLS</option>
                    <option value="implicitTls" [selected]="smtpDraft().tls === 'implicitTls'">Implicit TLS</option>
                  </select>
                  <label for="mail-smtp-port">SMTP port</label>
                  <input id="mail-smtp-port" #smtpPort type="number" required min="1" max="65535" [value]="smtpDraft().port"
                    [disabled]="disabled() || pending()" (input)="updateSmtpDraft({ port: smtpPort.value })" />
                  <label for="mail-smtp-user">SMTP username (optional)</label>
                  <input id="mail-smtp-user" #smtpUser type="text" maxlength="254" autocomplete="off" spellcheck="false"
                    [value]="smtpDraft().username" [disabled]="disabled() || pending()" (input)="updateSmtpDraft({ username: smtpUser.value })" />
                  <p>Your provider may require an app password. If authentication is enabled, the app asks for it after confirmation. The review does not connect to the server.</p>
                  <p>These fields stay in this app session for this repository. Passwords and send approvals are never saved here.</p>
                  <button type="button" [disabled]="disabled() || pending()" (click)="updateSmtpDraft(emptySmtp)">Clear mail connection settings</button>
                  <button #prepareSmtpButton type="button" [disabled]="disabled() || pending() || !senderInput.value.trim() || !checked.request.recipients?.to.length || !smtpHost.value.trim() || !smtpPort.validity.valid"
                    (click)="prepareSmtpDelivery(checked, senderInput.value, smtpHost.value, smtpPort.value, smtpTls.value, smtpUser.value)">Prepare SMTP delivery</button>
                </details>
                @if (!checked.request.recipients?.to.length) { <p>Add at least one To address, then review the series again.</p> }
                @if (deliveryReview(); as result) {
                  @if (result.review === checked) {
                    <div #deliveryRegion role="region" aria-label="Verified submission addresses" tabindex="-1">
                      @if (result.dryRun) { <p role="status">Offline Git dry run verified the reported sender, recipients and subjects. Nothing was sent.</p> }
                      <p>Intended From: {{ result.envelope.sender }}</p>
                      <p>To: {{ result.envelope.to.join(', ') }}</p>
                      <p>Cc: {{ result.envelope.cc.join(', ') || 'None' }}</p>
                      <ol aria-label="Verified message subjects">
                        @for (message of result.envelope.messages; track message.filename) {
                          <li><code>{{ message.filename }}</code>: {{ message.subject }}</li>
                        }
                      </ol>
                      @if (result.token) {
                        @if (result.smtp; as smtp) {
                          <p>Delivery: <code>{{ smtp.host }}:{{ smtp.port }}</code> · {{ smtp.tls === 'startTls' ? 'STARTTLS' : 'implicit TLS' }}.
                            {{ smtp.username ? 'Authentication: ' + smtp.username : 'No SMTP authentication' }}</p>
                        } @else {
                          <p>Delivery uses this computer's <code>/usr/sbin/sendmail</code>.</p>
                        }
                        <p>This review expires after five minutes. A failure may mean some messages were accepted; check before trying again.</p>
                        <label><input type="checkbox" [checked]="deliveryConfirmed()" [disabled]="disabled() || pending()"
                          (change)="deliveryConfirmed.set($any($event.target).checked)" /> I reviewed the sender, recipients and messages and want to send them</label>
                        <button type="button" [disabled]="disabled() || pending() || !deliveryConfirmed()"
                          (click)="confirmSystemDelivery(checked, result.token)">Send reviewed patches</button>
                        <button type="button" [disabled]="pending()" (click)="cancelPreparedDelivery()">Cancel delivery review</button>
                      }
                    </div>
                  }
                }
              </details>
              <details>
                <summary>Preview exported messages</summary>
                <p>Review the generated patch text and headers before saving. Your mail tool may change headers at delivery time.</p>
                <label for="mail-preview-message">Message to preview</label>
                <select id="mail-preview-message" #messageChoice [disabled]="disabled() || pending()" (change)="messagePreview.set(null)">
                  @if (checked.request.coverLetter) {
                    <option value="0">Cover letter</option>
                  }
                  @for (commit of checked.commits; track commit.oid; let index = $index) {
                    <option [value]="index + (checked.request.coverLetter ? 1 : 0)">{{ index + 1 }}. {{ commit.subject }}</option>
                  }
                </select>
                <button type="button" [disabled]="disabled() || pending() || !messageChoice.value"
                  (click)="previewMessage(checked, messageChoice.value)">Load message preview</button>
                @if (messagePreview(); as result) {
                  @if (result.review === checked) {
                    <p role="status">{{ result.preview.filename }} · {{ result.preview.bytes }} bytes
                      @if (result.preview.truncated) { · Preview limited to the first 64 KiB. }
                      @if (result.preview.lossy) { · Non-UTF-8 bytes are replaced in this preview. }
                    </p>
                    <pre tabindex="0" aria-label="Generated patch message">{{ result.preview.text }}</pre>
                  }
                }
              </details>
            }
            @if (checked.request.submissionVersion) {
              <details>
                <summary>Linux kernel submission checks</summary>
                <p>These actions run scripts/checkpatch.pl or scripts/get_maintainer.pl from the open checkout with your user permissions. Only run them on a checkout you trust. They inspect patches individually, not the cover letter.</p>
                <label><input type="checkbox" #trustKernel [checked]="kernelApproval() === checked"
                  [disabled]="pending() || disabled()" (change)="kernelApproval.set(trustKernel.checked ? checked : null)" />
                  I trust this checkout's kernel scripts</label>
                <button type="button" [disabled]="pending() || disabled() || kernelApproval() !== checked"
                  (click)="checkKernelPatches()">Run kernel checkpatch</button>
                <button type="button" [disabled]="pending() || disabled() || kernelApproval() !== checked"
                  (click)="suggestKernelRecipients()">Suggest kernel recipients</button>
                @if (recipientResult(); as suggestions) {
                  @if (suggestions.review === checked) {
                    <p role="status">Review these suggestions against the subsystem instructions. No recipients were added.</p>
                    <pre tabindex="0" aria-label="Suggested kernel recipients">{{ suggestions.result.report }}</pre>
                    <button type="button" [disabled]="disabled() || pending()"
                      (click)="copyReviewText(checked, suggestions.result.report, 'recipient suggestions')">Copy recipient suggestions</button>
                    @if (suggestions.result.addresses.length) {
                      <p>Copy bare addresses to paste into To or Cc after choosing the right recipients. The review accepts at most 32 addresses.</p>
                      <button type="button" [disabled]="disabled() || pending()"
                        (click)="copyReviewText(checked, suggestions.result.addresses.join(', '), 'suggested addresses')">Copy suggested addresses</button>
                      <form (submit)="$event.preventDefault(); addSuggestedRecipients(checked, recipientChoices)" #recipientChoices>
                        <fieldset [disabled]="disabled() || pending()">
                          <legend>Choose addresses to add to your draft</legend>
                          @for (address of suggestions.result.addresses; track address; let index = $index) {
                            <div class="recipient-choice">
                              <label [attr.for]="'mail-recipient-choice-' + index">{{ address }}</label>
                              <select [id]="'mail-recipient-choice-' + index" [name]="'recipient-' + index">
                                <option value="">Do not add</option>
                                <option value="to">Add to To</option>
                                <option value="cc">Add to Cc</option>
                              </select>
                            </div>
                          }
                          <button type="submit">Add selected recipients to draft</button>
                        </fieldset>
                      </form>
                      @if (recipientDraftError(); as issue) { <p role="alert">{{ issue }}</p> }
                    }
                  }
                }
                @if (kernelResult(); as result) {
                  @if (result.review === checked) {
                    <p role="status">{{ result.report.clean ? 'Checkpatch reported no patch violations.' : 'Checkpatch reported patch violations.' }}</p>
                    @if (result.report.findings) {
                      <pre tabindex="0" aria-label="Kernel checkpatch findings">{{ result.report.findings }}</pre>
                      <button type="button" [disabled]="disabled() || pending()"
                        (click)="copyReviewText(checked, result.report.findings, 'checkpatch findings')">Copy checkpatch findings</button>
                    }
                  }
                }
              </details>
            }
            @if (clipboardResult(); as copy) {
              @if (copy.review === checked) { <p role="status">{{ copy.message }}</p> }
            }
            <div class="actions">
              <button type="button" (click)="cancelExportReview()">Cancel</button>
              <button type="button" [disabled]="disabled() || pending()" (click)="checkWhitespace()">Check patch whitespace</button>
              <button type="button" [disabled]="disabled() || pending()" (click)="exportSeries()">Save series…</button>
              @if (checked.request.submissionVersion) {
                <button type="button" [disabled]="disabled() || pending()" (click)="exportSeries(true)">Save separate patches…</button>
              }
            </div>
          </section>
        }
        <button #chooseButton type="button" [disabled]="disabled() || pending()" (click)="reviewImport()">Choose series to apply…</button>
        @if (importReview(); as checked) {
          <section #importRegion role="region" aria-label="Mail-patch import review" tabindex="-1">
            <strong>Apply {{ checked.patches.length }} patches on {{ shortBranch(checked.request.branch) }}</strong>
            <ol tabindex="0" aria-label="Patches to apply">
              @for (patch of checked.patches; track $index) {
                <li>{{ patch.subject }} — {{ patch.authorName }} &lt;{{ patch.authorEmail }}&gt;
                  @if (patch.empty) { <em>(empty: Git am will stop; choose Skip)</em> }</li>
              }
            </ol>
            <p>Each patch becomes a new commit on the current branch. The current tip is saved as a
              protected recovery reference first. Commit hooks and configured signing run normally.
              Conflicts pause with Continue, Skip and Abort; no three-way fallback is attempted.</p>
            <div class="actions">
              <button type="button" (click)="cancelImport()">Cancel</button>
              <button type="button" [disabled]="disabled() || pending()" (click)="applySeries()">Apply patches</button>
            </div>
          </section>
        }
        <p>Series up to 16 MiB and {{ max }} patches. Applying requires a committed current branch with
          no staged or modified tracked files; untracked files are kept.</p>
      }
      <gk-git-help topic="mail-patch" label="Learn about format-patch and am…" [disabled]="disabled() || pending()" />
    </details>
  `,
  styles: [`
    :host { display: block; margin-top: 16px; } p, label, li { font-size: 12px; line-height: 1.5; overflow-wrap: anywhere; }
    fieldset, section { min-width: 0; margin: 12px 0; padding: 10px; border: 1px solid var(--inspector-divider); }
    label { display: block; margin: 8px 0; } li span { opacity: .7; font-family: monospace; }
    input { min-height: 28px; width: 96px; background: var(--inspector-row); color: var(--text); }
    #mail-delivery-sender, #mail-smtp-host, #mail-smtp-user { box-sizing: border-box; width: min(100%, 32rem); }
    #mail-previous-base, #mail-previous-tip { box-sizing: border-box; width: min(100%, 68ch); font-family: monospace; }
    #mail-previous-base-reference, #mail-previous-reference { max-width: 100%; }
    textarea { box-sizing: border-box; width: 100%; resize: vertical; }
    pre { max-height: 200px; overflow: auto; white-space: pre-wrap; overflow-wrap: anywhere; }
    ol { max-height: 200px; overflow: auto; padding-left: 24px; }
    button { min-height: 28px; padding: 6px 8px; background: var(--inspector-row); color: var(--text); cursor: pointer; }
    .recipient-choice { display: flex; align-items: center; flex-wrap: wrap; gap: 4px 10px; margin: 6px 0; }
    .recipient-choice label { margin: 0; }
    .recipient-choice select { min-height: 28px; background: var(--inspector-row); color: var(--text); }
    .actions { display: flex; flex-wrap: wrap; gap: 8px; } button:disabled, fieldset:disabled { opacity: .5; cursor: default; }
    button:focus-visible, input:focus-visible, select:focus-visible, summary:focus-visible, section:focus-visible, pre:focus-visible, ol:focus-visible { outline: 2px solid var(--accent); outline-offset: 2px; }
    [role=alert] { color: var(--danger); }
  `],
})
export class MailPatchPanelComponent {
  private readonly reviewExportButton = viewChild<ElementRef<HTMLButtonElement>>('reviewExportButton');
  private readonly replyInput = viewChild<ElementRef<HTMLInputElement>>('replyInput');
  private readonly notesInput = viewChild<ElementRef<HTMLTextAreaElement>>('notesInput');
  private readonly coverInput = viewChild<ElementRef<HTMLTextAreaElement>>('coverInput');
  readonly git = inject(GitKhronosService);
  readonly repositoryId = input.required<string>();
  readonly disabled = input(false);
  readonly max = MAX_SERIES;
  readonly pending = signal(false);
  readonly count = signal(1);
  private readonly submissionDrafts = inject(MailSubmissionDrafts);
  readonly submissionDraft = signal(emptySubmissionDraft);
  readonly submissionMode = computed(() => this.submissionDraft().enabled);
  readonly submissionVersion = computed(() => this.submissionDraft().version);
  readonly coverLetter = computed(() => this.submissionDraft().cover);
  readonly toAddresses = computed(() => this.submissionDraft().to);
  readonly ccAddresses = computed(() => this.submissionDraft().cc);
  readonly replyMessageId = computed(() => this.submissionDraft().reply);
  readonly exportReview = signal<MailPatchReview | null>(null);
  readonly emptySmtp = emptySmtpDraft;
  readonly smtpDraft = signal(emptySmtpDraft);
  readonly deliveryConfirmed = signal(false);
  readonly deliveryReview = signal<{ review: MailPatchReview; envelope: MailDeliveryEnvelope; dryRun: boolean; token?: string; smtp?: MailSmtpTransport; repositoryId?: string } | null>(null);
  readonly messagePreview = signal<{ review: MailPatchReview; preview: MailPatchMessagePreview } | null>(null);
  readonly whitespaceResult = signal<{ review: MailPatchReview; report: MailPatchWhitespaceReport } | null>(null);
  readonly clipboardResult = signal<{ review: MailPatchReview; message: string } | null>(null);
  private clipboardGeneration = 0;
  readonly recipientDraftError = signal('');
  readonly recipientResult = signal<{ review: MailPatchReview; result: KernelMailRecipientSuggestions } | null>(null);
  readonly previousBase = signal('');
  readonly previousTip = signal('');
  readonly savedRevisionChoices = computed(() => {
    const repo = this.git.repository();
    if (!repo) return [];
    const loadedCommits = new Set(repo.commits.map(commit => commit.oid));
    const picks = [
      ...repo.branches.filter(branch => !branch.remote && branch.oid !== repo.headOid)
        .map(branch => ({ ref: branch.fullName, oid: branch.oid, label: 'Branch: ' + branch.name })),
      ...repo.tags.filter(tag => loadedCommits.has(tag.oid) && tag.oid !== repo.headOid)
        .map(tag => ({ ref: tag.fullName, oid: tag.oid, label: 'Tag: ' + tag.name })),
    ];
    return picks.slice(0, 200);
  });
  readonly rangeComparison = signal<{ review: MailPatchReview; text: string } | null>(null);
  readonly previousRangeReady = computed(() => {
    const oid = /^(?:[a-f0-9]{40}|[a-f0-9]{64})$/i;
    return oid.test(this.previousBase()) && oid.test(this.previousTip());
  });
  readonly kernelApproval = signal<MailPatchReview | null>(null);
  readonly kernelResult = signal<{ review: MailPatchReview; report: MailPatchWhitespaceReport } | null>(null);
  readonly importReview = signal<MailPatchImportReview | null>(null);
  readonly progress = signal<MailPatchProgress | null>(null);
  readonly completedReport = signal('');
  readonly handoff = computed(() => this.submissionDrafts.handoff(this.git.activeRepositoryReadScope()));
  readonly handoffFeedback = signal('');
  readonly error = signal('');
  readonly notice = signal('');
  readonly active = computed(() => repositoryOperationState(this.git.repository()?.status).mailPatchInProgress);
  readonly branchName = computed(() => this.git.repository()?.branches.find(branch => branch.current && !branch.remote)?.name ?? '');
  /** Ordinary first-parent commits ending at HEAD, newest first, among loaded history. */
  readonly chain = computed(() => {
    const repository = this.git.repository();
    const byOid = new Map<string, CommitSummary>((repository?.commits ?? []).map(commit => [commit.oid, commit]));
    const result: CommitSummary[] = [];
    let commit = repository?.headOid ? byOid.get(repository.headOid) : undefined;
    while (commit && commit.parents.length <= 1 && result.length < MAX_SERIES) {
      result.push(commit);
      commit = commit.parents[0] ? byOid.get(commit.parents[0]) : undefined;
    }
    return result;
  });
  readonly chosen = computed(() => this.chain().slice(0, Math.min(this.count(), this.chain().length)).reverse());
  readonly singlePatchNotesAvailable = computed(() =>
    this.submissionMode() && this.submissionVersion() >= 2 && this.chosen().length === 1 && !this.coverLetter().trim());
  readonly loreMessageId = computed(() => {
    const permalink = /^https:\/\/lore[.]kernel[.]org\/(?:[a-z0-9_-]+\/)?([^/?#]+)\/?$/i.exec(this.replyMessageId().trim());
    if (!permalink) return null;
    try {
      const id = decodeURIComponent(permalink[1]);
      return this.isLoreMessageId(id) ? id : null;
    } catch {
      return null;
    }
  });
  readonly loreRevisionLink = computed(() => {
    if (!this.submissionMode() || this.submissionVersion() < 2) return null;
    const cover = this.coverLetter();
    const separator = cover.indexOf('\n\n');
    const destination = this.singlePatchNotesAvailable() ? 'notes'
      : this.chosen().length >= 1 && separator > 0 && cover.slice(separator + 2).trim() ? 'cover' : null;
    if (!destination) return null;
    const raw = this.replyMessageId().trim();
    const id = this.loreMessageId() ?? (raw.startsWith('<') && raw.endsWith('>') ? raw.slice(1, -1) : raw);
    if (!this.isLoreMessageId(id)) return null;
    return { destination, url: 'https://lore.kernel.org/' + encodeURIComponent(id).replace('%40', '@') + '/' } as const;
  });
  readonly baseOptions = computed(() => {
    const commits = new Map((this.git.repository()?.commits ?? []).map(commit => [commit.oid, commit]));
    return this.chain().map((commit, index) => {
      const base = commit.parents[0];
      const subject = base ? commits.get(base)?.subject : undefined;
      const label = base ? base.slice(0, 12) + (subject ? ' — ' + subject : '') : 'Include the root commit (no base)';
      return { count: index + 1, label };
    });
  });
  readonly currentExportReview = computed(() => {
    const review = this.exportReview();
    const selected = this.chosen();
    return review && review.request.oids.length === selected.length
      && selected.every((commit, index) => commit.oid === review.request.oids[index]) ? review : null;
  });
  private readonly panel = viewChild<ElementRef<HTMLElement>>('panel');
  private readonly submitToggle = viewChild<ElementRef<HTMLInputElement>>('submitMode');
  private readonly exportRegion = viewChild<ElementRef<HTMLElement>>('exportRegion');
  private readonly deliveryRegion = viewChild<ElementRef<HTMLElement>>('deliveryRegion');
  private readonly noticeRegion = viewChild<ElementRef<HTMLElement>>('noticeRegion');
  private readonly prepareSendmailButton = viewChild<ElementRef<HTMLButtonElement>>('prepareSendmailButton');
  private readonly prepareSmtpButton = viewChild<ElementRef<HTMLButtonElement>>('prepareSmtpButton');
  private readonly smtpDisclosure = viewChild<ElementRef<HTMLElement>>('smtpDisclosure');
  private readonly importRegion = viewChild<ElementRef<HTMLElement>>('importRegion');
  private readonly stopRegion = viewChild<ElementRef<HTMLElement>>('stopRegion');
  private readonly chooseButton = viewChild<ElementRef<HTMLButtonElement>>('chooseButton');
  private generation = 0;

  constructor() {
    inject(DestroyRef).onDestroy(() => {
      this.generation++;
      this.clearDeliveryReview();
    });
    effect(() => {
      this.repositoryId();
      this.generation++;
      this.exportReview.set(null); this.clearDeliveryReview(); this.messagePreview.set(null); this.whitespaceResult.set(null); this.kernelApproval.set(null); this.kernelResult.set(null); this.recipientResult.set(null); this.previousBase.set(''); this.previousTip.set(''); this.rangeComparison.set(null); this.clipboardResult.set(null); this.importReview.set(null); this.progress.set(null);
      this.smtpDraft.set(this.submissionDrafts.readSmtp(this.repositoryId()));
      this.count.set(1); this.handoffFeedback.set(''); this.error.set(''); this.notice.set(''); this.completedReport.set('');
    });
    effect(() => {
      this.submissionDraft.set(this.submissionDrafts.read(this.draftKey()));
    });
    effect(() => {
      if (this.exportReview() && !this.currentExportReview()) this.cancelExportReview();
    });
    effect(() => {
      const panel = this.panel()?.nativeElement as HTMLDetailsElement | undefined;
      if (this.active() && panel) panel.open = true;
    });
  }
  shortBranch(reference: string): string { return reference.replace(/^refs\/heads\//, ''); }
  setCount(value: string): void {
    const parsed = Math.trunc(Number(value));
    this.count.set(Number.isFinite(parsed) ? Math.max(1, Math.min(parsed, this.chain().length || 1)) : 1);
    this.exportReview.set(null);
  }
  setSubmissionVersion(value: string): void {
    const parsed = Math.trunc(Number(value));
    this.updateDraft({ version: Number.isFinite(parsed) ? Math.max(1, Math.min(999, parsed)) : 1 });
  }
  private draftKey(): string {
    return JSON.stringify([this.repositoryId(), this.git.repository()?.headOid ?? '']);
  }
  updateDraft(patch: Partial<SubmissionDraft>): void {
    if (this.disabled() || this.pending() || this.git.activeRepositoryId() !== this.repositoryId()) return;
    const draft = { ...this.submissionDraft(), ...patch };
    this.submissionDraft.set(draft);
    this.submissionDrafts.write(this.draftKey(), draft);
    this.cancelExportReview();
  }
  private isLoreMessageId(id: string): boolean {
    return id.length <= 254 && /^[A-Za-z0-9_.+%=-]+@[A-Za-z0-9.-]+$/.test(id);
  }
  useLoreMessageId(id: string): void {
    if (this.loreMessageId() !== id) return;
    this.updateDraft({ reply: '<' + id + '>' });
    this.replyInput()?.nativeElement.focus();
  }
  moveReplyToRevision(archive: { readonly destination: 'cover' | 'notes'; readonly url: string }): void {
    if (this.disabled() || this.pending() || this.git.activeRepositoryId() !== this.repositoryId()
      || this.loreRevisionLink() !== archive) return;
    const { destination, url } = archive;
    const original = this.submissionDraft()[destination].trimEnd();
    const caption = destination === 'cover' ? 'cover letter' : 'revision notes';
    const next = original.includes(url) ? original : (original ? original + '\n\n' : '') + 'Previous revision: ' + url + '\n';
    if (new TextEncoder().encode(next).length > (destination === 'cover' ? 32768 : 8192)) {
      this.notice.set('The ' + caption + ' has no room for the archived revision link.');
      return;
    }
    this.updateDraft({ [destination]: next, reply: '' });
    this.notice.set('Previous revision linked in the ' + caption + '. Reply header cleared.');
    (destination === 'cover' ? this.coverInput() : this.notesInput())?.nativeElement.focus();
  }
  clearDraft(): void {
    if (this.disabled() || this.pending() || this.git.activeRepositoryId() !== this.repositoryId()) return;
    this.submissionDrafts.clear(this.draftKey());
    this.submissionDraft.set(emptySubmissionDraft);
    this.cancelExportReview();
    this.submitToggle()?.nativeElement.focus();
  }
  private current(repositoryId: string, generation: number): boolean {
    return generation === this.generation && repositoryId === this.repositoryId() && repositoryId === this.git.activeRepositoryId();
  }
  private focusLater(repositoryId: string, generation: number, target: () => HTMLElement | null | undefined): void {
    setTimeout(() => { if (this.current(repositoryId, generation)) target()?.focus(); });
  }
  private async run(label: string, action: (repositoryId: string, generation: number, report: ActivityReporter) => Promise<void>, refresh = false, operationId: string | null = null): Promise<void> {
    if (this.pending() || this.disabled() || !this.git.requireRecoveryRepository(this.repositoryId())) return;
    const repositoryId = this.repositoryId(), generation = this.generation;
    this.pending.set(true); this.error.set(''); this.notice.set(''); this.completedReport.set('');
    try {
      const result = await this.git.run(label, report => action(repositoryId, generation, report), repositoryId, operationId, false);
      if (refresh && !await this.git.refreshRepositoryInBackground(repositoryId) && this.current(repositoryId, generation) && result === 'success') {
        this.error.set('Git finished, but repository refresh failed. Refresh manually before continuing; do not reapply blindly.');
      } else if (result !== 'success' && this.current(repositoryId, generation)) {
        this.error.set(this.git.error() ?? 'Mail-patch operation failed. Inspect the repository before retrying.');
      }
      if (this.error() && this.current(repositoryId, generation)) {
        this.focusLater(repositoryId, generation, () => this.panel()?.nativeElement.querySelector<HTMLElement>('[role=alert]'));
      }
    } finally { this.pending.set(false); }
  }
  async reviewExport(): Promise<void> {
    const oids = this.chosen().map(commit => commit.oid);
    if (!oids.length) return;
    const submissionVersion = this.submissionMode() ? this.submissionVersion() : null;
    const coverLetter = submissionVersion && this.coverLetter().trim() ? this.coverLetter() : null;
    const to = this.parseAddresses(this.toAddresses()), cc = this.parseAddresses(this.ccAddresses());
    const recipients = submissionVersion && (to.length || cc.length) ? { to, cc } : null;
    const inReplyTo = submissionVersion ? this.replyMessageId().trim() || null : null;
    const requestForComments = submissionVersion && this.submissionDraft().rfc ? true : null;
    const revisionNotes = this.singlePatchNotesAvailable() ? this.submissionDraft().notes.trimEnd() || null : null;
    this.exportReview.set(null);
    this.clearDeliveryReview();
    this.messagePreview.set(null);
    await this.run('Preparing mail-patch series…', async (repositoryId, generation, report) => {
      const review = await ipc.review_mail_patch_export({ repoId: repositoryId, oids, submissionVersion, coverLetter, recipients, inReplyTo, requestForComments, revisionNotes });
      report('Mail-patch series reviewed; nothing written');
      if (this.current(repositoryId, generation)) {
        this.exportReview.set(review);
        this.focusLater(repositoryId, generation, () => this.exportRegion()?.nativeElement);
      }
    });
  }
  choosePreviousRevision(review: MailPatchReview, endpoint: 'base' | 'tip', oid: string): void {
    if (this.disabled() || this.pending() || this.currentExportReview() !== review
      || !this.savedRevisionChoices().some(choice => choice.oid === oid)) return;
    (endpoint === 'base' ? this.previousBase : this.previousTip).set(oid);
    this.rangeComparison.set(null);
  }
  async compareRevisions(): Promise<void> {
    const review = this.currentExportReview();
    if (!review || !this.previousRangeReady()) return;
    const previousBase = this.previousBase(), previousTip = this.previousTip();
    this.rangeComparison.set(null);
    await this.run('Comparing patch revisions…', async (repositoryId, generation, report) => {
      const text = await ipc.compare_mail_patch_revisions({ repoId: repositoryId, request: review.request, previousBase, previousTip });
      report('Patch revisions compared; nothing changed');
      if (this.current(repositoryId, generation) && this.currentExportReview() === review
        && this.previousBase() === previousBase && this.previousTip() === previousTip) {
        this.rangeComparison.set({ review, text });
      }
    });
  }
  cancelExportReview(): void {
    this.exportReview.set(null);
    this.clearDeliveryReview();
    this.messagePreview.set(null);
  }
  updateSmtpDraft(patch: Partial<SmtpDraft>): void {
    if (this.disabled() || this.pending() || this.git.activeRepositoryId() !== this.repositoryId()) return;
    const next = { ...this.smtpDraft(), ...patch };
    this.smtpDraft.set(next);
    this.submissionDrafts.writeSmtp(this.repositoryId(), next);
    this.clearDeliveryReview();
  }
  setSmtpTls(value: string): void {
    if (value !== 'startTls' && value !== 'implicitTls') return;
    const current = this.smtpDraft();
    if (value === current.tls) return;
    const previousDefault = current.tls === 'startTls' ? '587' : '465';
    const port = current.port === previousDefault ? (value === 'startTls' ? '587' : '465') : current.port;
    this.updateSmtpDraft({ tls: value, port });
  }
  clearDeliveryReview(discard = true): void {
    const prepared = untracked(this.deliveryReview);
    this.deliveryConfirmed.set(false);
    this.deliveryReview.set(null);
    if (discard && prepared?.token && prepared.repositoryId) {
      // The native review expires even if the app is shutting down and this
      // best-effort cleanup cannot reach the bridge.
      void ipc.discard_mail_delivery_review({ repoId: prepared.repositoryId, token: prepared.token }).catch(() => {});
    }
  }
  cancelPreparedDelivery(): void {
    const prepared = this.deliveryReview();
    if (!prepared?.token || this.pending()) return;
    this.clearDeliveryReview();
    this.focusLater(this.repositoryId(), this.generation, () => {
      if (!prepared.smtp) return this.prepareSendmailButton()?.nativeElement;
      const button = this.prepareSmtpButton()?.nativeElement;
      return button?.closest('details')?.open ? button : this.smtpDisclosure()?.nativeElement;
    });
  }
  prepareSmtpDelivery(review: MailPatchReview, sender: string, host: string, port: string, tls: string, username: string): void {
    const number = Number(port);
    if (!host.trim() || !Number.isInteger(number) || number < 1 || number > 65535
      || (tls !== 'implicitTls' && tls !== 'startTls')) return;
    void this.prepareSystemDelivery(review, sender, {
      host: host.trim(), port: number, tls, username: username.trim() || null,
    });
  }
  async prepareSystemDelivery(review: MailPatchReview, value: string, smtp?: MailSmtpTransport): Promise<void> {
    const sender = value.trim();
    if (!sender || !review.request.recipients?.to.length || this.currentExportReview() !== review) return;
    this.clearDeliveryReview();
    await this.run(smtp ? 'Preparing a one-time SMTP review…' : 'Preparing a one-time system sendmail review…', async (repositoryId, generation, report) => {
      const { token, envelope } = await ipc.prepare_system_mail_delivery({ repoId: repositoryId, request: review.request, sender, ...(smtp ? { smtp } : {}) });
      report('Mail delivery ready for confirmation; nothing sent');
      if (this.current(repositoryId, generation) && this.currentExportReview() === review) {
        this.deliveryReview.set({ review, envelope, dryRun: true, token, smtp, repositoryId });
        this.focusLater(repositoryId, generation, () => this.deliveryRegion()?.nativeElement);
      } else {
        void ipc.discard_mail_delivery_review({ repoId: repositoryId, token }).catch(() => {});
      }
    });
  }
  async confirmSystemDelivery(review: MailPatchReview, token: string): Promise<void> {
    const prepared = this.deliveryReview();
    if (this.pending() || this.disabled() || this.currentExportReview() !== review || prepared?.review !== review
      || prepared.token !== token || !this.deliveryConfirmed()) return;
    const transport = prepared.smtp ? 'SMTP server' : 'system sendmail';
    const operationId = prepared.smtp ? crypto.randomUUID() : null;
    this.clearDeliveryReview(false);
    await this.run('Submitting the reviewed messages to the ' + transport + '…', async (repositoryId, generation, report) => {
      const count = await ipc.confirm_system_mail_delivery({ repoId: repositoryId, token,
        ...(operationId ? { operationId } : {}) });
      const message = `${count} message(s) accepted by ${transport}. Final delivery is not confirmed.`;
      report(message);
      if (this.current(repositoryId, generation)) {
        this.notice.set(message);
        this.focusLater(repositoryId, generation, () => this.noticeRegion()?.nativeElement);
      }
    }, false, operationId);
  }
  async reviewDelivery(review: MailPatchReview, value: string, dryRun = false): Promise<void> {
    const sender = value.trim();
    if (!sender || !review.request.recipients?.to.length || this.currentExportReview() !== review) return;
    this.clearDeliveryReview();
    await this.run(dryRun ? 'Running offline git send-email…' : 'Checking sender and recipients against the reviewed messages…',
      async (repositoryId, generation, report) => {
        const args = { repoId: repositoryId, request: review.request, sender };
        const envelope = await (dryRun ? ipc.dry_run_mail_delivery(args) : ipc.review_mail_delivery_envelope(args));
        report(dryRun ? 'Offline Git dry run verified; nothing sent' : 'Sender and recipients reviewed; nothing sent');
        if (this.current(repositoryId, generation) && this.currentExportReview() === review) {
          this.deliveryReview.set({ review, envelope, dryRun });
        }
      });
  }
  async previewMessage(review: MailPatchReview, choice: string): Promise<void> {
    const messageIndex = Number(choice);
    if (!choice || !Number.isInteger(messageIndex) || messageIndex < 0
      || messageIndex >= review.commits.length + (review.request.coverLetter ? 1 : 0)
      || this.currentExportReview() !== review) return;
    this.messagePreview.set(null);
    await this.run('Generating a preview of the reviewed patch message…', async (repositoryId, generation, report) => {
      const preview = await ipc.preview_mail_patch_message({ repoId: repositoryId, request: review.request, messageIndex });
      report('Patch message preview ready; nothing written or sent');
      if (this.current(repositoryId, generation) && this.currentExportReview() === review) {
        this.messagePreview.set({ review, preview });
      }
    });
  }
  async checkWhitespace(): Promise<void> {
    const review = this.currentExportReview();
    if (!review) return;
    this.whitespaceResult.set(null);
    await this.run('Checking reviewed patch whitespace…', async (repositoryId, generation, report) => {
      const result = await ipc.check_mail_patch_whitespace({ repoId: repositoryId, request: review.request });
      report(result.clean ? 'No patch whitespace issues' : 'Patch whitespace issues found');
      if (this.current(repositoryId, generation) && this.currentExportReview() === review) {
        this.whitespaceResult.set({ review, report: result });
      }
    });
  }
  async checkKernelPatches(): Promise<void> {
    const review = this.currentExportReview();
    if (!review || this.kernelApproval() !== review || !review.request.submissionVersion) return;
    this.kernelApproval.set(null);
    this.kernelResult.set(null);
    await this.run('Running kernel checkpatch…', async (repositoryId, generation, report) => {
      const result = await ipc.check_kernel_mail_patches({ repoId: repositoryId, request: review.request, trustCheckout: true });
      report(result.clean ? 'Checkpatch reported no patch violations' : 'Checkpatch reported patch violations');
      if (this.current(repositoryId, generation) && this.currentExportReview() === review) {
        this.kernelResult.set({ review, report: result });
      }
    });
  }
  async suggestKernelRecipients(): Promise<void> {
    const review = this.currentExportReview();
    if (!review || this.kernelApproval() !== review || !review.request.submissionVersion) return;
    this.kernelApproval.set(null);
    this.recipientResult.set(null);
    this.recipientDraftError.set('');
    await this.run('Finding suggested kernel recipients…', async (repositoryId, generation, report) => {
      const result = await ipc.suggest_kernel_mail_recipients({ repoId: repositoryId, request: review.request, trustCheckout: true });
      report('Kernel recipient suggestions ready; no addresses added');
      if (this.current(repositoryId, generation) && this.currentExportReview() === review) this.recipientResult.set({ review, result });
    });
  }
  private parseAddresses(text: string): string[] {
    return text.split(',').map(value => value.trim()).filter(Boolean);
  }
  addSuggestedRecipients(review: MailPatchReview, form: HTMLFormElement): void {
    const suggestions = this.recipientResult();
    if (!suggestions || suggestions.review !== review || this.currentExportReview() !== review
      || this.disabled() || this.pending() || !this.current(this.repositoryId(), this.generation)) return;
    const fields = new FormData(form);
    const to = this.parseAddresses(this.toAddresses()), cc = this.parseAddresses(this.ccAddresses());
    const seen = new Set([...to, ...cc].map(address => address.toLowerCase()));
    const originalCount = to.length + cc.length;
    for (const [index, address] of suggestions.result.addresses.entries()) {
      const target = fields.get('recipient-' + index);
      const key = address.toLowerCase();
      if ((target !== 'to' && target !== 'cc') || seen.has(key)) continue;
      (target === 'to' ? to : cc).push(address);
      seen.add(key);
    }
    if (originalCount === to.length + cc.length) {
      this.recipientDraftError.set('Choose a suggested address that is not already in To or Cc.');
      return;
    }
    const next = { to: to.join(', '), cc: cc.join(', ') };
    if (to.length + cc.length > 32 || next.to.length > 4096 || next.cc.length > 4096) {
      this.recipientDraftError.set('These selections exceed the draft limit. Choose fewer addresses.');
      return;
    }
    this.recipientDraftError.set('');
    this.updateDraft(next);
    this.notice.set('Recipients added to the draft. Review the series again before exporting.');
    this.focusLater(this.repositoryId(), this.generation, () => this.reviewExportButton()?.nativeElement);
  }
  async copyReviewText(review: MailPatchReview, text: string,
    label: 'base commit' | 'recipient suggestions' | 'suggested addresses' | 'patch revision comparison' | 'whitespace findings' | 'checkpatch findings'): Promise<void> {
    const repositoryId = this.repositoryId(), generation = this.generation;
    if (!text || this.disabled() || this.pending() || this.currentExportReview() !== review
      || !this.current(repositoryId, generation)) return;
    const attempt = ++this.clipboardGeneration;
    this.clipboardResult.set(null);
    let message: string;
    try {
      await navigator.clipboard.writeText(text);
      message = `Copied ${label}.`;
    } catch {
      message = `Could not copy ${label}. Select and copy the text instead.`;
    }
    if (attempt === this.clipboardGeneration && this.current(repositoryId, generation) && this.currentExportReview() === review) {
      this.clipboardResult.set({ review, message });
    }
  }
  async copyHandoff(kind: 'destination' | 'command'): Promise<void> {
    const saved = this.handoff();
    const text = saved?.[kind];
    const label = kind === 'command' ? 'dry-run command' : 'patch folder path';
    const repositoryId = this.repositoryId(), generation = this.generation;
    if (!text || this.disabled() || this.pending() || !this.current(repositoryId, generation)) return;
    const attempt = ++this.clipboardGeneration;
    this.handoffFeedback.set('');
    let feedback: string;
    try {
      await navigator.clipboard.writeText(text);
      feedback = `Copied ${label}.`;
    } catch {
      feedback = `Could not copy the ${label}. Select and copy it instead.`;
    }
    if (attempt === this.clipboardGeneration && this.current(repositoryId, generation) && this.handoff() === saved) {
      this.handoffFeedback.set(feedback);
    }
  }
  async exportSeries(separate = false): Promise<void> {
    const review = this.currentExportReview();
    if (!review) return;
    const scope = this.git.activeRepositoryReadScope();
    const checkoutPath = this.git.repository()?.path ?? '';
    await this.run('Saving mail-patch series…', async (repositoryId, generation, report) => {
      this.handoffFeedback.set('');
      const destination = await save(separate
        ? { title: 'Name a new patch folder outside the repository', defaultPath: 'patch-series' }
        : { title: 'Save a new mail-patch series outside the repository',
            filters: [{ name: 'Mailbox patch series', extensions: ['mbox', 'patch'] }] });
      if (!destination) {
        if (this.current(repositoryId, generation)) this.notice.set('Export cancelled. No file written.');
        report('Mail-patch export cancelled');
        return;
      }
      // GTK can dismiss the Preferences host while returning an approved
      // destination. The export belongs to the checkout visit and exact
      // review, not to the lifetime of its transient panel.
      if (this.git.activeRepositoryReadScope() !== scope || this.currentExportReview() !== review) {
        throw new Error('The selected patch series changed while choosing a destination. Nothing was written.');
      }
      const command = separate ? ipc.export_mail_patch_files : ipc.export_mail_patch;
      const result = await command({ repoId: repositoryId, request: review.request, destination });
      report('Mail-patch series exported');
      if (separate && this.git.activeRepositoryReadScope() === scope) {
        this.submissionDrafts.setHandoff(scope, destination, sendEmailDryRun(checkoutPath, destination, review, result));
      }
      if (this.current(repositoryId, generation)) {
        this.exportReview.set(null);
        this.notice.set(separate
          ? `Saved ${result} message files to ${destination}.`
          : `Saved ${review.commits.length} patches (${result} bytes) to ${destination}.`);
      }
    });
  }
  cancelImport(): void {
    this.importReview.set(null);
    this.chooseButton()?.nativeElement.focus();
  }
  async reviewImport(): Promise<void> {
    this.importReview.set(null);
    await this.run('Reviewing mail-patch series…', async (repositoryId, generation, report) => {
      const file = await open({ title: 'Choose a mail-patch series to apply', directory: false, multiple: false,
        filters: [{ name: 'Mailbox patch series', extensions: ['mbox', 'patch', 'eml', 'txt'] }] });
      if (!file) {
        if (this.current(repositoryId, generation)) this.notice.set('Selection cancelled. Nothing was applied.');
        report('Mail-patch selection cancelled');
        return;
      }
      if (!this.current(repositoryId, generation)) throw new Error('Repository changed while choosing a series. Nothing was applied.');
      if (typeof file !== 'string') throw new Error('Select one series file. Nothing was applied.');
      const review = await ipc.review_mail_patch_import({ repoId: repositoryId, file });
      report('Mail-patch series reviewed; nothing applied');
      if (this.current(repositoryId, generation)) {
        this.importReview.set(review);
        this.focusLater(repositoryId, generation, () => this.importRegion()?.nativeElement);
      }
    });
  }
  async applySeries(): Promise<void> {
    const review = this.importReview();
    if (!review) return;
    this.importReview.set(null);
    await this.run('Applying mail patches…', async (repositoryId, generation, report) => {
      const progress = await ipc.import_mail_patch({ repoId: repositoryId, request: review.request });
      this.report(progress, repositoryId, generation, `Applied ${review.patches.length} patches.`, report);
    }, true);
  }
  async control(action: MailPatchAction): Promise<void> {
    await this.run(action === 'abort' ? 'Aborting mail-patch application…' : action === 'skip' ? 'Skipping current patch…' : 'Continuing mail-patch application…',
      async (repositoryId, generation, report) => {
        const progress = await ipc.control_mail_patch({ repoId: repositoryId, action });
        const done = action === 'abort' ? 'Mail-patch application ended. Review the branch and working files.'
          : action === 'skip' ? 'Skipped the current patch. Mail-patch application finished.'
            : 'All remaining patches applied.';
        this.report(progress, repositoryId, generation, done, report);
      }, true);
  }
  private report(progress: MailPatchProgress, repositoryId: string, generation: number, done: string, reportActivity: ActivityReporter): void {
    reportActivity(progress.stopped ? 'Mail-patch application paused' : 'Mail-patch application finished');
    if (!this.current(repositoryId, generation)) return;
    this.progress.set(progress.stopped ? progress : null);
    this.completedReport.set(progress.stopped ? '' : progress.message.trim());
    const recovery = progress.recoveryRef ? ` Original tip saved at ${progress.recoveryRef}.` : '';
    this.notice.set(progress.stopped ? `Paused at patch ${progress.current ?? '?'} of ${progress.total ?? '?'}.${recovery}` : done + recovery);
    if (progress.stopped) this.focusLater(repositoryId, generation, () => this.stopRegion()?.nativeElement);
  }
}
