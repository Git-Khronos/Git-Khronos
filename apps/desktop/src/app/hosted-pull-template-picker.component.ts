import { ChangeDetectionStrategy, Component, OnDestroy, effect, input, output, signal, untracked } from '@angular/core';
import { load_hosted_pull_templates } from '@git-khronos/contracts/deferred-hosting';
import { ipc, type HostedPullTemplateQuery, type HostedPullTemplateResult } from '@git-khronos/contracts';

type Catalog = Extract<HostedPullTemplateResult, { kind: 'list' }>;
type Preview = Extract<HostedPullTemplateResult, { kind: 'preview' }>;

@Component({
  selector: 'gk-hosted-pull-template-picker',
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <div class="templates" role="group" aria-label="Repository pull-request templates">
      <div class="template-actions">
        <button type="button" [disabled]="pending()" (click)="load()">{{ catalog() ? 'Reload templates' : 'Find repository templates' }}</button>
        @if (pending()) { <button type="button" (click)="cancel()">Cancel template read</button> }
      </div>
      @if (pending()) { <p role="status">Reading repository templates…</p> }
      @if (error()) { <p role="alert">{{ error() }}</p> }
      @if (catalog(); as result) {
        <p>Source: <code>{{ result.source.repository }}</code> · <code>{{ result.source.branch }}</code> · <code>{{ result.source.revision.slice(0, 12) }}</code></p>
        @if (result.paths.length) {
          <label for="hosted-pull-template">Pull-request template
            <select id="hosted-pull-template" [value]="selected()" (change)="choose($any($event.target).value)">
              <option value="">No template</option>
              @for (path of result.paths; track path) { <option [value]="path">{{ path }}</option> }
            </select>
          </label>
        } @else { <p role="status">No eligible templates found on the destination repository’s default branch.</p> }
      }
      @if (preview(); as candidate) {
        <pre data-template-preview>{{ candidate.body }}</pre>
        <button type="button" [disabled]="!candidate.body.length" (click)="appendPreview()">Append template to description</button>
      }
      @if (inserted()) { <p role="status">Template appended. Review the description before submitting.</p> }
    </div>
  `,
  styles: [`
    .templates { border: 1px solid var(--inspector-divider); padding: 8px; margin-block: 12px; }
    .template-actions { display: flex; flex-wrap: wrap; gap: 8px; }
    label { display: grid; gap: 5px; }
    button, select { font: inherit; color: var(--text); background: var(--inspector-row); border: 1px solid var(--inspector-divider); padding: 6px; min-height: 34px; }
    button:disabled { opacity: .5; }
    button:focus-visible, select:focus-visible { outline: 2px solid var(--accent); outline-offset: 2px; }
    code, pre { overflow-wrap: anywhere; }
    pre { white-space: pre-wrap; max-height: 220px; overflow: auto; }
    p, label, pre { font-size: 13px; }
    [role=alert] { color: var(--danger); }
  `],
})
export class HostedPullTemplatePickerComponent implements OnDestroy {
  readonly repositoryId = input.required<string>();
  readonly remote = input.required<string>();
  readonly owner = input.required<string>();
  readonly append = output<string>();
  protected readonly catalog = signal<Catalog | null>(null);
  protected readonly preview = signal<Preview | null>(null);
  protected readonly selected = signal('');
  protected readonly error = signal('');
  protected readonly pending = signal(false);
  protected readonly inserted = signal(false);
  private operation: string | null = null;
  private destroyed = false;

  constructor() {
    effect(() => {
      this.owner();
      this.repositoryId();
      this.remote();
      untracked(() => this.reset());
    });
  }

  protected load(): void {
    this.reset();
    void this.read({ kind: 'list' });
  }

  protected choose(path: string): void {
    const catalog = this.catalog();
    this.cancel();
    this.selected.set(path);
    this.preview.set(null);
    this.inserted.set(false);
    this.error.set('');
    if (catalog?.paths.includes(path)) void this.read({ kind: 'preview', source: catalog.source, path });
  }

  protected appendPreview(): void {
    const preview = this.preview();
    if (preview?.body && preview.path === this.selected()) {
      this.append.emit(preview.body);
      this.inserted.set(true);
    }
  }

  protected cancel(): void {
    const operationId = this.operation;
    this.operation = null;
    this.pending.set(false);
    if (operationId) void ipc.cancel_git_operation({ operationId }).catch(() => undefined);
  }

  private reset(): void {
    this.cancel();
    this.catalog.set(null);
    this.preview.set(null);
    this.selected.set('');
    this.error.set('');
    this.inserted.set(false);
  }

  private async read(query: HostedPullTemplateQuery): Promise<void> {
    const repoId = this.repositoryId(), remote = this.remote(), owner = this.owner();
    const operationId = crypto.randomUUID();
    const current = () => !this.destroyed && this.operation === operationId
      && this.owner() === owner && this.repositoryId() === repoId && this.remote() === remote;
    this.operation = operationId;
    this.pending.set(true);
    try {
      const result = await load_hosted_pull_templates({ repoId, remote, query, operationId });
      if (!current()) return;
      if (result.kind === 'list' && query.kind === 'list') {
        this.catalog.set(result);
      } else if (result.kind === 'preview' && query.kind === 'preview' && result.path === query.path) {
        this.preview.set(result);
      } else {
        this.error.set('GitHub returned an unexpected template result.');
      }
    } catch (error) {
      if (current()) {
        this.error.set(typeof error === 'object' && error && 'message' in error && typeof error.message === 'string'
          ? error.message : 'Repository templates could not be loaded.');
      }
    } finally {
      if (current()) { this.operation = null; this.pending.set(false); }
    }
  }

  ngOnDestroy(): void {
    this.destroyed = true;
    this.cancel();
  }
}
