import { ChangeDetectionStrategy, Component, input, output } from '@angular/core';
import type { CiProviderId, CiProviderInfo } from '@git-khronos/contracts';

export const unavailableCiProviders: readonly CiProviderInfo[] = [
  { id: 'githubActions', label: 'GitHub Actions', available: false },
];

@Component({
  selector: 'gk-ci-provider-tabs',
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <div role="tablist" aria-label="CI/CD providers">
      @for (item of providers(); track item.id) {
        <button role="tab" type="button" [attr.data-ci-provider]="item.id"
          [attr.aria-controls]="panelId()" [attr.aria-selected]="item.id === selected()"
          [disabled]="disabled() || !item.available" (click)="select.emit(item.id)">{{ item.label }}</button>
      }
    </div>
  `,
  styles: `div { display: flex; gap: 4px; border-bottom: 1px solid var(--inspector-divider); }
    button { font: inherit; color: var(--text); background: transparent; padding: 5px 8px; border: 0; }
    button[aria-selected=true] { border-bottom: 2px solid var(--accent); }`,
})
export class CiProviderTabsComponent {
  readonly providers = input.required<readonly CiProviderInfo[]>();
  readonly selected = input.required<CiProviderId | null>();
  readonly panelId = input.required<string>();
  readonly disabled = input(false);
  readonly select = output<CiProviderId>();
}
