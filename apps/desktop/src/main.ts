import { CSP_NONCE } from '@angular/core';
import { bootstrapApplication } from '@angular/platform-browser';
import { isTauri } from '@tauri-apps/api/core';
import { StartupComponent } from './app/startup.component';

// Linux's opt-in graphics mode sets this flag at document start. Keep the
// default launch and browser preview on their normal typography.
const startupWindow = window as Window & { __gkCompatibilityFonts?: boolean };
if (isTauri() && startupWindow.__gkCompatibilityFonts === true) {
  document.documentElement.classList.add('linux-compatibility-fonts');
}

// Tauri adds a per-response nonce to the initial HTML styles. Once a nonce is
// present in style-src, browsers ignore unsafe-inline for style elements. Give
// Angular that same nonce so runtime component (including lazy) styles can load.
const styleNonce = document.querySelector<HTMLStyleElement>('style[nonce]')?.nonce ?? null;

bootstrapApplication(StartupComponent, {
  providers: [{ provide: CSP_NONCE, useValue: styleNonce }],
}).catch((error: unknown) => console.error(error));
