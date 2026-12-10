import { DatePipe, NgTemplateOutlet } from '@angular/common';
import { ChangeDetectionStrategy, Component, ElementRef, Injector, afterNextRender, computed, effect, inject, input, output, signal, viewChild } from '@angular/core';
import { FormsModule } from '@angular/forms';
import type { HistoryDiffLocation, HistoryQuery } from '@git-khronos/contracts';
import { BackgroundOperationWarningsComponent } from './background-operation-warnings.component';
import { GitKhronosService } from './git-khronos.service';
import { HistorySearchService, emptyHistoryQuery, validateHistoryQuery, type HistoryQueryProblem } from './history-search.service';
import { restoreHistorySearchFocus } from './history-search-focus';
import { IconComponent } from './icon.component';

export interface HistorySearchOpenOptions {
  mode: 'search' | 'compare';
  scope: string;
  returnFocus: HTMLElement | null;
  base?: string;
}

@Component({
  selector: 'gk-history-search',
  imports: [BackgroundOperationWarningsComponent, FormsModule, DatePipe, NgTemplateOutlet, IconComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <dialog #dialog id="repository-history-dialog" aria-labelledby="history-search-heading" (close)="closed()">
      <div class="dialog-shell" [class.has-warnings]="git.backgroundOperationWarnings().length > 0">
        <header class="dialog-header">
          <span class="heading-icon" aria-hidden="true"><gk-icon name="search" [size]="18" /></span>
          <div class="heading-copy">
            <h2 id="history-search-heading">{{ comparisonOnly() ? 'Compare repository revisions' : 'Search repository history' }}</h2>
            <p>{{ comparisonOnly() ? 'Compare branches, tags, or commits without checking them out.' : 'Find commits beyond the history currently loaded in the graph.' }}</p>
          </div>
          <button class="icon-button close-button" type="button" [attr.aria-label]="comparisonOnly() ? 'Close revision comparison' : 'Close history search'" title="Close" (click)="close()">
            <gk-icon name="x" [size]="17" />
          </button>
        </header>

        @if (git.backgroundOperationWarnings().length) { <gk-background-operation-warnings /> }
        <div class="dialog-body">
          @if (comparisonOnly()) {
            <ng-container [ngTemplateOutlet]="comparisonForm" />
          } @else {
          <section class="search-section" aria-label="Repository history search">
            <form class="search-form" (ngSubmit)="submitSearch()">
              <div class="primary-query">
                <label class="message-field" for="history-message">Message contains</label>
                <div class="search-control">
                  <gk-icon name="search" [size]="16" />
                  <input #messageInput id="history-message" name="message" [(ngModel)]="query.message"
                    autocomplete="off" placeholder="Commit subject or description" />
                </div>
                <button #searchButton class="primary-action" type="submit" aria-label="Search repository" [attr.aria-disabled]="searchBlocked() ? 'true' : null">
                  @if (searchBlocked()) { Searching… } @else { Search repository }
                </button>
              </div>

              <details #advancedFilters class="advanced-filters">
                <summary>
                  <span class="summary-label"><gk-icon name="settings" [size]="15" />Advanced filters</span>
                  @if (activeFilterCount()) { <span class="filter-count">{{ activeFilterCount() }} active</span> }
                  <gk-icon class="disclosure-icon" name="chevron-down" [size]="15" />
                </summary>
                <div class="filters">
                  <label>Author name/email contains<input name="author" [(ngModel)]="query.author" autocomplete="off" /></label>
                  <label>Commit ID prefix<input name="oid" [(ngModel)]="query.oid" autocomplete="off" spellcheck="false" /></label>
                  <label>Author date from<input name="since" type="date" [(ngModel)]="query.since" /></label>
                  <label>Author date through<input name="until" type="date" [(ngModel)]="query.until" /></label>
                  <label>Repository-relative path<input name="path" [(ngModel)]="query.path" autocomplete="off" spellcheck="false" /></label>
                  <label>Ref or A..B range<input #scopeInput name="scope" [(ngModel)]="query.scope" (ngModelChange)="problem.set(null)" autocomplete="off" spellcheck="false"
                    [placeholder]="query.diffText ? 'Required for changed-line search' : 'All refs and HEAD'"
                    [attr.aria-invalid]="problem()?.field === 'scope' ? 'true' : null" [attr.aria-describedby]="problem()?.field === 'scope' ? 'history-search-problem' : null" /></label>
                  <label class="changed-lines">Changed lines contain
                    <input #diffTextInput id="history-diff-text" name="diffText" [(ngModel)]="query.diffText" (ngModelChange)="problem.set(null)" autocomplete="off" spellcheck="false"
                      aria-describedby="history-diff-text-hint" placeholder="Literal text in an added or removed line"
                      [attr.aria-invalid]="problem()?.field === 'diffText' ? 'true' : null" />
                  </label>
                  <p id="history-diff-text-hint" class="changed-lines-hint">Finds commits whose diffs add or remove a line containing this exact, case-sensitive text — not text that merely exists in current files. Requires a ref or A..B range, and runs only when you search. Select a commit to open its diff.</p>
                </div>
                <div class="filter-footer">
                  <p>Other text matching is case-insensitive. Dates include their full calendar day.</p>
                  @if (activeFilterCount()) {
                    <button class="quiet-action" type="button" [disabled]="history.busy() && !history.cancellationRequested()" (click)="clearAdvancedFilters()">Clear filters</button>
                  }
                </div>
              </details>

              <div class="search-guidance">
                <gk-icon name="history" [size]="15" />
                <span>Search includes hidden branches and pins current refs until you start a new search.</span>
              </div>

              @if (history.busy()) {
                <div class="search-progress" role="status" aria-live="polite">
                  <span class="progress-indicator" aria-hidden="true"></span>
                  <span>{{ history.status() }}</span>
                  <button #cancelButton class="quiet-action" type="button" [attr.aria-disabled]="history.cancelling() ? 'true' : null"
                    (click)="!history.cancelling() && history.cancel()">{{ history.cancelling() ? 'Stopping…' : history.cancellationRequested() ? 'Retry cancellation' : 'Cancel history search' }}</button>
                </div>
              } @else if (history.status()) {
                <p class="search-status" role="status" aria-live="polite">{{ history.status() }}</p>
              }
            </form>

            @if (problem(); as issue) {
              <div id="history-search-problem" class="feedback error-feedback" role="alert">
                <gk-icon name="warning" [size]="17" />
                <span>{{ issue.message }}</span>
              </div>
            }

            @if (locateNotice(); as notice) {
              <div class="feedback" role="status"><gk-icon name="search" [size]="17" /><span>{{ notice }}</span></div>
            }

            @if (history.error()) {
              <div class="feedback error-feedback" role="alert">
                <gk-icon name="warning" [size]="17" />
                <span>{{ history.error() }}</span>
              </div>
            }

            @if (history.entries().length) {
              <div class="results-heading">
                <div><h3>{{ history.activeDiffText() ? 'Commits changing matching lines' : 'Commits' }}</h3><span>{{ history.entries().length }} {{ history.entries().length === 1 ? 'result' : 'results' }}</span></div>
                @if (!history.complete()) { <span class="incomplete-badge">Search incomplete</span> }
              </div>
            }

            <div class="results" [attr.aria-busy]="history.busy()" aria-label="History search results">
              @for (entry of history.entries(); track entry.oid) {
                <div class="result-item">
                <button class="result-row" type="button" (click)="selectCommit(entry.oid)" [title]="entry.oid">
                  <span class="commit-mark" aria-hidden="true"><gk-icon name="git-commit" [size]="16" /></span>
                  <span class="result-copy">
                    <span class="result-subject">{{ entry.subject }}</span>
                    <span class="result-meta">
                      <code>{{ entry.oid.slice(0, 8) }}</code><span>{{ entry.authorName }}</span>
                      <time [attr.datetime]="entry.authoredAt">{{ entry.authoredAt | date:'mediumDate' }}</time>
                    </span>
                  </span>
                  <gk-icon class="result-arrow" name="chevron-right" [size]="16" />
                </button>
                @if (history.activeDiffText()) {
                  <button class="locate-line" type="button" [disabled]="!!history.locatingOid()" (click)="openChangedLine(entry.oid)"
                    [attr.aria-label]="'Open first matching changed line of commit ' + entry.oid.slice(0, 8)">
                    {{ history.locatingOid() === entry.oid ? 'Locating…' : 'Go to changed line' }}
                  </button>
                }
                </div>
              }
            </div>

            @if (pagingStarted() || history.cursor() || history.error()) {
              <button #pageButton class="load-more" type="button" [attr.aria-disabled]="canContinue() ? null : 'true'" (click)="continueSearch()">
                <gk-icon name="history" [size]="15" />
                {{ history.complete() ? 'All matching history loaded' : history.error() ? 'Retry history page' : 'Continue searching older history' }}
              </button>
            }
            @if (history.complete() && !history.entries().length) {
              <div class="empty-state">
                <span class="empty-icon" aria-hidden="true"><gk-icon name="search" [size]="22" /></span>
                @if (history.activeDiffText()) {
                  <div><strong>No commit in the selected range added or removed a line containing that text.</strong><p>This searched changes only, case-sensitively; current file contents were not searched. Try a shorter fragment, a broader range, or fewer filters.</p></div>
                } @else {
                  <div><strong>No matching commits in the selected history.</strong><p>Try fewer filters, a broader revision range, or a shorter message.</p></div>
                }
              </div>
            }
          </section>

          <details class="comparison-section">
            <summary>
              <span class="summary-label"><gk-icon name="merge" [size]="15" />Compare two revisions</span>
              <span class="summary-hint">Open a focused file comparison</span>
              <gk-icon class="disclosure-icon" name="chevron-down" [size]="15" />
            </summary>
            <ng-container [ngTemplateOutlet]="comparisonForm" />
          </details>
          }
        </div>
      </div>
    </dialog>
    <ng-template #comparisonForm>
            <form (ngSubmit)="compare()">
              <fieldset [disabled]="comparing()">
                <legend>Revision comparison</legend>
                <div class="comparison-grid">
                  <div>
                    <label>Base ref or commit<input #baseInput name="base" [(ngModel)]="base" autocomplete="off" spellcheck="false" /></label>
                    <label>Choose base branch or tag
                      <select id="revision-compare-base-ref" (change)="chooseRef($event, 'base')">
                        <option value="">Choose a known ref</option>
                        <ng-container [ngTemplateOutlet]="refOptions" />
                      </select>
                    </label>
                  </div>
                  <button type="button" class="quiet-action comparison-swap" aria-label="Swap base and target"
                    title="Swap base and target" (click)="swapRevisions()">Swap</button>
                  <div>
                    <label>Target ref or commit<input name="target" [(ngModel)]="target" autocomplete="off" spellcheck="false" /></label>
                    <label>Choose target branch or tag
                      <select id="revision-compare-target-ref" (change)="chooseRef($event, 'target')">
                        <option value="">Choose a known ref</option>
                        <ng-container [ngTemplateOutlet]="refOptions" />
                      </select>
                    </label>
                  </div>
                </div>
                <p class="comparison-hint">Refs are resolved when you compare. The lists show up to {{ refOptionLimit }} per group; you can also type a ref or commit ID.</p>
                <div class="comparison-options">
                  <label>Comparison mode<select name="mode" [(ngModel)]="mode">
                    <option value="direct">Direct tips: base → target</option>
                    <option value="mergeBase">Merge base → target</option>
                  </select></label>
                  <p>Direct compares both trees. Merge base shows target changes since their common ancestor and requires one distinct merge base.</p>
                </div>
                @if (comparisonError()) {
                  <div class="feedback error-feedback" role="alert"><gk-icon name="warning" [size]="17" /><span>{{ comparisonError() }}</span></div>
                }
                <div class="comparison-actions">
                  <button class="primary-action" type="submit" [disabled]="comparing() || !base.trim() || !target.trim()">
                    @if (comparing()) { Comparing… } @else { Compare revisions }
                  </button>
                </div>
              </fieldset>
            </form>
    </ng-template>
    <ng-template #refOptions>
      @for (group of comparisonRefGroups(); track group.label) {
        @if (group.refs.length) {
          <optgroup [label]="group.label">
            @for (reference of group.refs; track reference.fullName) {
              <option [value]="reference.fullName">{{ reference.name }}</option>
            }
          </optgroup>
        }
      }
    </ng-template>
  `,
  styles: [`
    :host { display: contents; }
    dialog {
      width: min(780px, calc(100vw - 40px)); max-width: none; max-height: min(820px, calc(100vh - 48px));
      overflow: hidden; color: var(--text); background: var(--overlay-surface); border: 1px solid var(--border);
      border-radius: 12px; padding: 0; box-shadow: 0 24px 70px rgb(0 0 0 / .42), 0 2px 10px rgb(0 0 0 / .24);
    }
    dialog::backdrop { background: rgb(4 8 16 / .68); backdrop-filter: blur(2px); }
    .dialog-shell { display: grid; grid-template-rows: auto minmax(0, 1fr); max-height: inherit; min-height: 0; }
    .dialog-shell.has-warnings { grid-template-rows: auto auto minmax(0, 1fr); }
    .dialog-header { display: grid; grid-template-columns: auto minmax(0, 1fr) auto; align-items: center; gap: 12px; min-height: 68px; padding: 12px 16px; border-bottom: 1px solid var(--border); background: color-mix(in srgb, var(--overlay-surface) 90%, var(--surface)); }
    .heading-icon, .empty-icon { display: inline-flex; align-items: center; justify-content: center; width: 34px; height: 34px; border: 1px solid color-mix(in srgb, var(--accent) 45%, var(--border)); border-radius: 8px; color: var(--accent); background: color-mix(in srgb, var(--accent) 12%, transparent); }
    .heading-copy { min-width: 0; }
    h2 { margin: 0; font-size: 16px; line-height: 1.35; font-weight: 650; }
    .heading-copy p { margin: 2px 0 0; color: var(--muted); font-size: 12px; line-height: 1.4; }
    .dialog-body { overflow: auto; overscroll-behavior: contain; padding: 16px; scrollbar-gutter: stable; }
    .search-section, .search-form { display: grid; gap: 12px; }
    .search-form { gap: 10px; }
    .primary-query { display: grid; grid-template-columns: minmax(0, 1fr) auto; gap: 8px; }
    .message-field { grid-column: 1 / -1; color: var(--muted); font-size: 12px; font-weight: 650; letter-spacing: .02em; }
    .search-control { position: relative; min-width: 0; }
    .search-control > gk-icon { position: absolute; left: 10px; top: 50%; color: var(--muted); transform: translateY(-50%); pointer-events: none; }
    .search-control input { width: 100%; padding-left: 34px; }
    input, select, button { font: inherit; color: inherit; }
    input, select { box-sizing: border-box; min-width: 0; min-height: 34px; border: 1px solid var(--border); border-radius: 6px; padding: 6px 9px; background: var(--surface); }
    input::placeholder { color: color-mix(in srgb, var(--muted) 78%, transparent); }
    input:hover, select:hover { border-color: color-mix(in srgb, var(--text) 28%, var(--border)); }
    button { border: 0; background: transparent; cursor: pointer; }
    button:disabled, button[aria-disabled=true] { opacity: .48; cursor: default; }
    :is(input, select, button, summary):focus-visible { outline: 2px solid var(--accent); outline-offset: 2px; }
    .primary-action { min-height: 34px; border: 1px solid color-mix(in srgb, var(--accent) 70%, var(--border)); border-radius: 6px; padding: 6px 14px; color: var(--on-accent, #fff); background: var(--accent); font-weight: 650; white-space: nowrap; }
    .primary-action:not(:disabled, [aria-disabled=true]):hover { filter: brightness(1.08); }
    .icon-button { display: inline-flex; align-items: center; justify-content: center; width: 32px; height: 32px; border-radius: 6px; color: var(--muted); }
    .icon-button:hover { color: var(--text); background: var(--surface-hover); }
    details { min-width: 0; }
    summary { display: grid; grid-template-columns: minmax(0, 1fr) auto auto; align-items: center; gap: 8px; min-height: 34px; cursor: pointer; list-style: none; border-radius: 5px; padding: 0 6px; }
    summary::-webkit-details-marker { display: none; }
    summary:hover { background: var(--surface-hover); }
    .summary-label { display: inline-flex; align-items: center; gap: 8px; min-width: 0; font-size: 12px; font-weight: 650; }
    .summary-label gk-icon { color: var(--muted); }
    .disclosure-icon { color: var(--muted); transition: transform 120ms ease; }
    details[open] > summary .disclosure-icon { transform: rotate(180deg); }
    .filter-count, .incomplete-badge { border: 1px solid color-mix(in srgb, var(--accent) 38%, var(--border)); border-radius: 999px; padding: 2px 7px; color: var(--accent); background: color-mix(in srgb, var(--accent) 10%, transparent); font-size: 10px; font-weight: 650; white-space: nowrap; }
    .advanced-filters { border: 1px solid var(--border); border-radius: 7px; background: color-mix(in srgb, var(--surface) 45%, transparent); }
    .advanced-filters > summary { padding: 3px 10px; }
    .filters { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 10px 12px; padding: 12px 12px 10px; border-top: 1px solid var(--border); }
    .filters label, .comparison-grid label, .comparison-options label { display: grid; gap: 5px; min-width: 0; color: var(--muted); font-size: 12px; font-weight: 600; }
    .changed-lines { grid-column: 1 / -1; }
    .changed-lines-hint { grid-column: 1 / -1; margin: -4px 0 0; color: var(--muted); font-size: 11px; line-height: 1.45; }
    .filter-footer { display: flex; align-items: center; justify-content: space-between; gap: 12px; padding: 0 12px 10px; }
    .filter-footer p { margin: 0; color: var(--muted); font-size: 12px; line-height: 1.45; }
    .quiet-action { min-height: 28px; border-radius: 5px; padding: 4px 8px; color: var(--accent); font-size: 12px; font-weight: 650; white-space: nowrap; }
    .quiet-action:hover { background: color-mix(in srgb, var(--accent) 11%, transparent); }
    .search-guidance { display: flex; align-items: flex-start; gap: 8px; color: var(--muted); font-size: 12px; line-height: 1.45; }
    .search-guidance gk-icon { flex: 0 0 auto; margin-top: 1px; }
    .search-progress, .search-status { margin: 0; min-height: 28px; border-radius: 6px; background: var(--surface); color: var(--muted); font-size: 12px; }
    .search-progress { display: flex; align-items: center; gap: 8px; padding: 4px 6px 4px 9px; }
    .search-progress .quiet-action { margin-left: auto; }
    .search-status { display: flex; align-items: center; padding: 4px 9px; }
    .progress-indicator { width: 12px; height: 12px; border: 2px solid color-mix(in srgb, var(--accent) 28%, transparent); border-top-color: var(--accent); border-radius: 50%; animation: history-spin .7s linear infinite; }
    @keyframes history-spin { to { transform: rotate(360deg); } }
    .feedback { display: grid; grid-template-columns: auto minmax(0, 1fr); align-items: start; gap: 8px; border-radius: 7px; padding: 9px 10px; font-size: 12px; line-height: 1.45; }
    .error-feedback { border: 1px solid color-mix(in srgb, var(--danger, #d85b60) 52%, var(--border)); color: var(--text); background: color-mix(in srgb, var(--danger, #d85b60) 10%, transparent); }
    .error-feedback gk-icon { color: var(--danger, #d85b60); margin-top: 1px; }
    .results-heading { display: flex; align-items: center; justify-content: space-between; gap: 12px; margin-top: 2px; }
    .results-heading > div { display: flex; align-items: baseline; gap: 8px; }
    h3 { margin: 0; font-size: 12px; font-weight: 700; }
    .results-heading span { color: var(--muted); font-size: 11px; }
    .results { overflow: auto; display: grid; max-height: min(310px, 38vh); border: 1px solid var(--border); border-radius: 7px; background: var(--surface); }
    .results:empty { display: none; }
    .result-item { display: flex; align-items: stretch; border-bottom: 1px solid var(--border); }
    .result-item:last-child { border-bottom: 0; }
    .result-item .result-row { flex: 1; min-width: 0; border-bottom: 0; }
    .locate-line { align-self: center; margin-right: 8px; min-height: 28px; border-radius: 5px; padding: 4px 8px; color: var(--accent); font-size: 12px; font-weight: 650; white-space: nowrap; }
    .locate-line:disabled { opacity: .6; }
    .result-row { display: grid; grid-template-columns: auto minmax(0, 1fr) auto; align-items: center; gap: 10px; min-height: 48px; padding: 7px 10px; text-align: left; border-bottom: 1px solid var(--border); }
    .result-row:last-child { border-bottom: 0; }
    .result-row:hover { background: var(--surface-hover); }
    .result-row:active { background: color-mix(in srgb, var(--accent) 9%, var(--surface-hover)); }
    .commit-mark { display: inline-flex; color: var(--accent); }
    .result-copy { display: grid; gap: 3px; min-width: 0; }
    .result-subject { overflow: hidden; color: var(--text); font-size: 13px; font-weight: 600; text-overflow: ellipsis; white-space: nowrap; }
    .result-meta { display: flex; flex-wrap: wrap; align-items: center; gap: 5px; color: var(--muted); font-size: 11px; }
    .result-meta > * + *::before { content: '·'; margin-right: 5px; color: var(--border); }
    code { color: var(--accent); font-family: var(--font-mono, ui-monospace, monospace); font-size: inherit; }
    .result-arrow { color: var(--muted); }
    .load-more { display: inline-flex; align-items: center; justify-content: center; gap: 7px; width: 100%; min-height: 32px; border: 1px solid var(--border); border-radius: 6px; color: var(--text); background: var(--surface); font-size: 12px; font-weight: 650; }
    .load-more:not([aria-disabled=true]):hover { border-color: color-mix(in srgb, var(--accent) 45%, var(--border)); background: var(--surface-hover); }
    .empty-state { display: flex; align-items: center; gap: 12px; min-height: 74px; border: 1px dashed var(--border); border-radius: 7px; padding: 12px; }
    .empty-state strong { display: block; font-size: 12px; }
    .empty-state p { margin: 3px 0 0; color: var(--muted); font-size: 12px; line-height: 1.45; }
    .comparison-section { margin-top: 16px; border-top: 1px solid var(--border); padding-top: 10px; }
    .comparison-section > summary { padding: 2px 6px; }
    .summary-hint { overflow: hidden; color: var(--muted); font-size: 10px; text-overflow: ellipsis; white-space: nowrap; }
    fieldset { min-width: 0; margin: 10px 0 0; border: 1px solid var(--border); border-radius: 7px; padding: 12px; }
    legend { padding: 0 5px; color: var(--muted); font-size: 10px; font-weight: 650; text-transform: uppercase; letter-spacing: .05em; }
    .comparison-grid { display: grid; grid-template-columns: minmax(0, 1fr) auto minmax(0, 1fr); align-items: end; gap: 8px; }
    .comparison-grid > div { display: grid; gap: 8px; min-width: 0; }
    .comparison-swap { align-self: center; }
    .comparison-hint { margin: 8px 0; color: var(--muted); font-size: 11px; }
    .comparison-options { display: grid; grid-template-columns: minmax(190px, .65fr) minmax(0, 1fr); align-items: end; gap: 12px; margin-top: 10px; }
    .comparison-options p { margin: 0 0 2px; color: var(--muted); font-size: 10px; line-height: 1.45; }
    .comparison-actions { display: flex; justify-content: flex-end; margin-top: 12px; }
    @media (max-width: 620px) {
      dialog { width: calc(100vw - 20px); max-height: calc(100vh - 20px); }
      .dialog-header { min-height: 62px; padding: 10px 12px; }
      .heading-copy p { display: none; }
      .dialog-body { padding: 12px; }
      .primary-query { grid-template-columns: 1fr; }
      .message-field { grid-column: auto; }
      .filters, .comparison-grid, .comparison-options { grid-template-columns: 1fr; }
      .comparison-swap { justify-self: start; }
      .filter-footer { align-items: flex-start; flex-direction: column; }
      .summary-hint { display: none; }
    }
    @media (prefers-reduced-motion: reduce) {
      .disclosure-icon { transition: none; }
      .progress-indicator { animation-duration: 1.4s; }
    }
  `],
})
export class HistorySearchComponent {
  readonly git = inject(GitKhronosService);
  readonly history = inject(HistorySearchService);
  readonly returnFocusFallback = input<HTMLElement | null>(null);
  readonly captureSelection = input.required<() => () => boolean>();
  readonly commitSelected = output<string>();
  readonly changedLineSelected = output<{ oid: string; location: HistoryDiffLocation; diffText: string }>();
  protected readonly locateNotice = signal<string | null>(null);
  readonly comparisonReady = output<void>();
  readonly opened = signal(false);
  readonly comparisonOnly = signal(false);
  readonly searchBlocked = computed(() => this.history.busy() && !this.history.cancellationRequested());
  readonly canContinue = computed(() => !this.history.busy() && !this.history.complete() && !!(this.history.cursor() || this.history.error()));
  protected readonly pagingStarted = signal(false);
  protected readonly problem = signal<HistoryQueryProblem | null>(null);
  readonly refOptionLimit = 100;
  readonly comparisonRefGroups = computed(() => {
    const repo = this.git.repository();
    const branches = repo?.branches ?? [];
    return [
      { label: 'Local branches', refs: branches.filter(ref => !ref.remote).slice(0, this.refOptionLimit) },
      { label: 'Remote-tracking branches', refs: branches.filter(ref => ref.remote).slice(0, this.refOptionLimit) },
      { label: 'Tags', refs: (repo?.tags ?? []).slice(0, this.refOptionLimit) },
    ];
  });
  private readonly injector = inject(Injector);
  private readonly dialog = viewChild.required<ElementRef<HTMLDialogElement>>('dialog');
  private readonly messageInput = viewChild<ElementRef<HTMLInputElement>>('messageInput');
  private readonly baseInput = viewChild<ElementRef<HTMLInputElement>>('baseInput');
  private readonly advancedFilters = viewChild<ElementRef<HTMLDetailsElement>>('advancedFilters');
  private readonly scopeInput = viewChild<ElementRef<HTMLInputElement>>('scopeInput');
  private readonly diffTextInput = viewChild<ElementRef<HTMLInputElement>>('diffTextInput');
  private readonly searchButton = viewChild<ElementRef<HTMLButtonElement>>('searchButton');
  private readonly pageButton = viewChild<ElementRef<HTMLButtonElement>>('pageButton');
  private readonly cancelButton = viewChild<ElementRef<HTMLButtonElement>>('cancelButton');
  private wasBusy = false;
  private opener: HTMLElement | null = null;
  private scope: string | null = null;
  private lastFormScope: string | null = null;
  readonly comparing = signal(false);
  readonly comparisonError = signal<string | null>(null);
  private comparisonRequest = 0;
  query = emptyHistoryQuery();
  base = 'HEAD~1';
  target = 'HEAD';
  mode: 'direct' | 'mergeBase' = 'direct';

  constructor() {
    effect(() => {
      const scope = this.git.activeRepositoryReadScope();
      if (this.opened() && this.scope !== scope) this.close();
    });
    effect(() => {
      const busy = this.history.busy();
      if (this.wasBusy && !busy && document.activeElement === this.cancelButton()?.nativeElement) {
        afterNextRender(() => {
          if (this.ownsSearchView() && !this.history.busy()
            && (document.activeElement === document.body || document.activeElement === this.dialog().nativeElement)) {
            const retry = this.pagingStarted() && this.canContinue() ? this.pageButton() : undefined;
            (retry ?? this.searchButton())?.nativeElement.focus();
          }
        }, { injector: this.injector });
      }
      this.wasBusy = busy;
    });
  }

  open(options: HistorySearchOpenOptions): void {
    if (options.scope !== this.git.activeRepositoryReadScope() || this.dialog().nativeElement.open) return;
    this.opener = options.returnFocus;
    this.scope = options.scope;
    this.comparisonOnly.set(options.mode === 'compare');
    this.pagingStarted.set(false);
    this.problem.set(null);
    this.locateNotice.set(null);
    if (options.mode === 'compare' || this.lastFormScope !== options.scope) {
      this.base = options.base ?? 'HEAD~1';
      this.target = 'HEAD';
      this.mode = 'direct';
      this.comparisonError.set(null);
    }
    this.lastFormScope = options.scope;
    this.opened.set(true);
    this.dialog().nativeElement.showModal();
    afterNextRender(() => {
      if (this.opened() && this.scope === options.scope && this.git.activeRepositoryReadScope() === options.scope) {
        (options.mode === 'compare' ? this.baseInput() : this.messageInput())?.nativeElement.focus();
      }
    }, { injector: this.injector });
  }

  close(): void { this.dialog().nativeElement.close(); }
  closed(): void {
    const surface = this.dialog().nativeElement;
    if (surface.open) return;
    const scope = this.scope;
    const opener = this.opener;
    this.scope = null;
    this.opener = null;
    this.opened.set(false);
    this.comparisonRequest++;
    this.comparing.set(false);
    this.history.cancelComparison();
    void this.history.cancel();
    this.history.cancelLocate();
    setTimeout(() => {
      if (!this.opened() && scope === this.git.activeRepositoryReadScope()) {
        restoreHistorySearchFocus(surface, opener, this.returnFocusFallback());
      }
    });
  }
  selectCommit(oid: string): void { this.commitSelected.emit(oid); this.close(); }

  // Only an explicit activation resolves a line; plain selection never does.
  async openChangedLine(oid: string): Promise<void> {
    const diffText = this.history.activeDiffText();
    if (!diffText || this.history.locatingOid() || !this.ownsSearchView()) return;
    const ownsSelection = this.captureSelection()();
    const selectedFile = this.git.selectedCommitFile();
    const current = () => this.ownsSearchView() && ownsSelection() && this.git.selectedCommitFile() === selectedFile;
    this.locateNotice.set(null);
    try {
      const location = await this.history.locateChangedLine(oid);
      if (location === 'stale' || !current()) return;
      if (location) {
        this.changedLineSelected.emit({ oid, location, diffText: diffText.trim() });
        this.close();
      } else {
        this.locateNotice.set(`No added or removed line in ${oid.slice(0, 8)} could be located (merge commits and binary files are not scanned). Select the commit to read its diff instead.`);
      }
    } catch (error) {
      if (current()) this.locateNotice.set(`${error instanceof Error ? error.message : String(error)} Select the commit to read its diff instead.`);
    }
  }

  private ownsSearchView(): boolean {
    return this.opened() && !this.comparisonOnly() && this.scope === this.git.activeRepositoryReadScope()
      && this.dialog().nativeElement.open;
  }

  submitSearch(): void {
    if (!this.ownsSearchView() || this.searchBlocked()) return;
    const issue = validateHistoryQuery(this.query);
    this.problem.set(issue);
    if (issue) {
      const details = this.advancedFilters()?.nativeElement;
      if (details) details.open = true;
      (issue.field === 'scope' ? this.scopeInput() : this.diffTextInput())?.nativeElement.focus();
      return;
    }
    this.pagingStarted.set(false);
    this.locateNotice.set(null);
    void this.history.search(this.query);
  }

  continueSearch(): void {
    if (!this.ownsSearchView() || !this.canContinue()) return;
    // Retain the focused element when its cursor or retry error is cleared.
    this.pagingStarted.set(true);
    void this.history.next();
  }

  activeFilterCount(): number {
    return [this.query.author, this.query.oid, this.query.since, this.query.until, this.query.path, this.query.scope, this.query.diffText]
      .filter(Boolean).length;
  }

  clearAdvancedFilters(): void {
    const message = this.query.message;
    this.query = { ...emptyHistoryQuery(), message } satisfies HistoryQuery;
    this.problem.set(null);
  }

  chooseRef(event: Event, endpoint: 'base' | 'target'): void {
    const select = event.target as HTMLSelectElement;
    if (select.value) this[endpoint] = select.value;
    select.value = '';
    this.comparisonError.set(null);
  }

  swapRevisions(): void {
    [this.base, this.target] = [this.target, this.base];
    this.comparisonError.set(null);
  }

  async compare(): Promise<void> {
    if (this.comparing() || !this.base.trim() || !this.target.trim()) return;
    const request = ++this.comparisonRequest;
    this.comparing.set(true); this.comparisonError.set(null);
    try {
      const accepted = await this.history.compare(this.base, this.target, this.mode);
      if (request !== this.comparisonRequest || this.scope !== this.git.activeRepositoryReadScope() || !accepted) return;
      this.comparisonReady.emit(); this.close();
    } catch (error) {
      if (request === this.comparisonRequest && this.scope === this.git.activeRepositoryReadScope()) {
        this.comparisonError.set(typeof error === 'object' && error && 'message' in error ? String(error.message) : String(error));
      }
    } finally {
      if (request === this.comparisonRequest) this.comparing.set(false);
    }
  }
}
