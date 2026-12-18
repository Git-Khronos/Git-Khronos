import { ChangeDetectionStrategy, Component, ViewEncapsulation } from '@angular/core';

// Compile the original artwork directly. A shadow root keeps the SVG's title
// and gradient IDs local when the menu and its toggle are visible together.
@Component({
  selector: 'gk-brand-mark',
  templateUrl: '../../src-tauri/icons/icon.svg',
  styles: 'svg { display: block; width: 100%; height: 100%; pointer-events: none; }',
  host: { 'aria-hidden': 'true' },
  encapsulation: ViewEncapsulation.ShadowDom,
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class BrandMarkComponent {}
