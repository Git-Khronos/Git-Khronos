import { RepositoryFormStylesComponent } from './repository-form-styles.component';
import { HostedRepositoryBrowserComponent } from './hosted-repository-browser.component';
import { GitLabProjectsComponent } from './gitlab-projects.component';
import { ChangeDetectionStrategy, Component, DestroyRef, type ElementRef, Injectable, ViewEncapsulation, computed, effect, inject, input, model, output, signal, untracked, viewChild } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { GitKhronosService } from './git-khronos.service';
import { BrandMarkComponent } from './brand-mark.component';
import { IconComponent } from './icon.component';
import { isTabKey } from './tab-key';

export type RepositoryDialogMode = 'manager' | 'clone' | 'init';

export type ManagedRepositoryOpen =
  | { kind: 'picker'; current: () => boolean }
  | { kind: 'favorite' | 'recent'; path: string; current: () => boolean };

/** Keeps clone and initialize drafts while the dialog is closed and reopened. */
@Injectable({ providedIn: 'root' })
export class RepositoryFormDrafts {
  readonly cloneRemote = signal('');
  readonly cloneParentPath = signal('');
  readonly cloneFolder = signal('');
  readonly shallowClone = signal(false);
  readonly cloneBranch = signal('');
  readonly cloneDepth = signal(1);
  readonly recurseSubmodules = signal(false);
  readonly sparseClone = signal(false);
  readonly sparseDirectories = signal('');
  readonly deferCloneBlobs = signal(false);
  readonly initParentPath = signal('');
  readonly initFolder = signal('');
  readonly initBranch = signal('main');
  readonly initReadme = signal(true);
}

/** Loaded on demand so repository management stays out of the startup bundle. */
@Component({
  selector: 'gk-repository-dialog',
  imports: [BrandMarkComponent, RepositoryFormStylesComponent, FormsModule, IconComponent, HostedRepositoryBrowserComponent, GitLabProjectsComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  encapsulation: ViewEncapsulation.None,
  styleUrl: './repository-dialog.component.scss',
  template: `
  <gk-repository-form-styles />
  <div class="repository-backdrop" (click)="close()">
    <section #dialog class="repository-dialog" role="dialog" aria-modal="true" aria-label="Repository management" (click)="$event.stopPropagation()" (keydown)="trapFocus($event)">
      <header class="repository-dialog-header">
        <gk-brand-mark class="brand-mark mini" /><div><strong>Repository Management</strong><small>Open, clone, or initialize a repository</small></div>
        <button type="button" aria-label="Close repository management" (click)="close()"><gk-icon name="x" [size]="14" /></button>
      </header>
      @if (creationNotice(); as notice) { <p class="form-readiness" role="status">{{ notice }}</p> }
      <nav class="repository-dialog-tabs" role="tablist" aria-label="Repository actions" (keydown)="handleTabKey($event)">
        @if (!cloneOnly()) { <button id="repository-tab-manager" type="button" role="tab" aria-controls="repository-dialog-panel" [attr.aria-selected]="mode() === 'manager'" [attr.tabindex]="mode() === 'manager' ? 0 : -1" [class.active]="mode() === 'manager'" (click)="setMode('manager')"><gk-icon name="folder-git" [size]="13" />Browse</button> }
        <button id="repository-tab-clone" type="button" role="tab" aria-controls="repository-dialog-panel" [attr.aria-selected]="mode() === 'clone'" [attr.tabindex]="mode() === 'clone' ? 0 : -1" [class.active]="mode() === 'clone'" (click)="setMode('clone')"><gk-icon name="copy" [size]="13" />Clone</button>
        @if (!cloneOnly()) { <button id="repository-tab-init" type="button" role="tab" aria-controls="repository-dialog-panel" [attr.aria-selected]="mode() === 'init'" [attr.tabindex]="mode() === 'init' ? 0 : -1" [class.active]="mode() === 'init'" (click)="setMode('init')"><gk-icon name="repo" [size]="13" />Initialize</button> }
      </nav>
      @if (mode() === 'manager') {
        <div id="repository-dialog-panel" class="repository-manager-body" role="tabpanel" aria-labelledby="repository-tab-manager">
          @if (git.browserPreview()) {
            <div class="browser-preview-notice"><gk-icon name="terminal" [size]="16" /><span><strong>Sample-data preview</strong><small>Local repositories and Git commands are available in the desktop app. Run <code>task dev</code> to use them.</small></span></div>
          }
          <button class="repository-action-card" type="button" [disabled]="git.browserPreview()" (click)="requestExistingRepository('picker')"><span><gk-icon name="folder-git" [size]="22" /></span><div><strong>Open a repository</strong><small>Browse to an existing local Git working tree</small></div>@if (git.browserPreview()) { <b>Desktop only</b> } @else { <i class="repository-action-disclosure" aria-hidden="true"><gk-icon name="chevron-right" [size]="13" /></i> }</button>
          <button class="repository-action-card" type="button" (click)="openMode('clone')"><span><gk-icon name="copy" [size]="22" /></span><div><strong>Clone a repository</strong><small>Download a remote repository to this machine</small></div><i class="repository-action-disclosure" aria-hidden="true"><gk-icon name="chevron-right" [size]="13" /></i></button>
          <button class="repository-action-card" type="button" (click)="openMode('init')"><span><gk-icon name="repo" [size]="22" /></span><div><strong>Initialize a repository</strong><small>Create a new local Git working tree</small></div><i class="repository-action-disclosure" aria-hidden="true"><gk-icon name="chevron-right" [size]="13" /></i></button>
          @if (repositoryHistoryCount() >= 3) {
            <div class="manager-repository-filter" role="search" aria-label="Repository history">
              <label><gk-icon name="search" [size]="13" /><input #managerRepositoryFilter type="search" aria-label="Filter managed repositories" placeholder="Filter repositories by name or path" [value]="repositoryQuery()" (input)="repositoryQuery.set(managerRepositoryFilter.value)" (keydown.escape)="$event.stopPropagation(); clearRepositoryFilter()" />@if (repositoryQuery()) { <button type="button" aria-label="Clear repository filter" title="Clear repository filter (Esc)" (click)="clearRepositoryFilter()"><gk-icon name="x" [size]="11" /></button> }</label>
              <small data-manager-filter-status role="status" aria-live="polite">{{ visibleRepositoryCount() }} of {{ repositoryHistoryCount() }}</small>
            </div>
          }
          @if (repositoryQuery() && !visibleRepositoryCount()) {
            <div class="manager-repository-empty" role="region" aria-label="No matching repositories"><gk-icon name="search" [size]="16" /><span><strong>No matching repositories</strong><small>Try part of a repository name or folder path.</small></span><button type="button" (click)="clearRepositoryFilter()">Clear filter</button></div>
          }
          @if (filteredFavoritePaths().length) {
            <div class="manager-repositories manager-favorites"><h3>Favorites</h3>@for (path of filteredFavoritePaths(); track path) { @let index = git.favoritePaths().indexOf(path); <div class="manager-repository-row"><button class="manager-repository-main" type="button" [title]="path" [attr.aria-label]="'Open ' + git.pathLabel(path) + ' at ' + path" (click)="requestExistingRepository('favorite', path)"><gk-icon name="folder-git" [size]="13" /><span><strong>{{ git.pathLabel(path) }}</strong><small>{{ path }}</small></span><kbd>{{ index < 9 ? favoriteShortcut() + ' ' + (index + 1) : '' }}</kbd></button><button class="manager-favorite-toggle active" type="button" title="Remove {{ git.pathLabel(path) }} from favorites" [attr.aria-label]="'Remove ' + git.pathLabel(path) + ' from favorites'" aria-pressed="true" (click)="git.toggleFavoritePath(path)"><gk-icon name="star" [size]="13" /></button></div> }</div>
          }
          @if (filteredRecentPaths().length) {
            <div class="manager-repositories manager-recents"><h3>Recently opened</h3>@for (path of filteredRecentPaths(); track path) { <div class="manager-repository-row"><button class="manager-repository-main" type="button" [title]="path" [attr.aria-label]="'Open ' + git.pathLabel(path) + ' at ' + path" (click)="requestExistingRepository('recent', path)"><gk-icon name="folder-git" [size]="13" /><span><strong>{{ git.pathLabel(path) }}</strong><small>{{ path }}</small></span></button><button class="manager-favorite-toggle" type="button" title="Add {{ git.pathLabel(path) }} to favorites" [attr.aria-label]="'Add ' + git.pathLabel(path) + ' to favorites'" aria-pressed="false" (click)="git.toggleFavoritePath(path)"><gk-icon name="star" [size]="13" /></button></div> }</div>
          }
        </div>
      } @else if (mode() === 'clone') {
        <form id="repository-dialog-panel" class="repository-form" role="tabpanel" aria-labelledby="repository-tab-clone" (submit)="$event.preventDefault(); submitClone()">
          <div class="repository-form-body">
            <div class="form-intro"><span><gk-icon name="copy" [size]="21" /></span><div><h2>Clone a Repository</h2><p>Enter a Git URL or a path to another local repository.</p></div></div>
            @if (!cloneOnly()) {
              <div class="provider-catalogues" role="group" aria-label="Hosted repository catalogues">
                <button type="button" [disabled]="git.busy()" [attr.aria-expanded]="hostedMode()" (click)="toggleHostedMode()">{{ hostedMode() ? 'Enter a repository URL instead' : 'Browse repositories on GitHub' }}</button>
                <button type="button" [disabled]="git.busy()" [attr.aria-expanded]="gitlabMode()" (click)="toggleGitlabMode()">{{ gitlabMode() ? 'Return to repository URL' : 'Browse GitLab projects' }}</button>
              </div>
            }
            @if (gitlabMode()) {
                @defer (on immediate) {
                  <gk-gitlab-projects #gitlabBrowser [initialParentPath]="form.cloneParentPath()" (opening)="opening.emit()" (opened)="opened.emit()" />
                } @placeholder {
                  <div data-gitlab-loader role="region" aria-label="Opening GitLab projects"><p role="status">Opening GitLab projects…</p><button type="button" (click)="closeGitlabMode()">Cancel opening GitLab projects</button></div>
                } @loading {
                  <div data-gitlab-loader role="region" aria-label="Opening GitLab projects"><p role="status">Opening GitLab projects…</p><button type="button" (click)="closeGitlabMode()">Cancel opening GitLab projects</button></div>
                } @error {
                  <div role="region" aria-label="GitLab projects unavailable"><p role="alert">GitLab browsing could not open. Continue with a repository URL, or save your work and restart the application before trying GitLab browsing again.</p><button type="button" (click)="closeGitlabMode()">Return to repository URL</button></div>
                }
            } @else if (hostedMode()) { @for (generation of hostedViews(); track generation) { <gk-hosted-repository-browser [initialParentPath]="form.cloneParentPath()" (opening)="opening.emit()" (opened)="opened.emit()" /> } } @else {
            <label>Repository URL<input name="cloneRemote" autocomplete="off" placeholder="https://host/owner/repository.git" [ngModel]="form.cloneRemote()" (ngModelChange)="updateCloneRemote($event)" /></label>
            <label>Where to clone<div class="path-picker"><input name="cloneParent" readonly placeholder="Choose a destination folder" [ngModel]="form.cloneParentPath()" /><button type="button" (click)="chooseCloneParent()">Browse</button></div></label>
            <label>Folder name<input name="cloneFolder" autocomplete="off" placeholder="repository" [ngModel]="form.cloneFolder()" (ngModelChange)="form.cloneFolder.set($event)" /></label>
            @if (cloneDestination()) {
              <div class="repository-destination"><gk-icon name="folder-git" [size]="14" /><span><small>Destination</small><code>{{ cloneDestination() }}</code></span></div>
            }
            <fieldset class="repository-options">
              <legend>Clone options</legend>
              <label class="option-row"><input type="checkbox" name="shallowClone" [ngModel]="form.shallowClone()" (ngModelChange)="form.shallowClone.set($event)" /><span><strong>Shallow clone</strong><small>Limit the downloaded commit history</small></span></label>
              @if (form.shallowClone()) { <div class="inline-options"><label>Branch<input name="cloneBranch" placeholder="Default branch" [ngModel]="form.cloneBranch()" (ngModelChange)="form.cloneBranch.set($event)" /></label><label>Depth<input type="number" name="cloneDepth" min="1" [ngModel]="form.cloneDepth()" (ngModelChange)="form.cloneDepth.set($event)" /></label></div> }
              <label class="option-row"><input type="checkbox" name="recurseSubmodules" [ngModel]="form.recurseSubmodules()" (ngModelChange)="form.recurseSubmodules.set($event)" /><span><strong>Include submodules</strong><small>Also clone every submodule, including nested ones, and keep submodules added later active{{ form.shallowClone() ? '. Submodule history is not shortened' : '' }}</small></span></label>
              <details class="large-clone-options">
                <summary>Large repository options@if (form.sparseClone() || form.deferCloneBlobs()) { <small> · {{ form.sparseClone() && form.deferCloneBlobs() ? 'Sparse and partial' : form.sparseClone() ? 'Sparse' : 'Partial' }}</small> }</summary>
                <label class="option-row"><input type="checkbox" name="sparseClone" [ngModel]="form.sparseClone()" (ngModelChange)="form.sparseClone.set($event)" /><span><strong>Sparse checkout</strong><small>Check out selected directories and files required by Git's directory rules.</small></span></label>
                @if (form.sparseClone()) {
                  <label>Directories<textarea name="sparseDirectories" rows="3" maxlength="16384" spellcheck="false" aria-describedby="clone-sparse-help" placeholder="src/app&#10;docs" [ngModel]="form.sparseDirectories()" (ngModelChange)="form.sparseDirectories.set($event)"></textarea></label>
                  <small id="clone-sparse-help">Enter one repository-relative directory per line. Leave empty for root files only.</small>
                }
                <label class="option-row"><input type="checkbox" name="deferCloneBlobs" [ngModel]="form.deferCloneBlobs()" (ngModelChange)="form.deferCloneBlobs.set($event)" /><span><strong>Partial clone</strong><small>Download file contents on demand. The remote must support filtering; opening missing content later may need network access.</small></span></label>
              </details>
            </fieldset>
            }
          </div>
          @if (!hostedMode() && !gitlabMode()) {
          <footer><small class="form-readiness" [class.ready]="cloneReady()">{{ cloneReadiness() }}</small><button type="button" (click)="close()">Cancel</button><button class="primary" type="submit" [disabled]="!cloneReady() || git.busy()">Clone repository</button></footer>
          }
        </form>
      } @else {
        <form id="repository-dialog-panel" class="repository-form" role="tabpanel" aria-labelledby="repository-tab-init" (submit)="$event.preventDefault(); submitInit()">
          <div class="repository-form-body">
            <div class="form-intro"><span><gk-icon name="repo" [size]="21" /></span><div><h2>Initialize a Repository</h2><p>Create a new local repository and open it immediately.</p></div></div>
            <label>Location<div class="path-picker"><input name="initParent" readonly placeholder="Choose a parent folder" [ngModel]="form.initParentPath()" /><button type="button" (click)="chooseInitParent()">Browse</button></div></label>
            <label>Repository name<input name="initFolder" autocomplete="off" placeholder="my-project" [ngModel]="form.initFolder()" (ngModelChange)="form.initFolder.set($event)" /></label>
            @if (initDestination()) {
              <div class="repository-destination"><gk-icon name="folder-git" [size]="14" /><span><small>Destination</small><code>{{ initDestination() }}</code></span></div>
            }
            <label>Initial branch<input name="initBranch" autocomplete="off" placeholder="main" [ngModel]="form.initBranch()" (ngModelChange)="form.initBranch.set($event)" /></label>
            <label class="option-row"><input type="checkbox" name="initReadme" [ngModel]="form.initReadme()" (ngModelChange)="form.initReadme.set($event)" /><span><strong>Add README.md</strong><small>Create a starter README in the working tree</small></span></label>
          </div>
          <footer><small class="form-readiness" [class.ready]="initReady()">{{ initReadiness() }}</small><button type="button" (click)="close()">Cancel</button><button class="primary" type="submit" [disabled]="!initReady() || git.busy()">Create repository</button></footer>
        </form>
      }
    </section>
  </div>
  `,
  styles: `
    .provider-catalogues { display: flex; flex-wrap: wrap; gap: 8px; }
    .provider-catalogues > button { flex: 1 1 220px; min-width: 0; min-height: 36px; padding: 8px 12px; border: 1px solid var(--overlay-border); border-radius: 4px; background: var(--inspector-row); color: var(--text); font: inherit; font-size: 13px; white-space: normal; cursor: pointer; }
    .provider-catalogues > button[aria-expanded=true] { border-color: var(--accent); }
    .provider-catalogues > button:focus-visible { outline: 2px solid var(--accent); outline-offset: 2px; }
    .provider-catalogues > button:disabled { opacity: .5; cursor: default; }
  `,
})
export class RepositoryDialogComponent {
  protected readonly git = inject(GitKhronosService);
  protected readonly form = inject(RepositoryFormDrafts);
  protected readonly hostedMode = signal(false);
  protected readonly gitlabMode = signal(false);
  // A string query keeps the component's runtime dependency inside @defer.
  private readonly gitlabBrowser = viewChild<{ dismiss(): void }>('gitlabBrowser');
  private readonly hostedGeneration = signal(0);
  protected readonly hostedViews = computed(() => this.hostedMode() ? [this.hostedGeneration()] : []);
  protected readonly repositoryQuery = signal('');
  protected readonly repositoryHistoryCount = computed(() => this.git.favoritePaths().length + this.git.unpinnedRecentPaths().length);
  protected readonly filteredFavoritePaths = computed(() => this.filterRepositoryPaths(this.git.favoritePaths()));
  protected readonly filteredRecentPaths = computed(() => this.filterRepositoryPaths(this.git.unpinnedRecentPaths()));
  protected readonly visibleRepositoryCount = computed(() => this.filteredFavoritePaths().length + this.filteredRecentPaths().length);
  protected readonly cloneDestination = computed(() => this.destinationPath(this.form.cloneParentPath(), this.form.cloneFolder()));
  protected readonly initDestination = computed(() => this.destinationPath(this.form.initParentPath(), this.form.initFolder()));
  private readonly incompatibleCloneOptions = computed(() =>
    this.form.recurseSubmodules() && (this.form.sparseClone() || this.form.deferCloneBlobs()));
  protected readonly cloneReady = computed(() => !!this.form.cloneRemote().trim() && !!this.cloneDestination() && !this.incompatibleCloneOptions());
  protected readonly initReady = computed(() => !!this.initDestination() && !!this.form.initBranch().trim());
  protected readonly cloneReadiness = computed(() => !this.form.cloneRemote().trim()
    ? 'Enter a repository URL to continue'
    : !this.form.cloneParentPath() ? 'Choose where to clone the repository'
      : !this.form.cloneFolder().trim() ? 'Enter a folder name to continue'
        : this.incompatibleCloneOptions() ? 'Clone submodules separately when using sparse or partial clone' : 'Ready to clone');
  protected readonly initReadiness = computed(() => !this.form.initParentPath()
    ? 'Choose where to create the repository'
    : !this.form.initFolder().trim() ? 'Enter a repository name to continue'
      : !this.form.initBranch().trim() ? 'Enter an initial branch name' : 'Ready to create');
  readonly mode = model.required<RepositoryDialogMode>();
  /** Incremented by the opener to move focus to the selected mode's first control. */
  readonly focusRequest = input(0);
  /** Ask the host synchronously: a closed request can still have mounted DOM. */
  readonly ownsRequest = input<(request: number) => boolean>(() => true);
  readonly favoriteShortcut = input('');
  readonly cloneOnly = input(false);
  readonly closed = output<void>();
  readonly openExisting = output<ManagedRepositoryOpen>();
  /** Emitted before a clone or initialization starts, then after it opens a repository. */
  readonly opening = output<void>();
  readonly opened = output<void>();
  private readonly hostedBrowser = viewChild(HostedRepositoryBrowserComponent);
  private readonly dialog = viewChild<ElementRef<HTMLElement>>('dialog');
  private readonly managerRepositoryFilter = viewChild<ElementRef<HTMLInputElement>>('managerRepositoryFilter');
  private destinationPicker = 0;
  private formVisit = 0;
  private existingRepositoryRequest = 0;
  protected readonly creationNotice = signal('');

  constructor() {
    inject(DestroyRef).onDestroy(() => { this.formVisit++; this.destinationPicker++; });
    effect(() => {
      const request = this.focusRequest();
      const mode = untracked(this.mode);
      this.scheduleModeFocus(mode, request);
    });
  }

  protected close(): void {
    if (!this.ownsRequest()(this.focusRequest())) return;
    this.retireForm();
    this.hostedBrowser()?.dismiss(); this.gitlabBrowser()?.dismiss(); this.closed.emit();
  }
  protected toggleHostedMode(): void {
    if (this.git.busy()) return;
    this.retireForm();
    this.gitlabBrowser()?.dismiss(); this.gitlabMode.set(false);
    if (this.hostedMode()) this.hostedBrowser()?.dismiss();
    else this.hostedGeneration.update(generation => generation + 1);
    this.hostedMode.set(!this.hostedMode());
  }
  protected toggleGitlabMode(): void {
    if (this.git.busy()) return;
    if (this.gitlabMode()) { this.closeGitlabMode(); return; }
    this.retireForm();
    this.hostedBrowser()?.dismiss(); this.hostedMode.set(false);
    this.gitlabMode.set(true);
    this.scheduleModeFocus('clone');
  }
  protected closeGitlabMode(): void {
    this.retireForm();
    this.gitlabBrowser()?.dismiss(); this.gitlabMode.set(false);
    this.scheduleModeFocus('clone');
  }
  protected setMode(mode: RepositoryDialogMode): void {
    if (this.cloneOnly() && mode !== 'clone') return;
    if (mode !== this.mode()) this.retireForm();
    if (mode !== 'clone') { this.hostedBrowser()?.dismiss(); this.gitlabBrowser()?.dismiss(); this.gitlabMode.set(false); }
    else if (this.mode() !== 'clone' && this.hostedMode()) this.hostedGeneration.update(generation => generation + 1);
    this.mode.set(mode);
  }

  private scheduleModeFocus(mode: RepositoryDialogMode, request = this.focusRequest()): void {
    window.setTimeout(() => {
      if (this.ownsRequest()(request) && this.mode() === mode) this.focusMode(mode);
    });
  }

  private focusMode(mode: RepositoryDialogMode): void {
    const dialog = this.dialog()?.nativeElement;
    const target = mode === 'clone'
      ? dialog?.querySelector<HTMLElement>('input[name="cloneRemote"], gk-hosted-repository-browser button:not(:disabled), gk-gitlab-projects input:not(:disabled), [data-gitlab-loader] button:not(:disabled)')
      : mode === 'init'
        ? dialog?.querySelector<HTMLElement>('.path-picker button')
        : dialog?.querySelector<HTMLElement>('[role="tab"][aria-selected="true"]');
    target?.focus();
  }

  protected openMode(mode: Exclude<RepositoryDialogMode, 'manager'>): void {
    this.setMode(mode);
    this.scheduleModeFocus(mode);
  }

  private destinationPath(parent: string, folder: string): string {
    const base = parent.trim().replace(/[\\/]+$/, '');
    const name = folder.trim().replace(/^[\\/]+/, '');
    if (!base || !name) return '';
    const separator = base.includes('\\') && !base.includes('/') ? '\\' : '/';
    return `${base}${separator}${name}`;
  }

  protected clearRepositoryFilter(): void {
    this.repositoryQuery.set('');
    queueMicrotask(() => this.managerRepositoryFilter()?.nativeElement.focus());
  }

  private filterRepositoryPaths(paths: readonly string[]): string[] {
    const query = this.repositoryQuery().trim().toLocaleLowerCase();
    if (!query) return [...paths];
    return paths.filter((path) => path.toLocaleLowerCase().includes(query)
      || this.git.pathLabel(path).toLocaleLowerCase().includes(query));
  }

  protected handleTabKey(event: KeyboardEvent): void {
    if (!this.ownsRequest()(this.focusRequest()) || !['ArrowLeft', 'ArrowRight', 'Home', 'End'].includes(event.key)) return;
    const modes: RepositoryDialogMode[] = this.cloneOnly() ? ['clone'] : ['manager', 'clone', 'init'];
    const tabs = Array.from((event.currentTarget as HTMLElement).querySelectorAll<HTMLButtonElement>('[role="tab"]'));
    const current = Math.max(0, modes.indexOf(this.mode()));
    let next = current;
    if (event.key === 'Home') next = 0;
    else if (event.key === 'End') next = modes.length - 1;
    else if (event.key === 'ArrowRight') next = (current + 1) % modes.length;
    else next = (current - 1 + modes.length) % modes.length;
    event.preventDefault();
    this.setMode(modes[next]);
    const request = this.focusRequest();
    queueMicrotask(() => { if (this.ownsRequest()(request)) tabs[next]?.focus(); });
  }

  protected trapFocus(event: KeyboardEvent): void {
    if (!this.ownsRequest()(this.focusRequest())) return;
    event.stopPropagation();
    if (event.key === 'Escape') { event.preventDefault(); this.close(); return; }
    if (event.key === 'Enter' && (event.ctrlKey || event.metaKey || event.altKey || event.shiftKey || event.repeat || event.isComposing)) {
      event.preventDefault();
      return;
    }
    if (!isTabKey(event)) return;
    const dialog = event.currentTarget as HTMLElement;
    const focusable = Array.from(dialog.querySelectorAll<HTMLElement>(
      'button:not(:disabled), input:not(:disabled), select:not(:disabled), textarea:not(:disabled), summary, [href], [tabindex]:not([tabindex="-1"])',
    )).filter((element) => element.getClientRects().length > 0);
    const first = focusable[0];
    const last = focusable.at(-1);
    if (!first || !last) return;
    if (event.shiftKey && (document.activeElement === first || !dialog.contains(document.activeElement))) {
      event.preventDefault();
      last.focus();
    } else if (!event.shiftKey && document.activeElement === last) {
      event.preventDefault();
      first.focus();
    }
  }

  protected updateCloneRemote(remote: string): void {
    this.form.cloneRemote.set(remote);
    if (this.form.cloneFolder().trim()) return;
    const inferred = remote.trim().replace(/[\\/]+$/, '').split(/[\\/]/).at(-1)?.replace(/\.git$/i, '');
    if (inferred) this.form.cloneFolder.set(inferred);
  }

  protected chooseCloneParent(): Promise<void> {
    return this.pickDestination('clone');
  }

  protected chooseInitParent(): Promise<void> {
    return this.pickDestination('init');
  }

  private async pickDestination(mode: 'clone' | 'init'): Promise<void> {
    const owner = this.focusRequest();
    const ownsForm = () => this.ownsRequest()(owner) && this.focusRequest() === owner
      && this.mode() === mode && (mode === 'init' || (!this.hostedMode() && !this.gitlabMode()));
    if (!ownsForm()) return;
    const picker = ++this.destinationPicker;
    const current = () => picker === this.destinationPicker && ownsForm();
    const path = await this.git.chooseDirectory(mode === 'clone'
      ? 'Choose where to clone the repository' : 'Choose where to create the repository', current);
    if (path && current()) {
      (mode === 'clone' ? this.form.cloneParentPath : this.form.initParentPath).set(path);
    }
  }

  private retireForm(): void {
    this.destinationPicker++;
    this.formVisit++;
    this.creationNotice.set('');
  }

  private formOwner(mode: RepositoryDialogMode): () => boolean {
    const owner = this.focusRequest();
    const visit = this.formVisit;
    return () => this.formVisit === visit && this.focusRequest() === owner
      && this.ownsRequest()(owner) && this.mode() === mode;
  }

  protected requestExistingRepository(kind: 'picker'): void;
  protected requestExistingRepository(kind: 'favorite' | 'recent', path: string): void;
  protected requestExistingRepository(kind: ManagedRepositoryOpen['kind'], path?: string): void {
    const owner = this.formOwner('manager');
    if (!owner()) return;
    const request = ++this.existingRepositoryRequest;
    const current = () => request === this.existingRepositoryRequest && owner();
    if (kind === 'picker') this.openExisting.emit({ kind, current });
    else if (path) this.openExisting.emit({ kind, path, current });
  }

  protected async submitClone(): Promise<void> {
    const current = this.formOwner('clone');
    if (!current() || this.hostedMode() || this.gitlabMode() || !this.cloneReady() || this.git.busy()) return;
    this.destinationPicker++;
    this.creationNotice.set('');
    const form = this.form;
    this.opening.emit();
    const depth = form.shallowClone() ? Math.max(1, Math.floor(Number(form.cloneDepth()) || 1)) : undefined;
    const opened = await this.git.cloneRepository(
      form.cloneRemote(),
      form.cloneParentPath(),
      form.cloneFolder(),
      {
        branch: form.shallowClone() ? form.cloneBranch() : undefined,
        depth,
        recurseSubmodules: form.recurseSubmodules(),
        sparseDirectories: form.sparseClone() ? form.sparseDirectories().split(/\r?\n/).map(path => path.trim()).filter(Boolean) : undefined,
        deferBlobs: form.deferCloneBlobs(),
      },
      current,
    );
    if (!current()) return;
    if (opened.status === 'opened') this.opened.emit();
    else if (opened.status === 'saved') this.creationNotice.set(opened.message);
  }

  protected async submitInit(): Promise<void> {
    const current = this.formOwner('init');
    if (!current() || !this.initReady() || this.git.busy()) return;
    this.destinationPicker++;
    this.creationNotice.set('');
    const form = this.form;
    this.opening.emit();
    const opened = await this.git.initializeRepository(form.initParentPath(), form.initFolder(), form.initBranch(), form.initReadme(), current);
    if (!current()) return;
    if (opened.status === 'opened') this.opened.emit();
    else if (opened.status === 'saved') this.creationNotice.set(opened.message);
  }
}
