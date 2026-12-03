import { ChangeDetectionStrategy, Component, computed, input, output } from '@angular/core';
import type { CiProviderId, CiProviderInfo } from '@git-khronos/contracts';
import { IconComponent } from './icon.component';

export const unavailableCiProviders: readonly CiProviderInfo[] = [
  { id: 'githubActions', label: 'GitHub Actions', available: false },
];

@Component({
  selector: 'gk-ci-provider-picker',
  imports: [IconComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    @if (available().length > 1) {
      <label [class.compact]="compact()">
        @if (compact()) {
          <gk-icon [name]="current()?.id === 'githubActions' ? 'github' : 'activity'" />
          <gk-icon name="chevron-down" [size]="11" />
          <span class="hint" aria-hidden="true">{{ current()?.label ?? 'Choose a CI/CD provider' }}</span>
        } @else { Provider }
        <select #picker aria-label="CI/CD provider" [attr.aria-controls]="panelId()" [disabled]="disabled()"
          (change)="choose(picker.value)">
          @for (item of available(); track item.id) {
            <option [value]="item.id" [selected]="item.id === selected()">{{ item.label }}</option>
          }
        </select>
      </label>
    } @else if (current(); as item) {
      <span class="badge" [attr.role]="compact() ? 'img' : null" [attr.aria-label]="compact() ? item.label : null" [attr.tabindex]="compact() ? 0 : null">
        <gk-icon [name]="item.id === 'githubActions' ? 'github' : 'activity'" />
        @if (compact()) { <span class="hint" aria-hidden="true">{{ item.label }}</span> }
        @else { {{ item.label }} }
      </span>
    }
  `,
  styles: `
    :host, label, .badge { display: inline-flex; align-items: center; gap: 5px; }
    label, .badge { color: var(--muted); font-size: var(--font-size-caption); }
    select { font: inherit; color: var(--text); background: var(--surface); }
    label:focus-within, .badge:focus-visible { outline: 2px solid var(--accent); outline-offset: 1px; }
    .hint { display: none; }
    :is(label, .badge):is(:hover, :focus-within) .hint { display: inline; }
    .compact { position: relative; min-height: 24px; padding-inline: 5px; border-radius: 4px; }
    .compact:hover { background: var(--row-hover); }
    .compact select { position: absolute; inset: 0; width: 100%; height: 100%; opacity: 0; cursor: pointer; }
  `,
})
export class CiProviderPickerComponent {
  readonly providers = input.required<readonly CiProviderInfo[]>();
  readonly selected = input.required<CiProviderId | null>();
  readonly panelId = input.required<string>();
  readonly disabled = input(false);
  readonly compact = input(false);
  readonly select = output<CiProviderId>();
  protected readonly available = computed(() => this.providers().filter(item => item.available));
  protected readonly current = computed(() => this.available().find(item => item.id === this.selected()));

  protected choose(value: string): void {
    const item = this.available().find(item => item.id === value);
    if (item && !this.disabled() && item.id !== this.selected()) this.select.emit(item.id);
  }
}
