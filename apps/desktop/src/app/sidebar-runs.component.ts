import { ChangeDetectionStrategy, Component, OnDestroy, computed, effect, inject, output, signal, untracked } from '@angular/core';
import { ipc, type HostedEntry, type HostingPage } from '@git-khronos/contracts';
import { GitKhronosService } from './git-khronos.service';
import { IconComponent } from './icon.component';

const GITHUB_REMOTE = /^(https:\/\/github\.com\/|git@github\.com:|ssh:\/\/git@github\.com\/)/;

/** Collapsible sidebar group listing recent workflow runs for the checked-out branch. */
@Component({
  selector: 'gk-sidebar-runs',
  imports: [IconComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    @if (remote(); as remote) {
      <section class="runs" aria-label="CI/CD">
        <div class="heading">
          <button class="toggle" type="button" data-runs-toggle [attr.aria-expanded]="open()" aria-controls="sidebar-runs-list" (click)="toggle()">
            <gk-icon [name]="open() ? 'chevron-down' : 'chevron-right'" [size]="11" /> CI/CD
          </button>
          @if (open()) {
            <button class="icon" type="button" data-runs-refresh aria-label="Refresh workflow runs" title="Refresh workflow runs" [disabled]="loading() || git.busy()" (click)="load()"><gk-icon name="refresh" [size]="11" /></button>
          }
        </div>
        @if (open()) {
          <div id="sidebar-runs-list" class="body" role="list" aria-label="Workflow runs" [attr.aria-busy]="loading()">
            @if (branch(); as name) { <div class="scope" title="Runs for {{ name }}">Runs on {{ name }}</div> }
            @if (loading()) { <div class="note" role="status">Loading runs…</div> }
            @else if (error()) { <div class="note error" role="alert">{{ error() }}</div> }
            @else if (visible(); as page) {
              @for (entry of page.entries; track entry.number) {
                <div role="listitem" class="row"><button class="run" type="button" [attr.data-run]="entry.number" [attr.aria-label]="'Run ' + entry.number + ', ' + entry.title + ', ' + entry.state" [title]="entry.title + ' · ' + entry.state" (click)="selected.emit(entry.number)">
                  <span class="dot" [attr.data-tone]="tone(entry)" aria-hidden="true"></span><span class="name">{{ entry.title }}</span><code>#{{ entry.number }}</code>
                </button><button class="icon" type="button" [attr.data-run-link]="entry.number" [attr.aria-label]="'Open run ' + entry.number + ' on GitHub'" title="Open on GitHub in your browser" [disabled]="git.busy()" (click)="openOnGithub(entry)"><gk-icon name="globe" [size]="11" /></button></div>
              } @empty { <div class="note">No runs on this branch</div> }
              <button class="all" type="button" data-runs-all (click)="selected.emit(null)">Open all runs…</button>
            } @else { <div class="note">Not loaded</div> }
          </div>
        }
      </section>
    }
  `,
  styles: `
    :host { display: block; border-top: 1px solid var(--divider); }
    .heading { display: flex; align-items: center; justify-content: space-between; padding: 0 6px 0 0; }
    .toggle { flex: 1; display: flex; align-items: center; gap: 6px; padding: 7px 10px; background: none; border: 0; color: var(--muted); font: inherit; font-size: var(--font-size-caption); font-weight: 600; text-transform: uppercase; letter-spacing: .04em; cursor: pointer; text-align: left; }
    .toggle:hover { color: var(--text); }
    .icon { background: none; border: 0; color: var(--muted); padding: 4px; border-radius: 4px; cursor: pointer; }
    .icon:hover:not(:disabled) { background: var(--row-hover); color: var(--text); }
    .body { max-height: 220px; overflow: auto; padding: 0 4px 6px; }
    .scope, .note { padding: 4px 10px; color: var(--muted); font-size: var(--font-size-caption); }
    .error { color: var(--danger); }
    .row { display: flex; align-items: center; }
    .row .run { flex: 1; min-width: 0; width: auto; }
    .run, .all { display: flex; align-items: center; gap: 8px; width: 100%; padding: 4px 10px; background: none; border: 0; border-radius: 4px; color: var(--text); font: inherit; font-size: var(--font-size-caption); cursor: pointer; text-align: left; }
    .run:hover, .all:hover { background: var(--row-hover); }
    .all { color: var(--muted); }
    .name { flex: 1; min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
    code { color: var(--muted); font-family: var(--font-mono); }
    .dot { width: 8px; height: 8px; border-radius: 50%; flex: none; background: var(--muted); }
    .dot[data-tone=ok] { background: var(--accent); }
    .dot[data-tone=bad] { background: var(--danger); }
    .dot[data-tone=active] { background: var(--orange); }
    button:focus-visible { outline: 2px solid var(--accent); outline-offset: -2px; }
  `,
})
export class SidebarRunsComponent implements OnDestroy {
  readonly git = inject(GitKhronosService);
  /** Emits a run number to inspect, or null to open the full list. */
  readonly selected = output<string | null>();
  readonly open = signal(false);
  readonly loading = signal(false);
  readonly error = signal('');
  private readonly result = signal<{ key: string; page: HostingPage } | null>(null);
  private operation: { id: string; key: string } | null = null;
  private destroyed = false;

  readonly remote = computed(() => {
    const remotes = (this.git.repository()?.remotes ?? []).filter(item => GITHUB_REMOTE.test(item.fetchUrl));
    return remotes.find(item => item.name === 'origin') ?? remotes[0] ?? null;
  });
  readonly branch = computed(() => this.git.repository()?.status.branch ?? null);
  private readonly key = computed(() => JSON.stringify([this.git.activeRepositoryId(), this.remote()?.name, this.remote()?.fetchUrl, this.branch(), this.git.activeRepositoryReadScope()]));
  readonly visible = computed(() => this.result()?.key === this.key() ? this.result()!.page : null);

  constructor() {
    effect(() => {
      const key = this.key();
      untracked(() => {
        this.cancel();
        this.error.set('');
        if (this.open() && this.remote() && !this.git.browserPreview() && key) void this.load();
      });
    });
  }

  ngOnDestroy(): void { this.destroyed = true; this.cancel(); }

  toggle(): void {
    const next = !this.open();
    this.open.set(next);
    if (next && !this.visible() && !this.loading()) void this.load();
  }

  openOnGithub(entry: HostedEntry): void {
    if (this.visible()?.entries.includes(entry)) void this.git.openExternalUrl(entry.url);
  }

  tone(entry: HostedEntry): 'ok' | 'bad' | 'active' | 'neutral' {
    const state = entry.state.toLocaleLowerCase();
    if (/failure|timed_out|startup_failure/.test(state)) return 'bad';
    if (/success/.test(state)) return 'ok';
    if (/in_progress|queued|waiting|pending|requested/.test(state)) return 'active';
    return 'neutral';
  }

  async load(): Promise<void> {
    const repoId = this.git.activeRepositoryId(), remote = this.remote(), branch = this.branch();
    if (!repoId || !remote || !branch || this.git.browserPreview()) return;
    this.cancel();
    const key = this.key(), operation = { id: crypto.randomUUID(), key };
    this.operation = operation;
    this.loading.set(true);
    this.error.set('');
    try {
      const page = await ipc.load_hosting_page({ repoId, remote: remote.name, section: 'workflows', query: { page: 1, state: 'all', branch }, operationId: operation.id });
      if (!this.destroyed && this.operation === operation && this.key() === key) this.result.set({ key, page });
    } catch (error) {
      if (!this.destroyed && this.operation === operation && this.key() === key) this.error.set((error as { message?: string })?.message || 'Workflow runs could not be loaded.');
    } finally {
      if (this.operation === operation) { this.operation = null; this.loading.set(false); }
    }
  }

  private cancel(): void {
    const operation = this.operation;
    this.operation = null;
    this.loading.set(false);
    if (operation) void ipc.cancel_git_operation({ operationId: operation.id }).catch(() => undefined);
  }
}
