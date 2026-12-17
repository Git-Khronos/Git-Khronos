import type { GitKhronosService } from './git-khronos.service';
import { startSystemInfo } from './startup-system-info';
import {
  ChangeDetectionStrategy,
  Component,
  EnvironmentInjector,
  OnInit,
  ViewContainerRef,
  inject,
  signal,
  viewChild,
} from '@angular/core';
import { STARTUP_SHELL_MESSAGES } from './messages/startup-shell.messages';

/**
 * Tiny first-paint shell. The full repository workspace is loaded only after
 * Angular has rendered this accessible state, so expensive startup parsing
 * cannot leave the native window looking blank.
 */
@Component({
  selector: 'gk-root',
  template: `
    @if (phase() !== 'ready') {
      <main class="startup" [attr.aria-busy]="phase() === 'loading'" aria-live="polite">
        <span class="startup-mark" aria-hidden="true">GK</span>
        <strong>Git Khronos</strong>
        @if (phase() === 'failed') {
          <p role="alert">{{ messages.workspaceUnavailable }}</p>
          <button type="button" (click)="retry()">{{ messages.retry }}</button>
        } @else {
          <p role="status">{{ messages.loadingWorkspace }}</p>
        }
      </main>
    }
    <ng-container #appOutlet />
  `,
  styles: [`
    :host { display: block; min-height: 100vh; background: #151521; color: #f2f2f7; }
    .startup { min-height: 100vh; display: grid; align-content: center; justify-items: center; gap: 12px; font: 13px/1.4 system-ui, sans-serif; }
    .startup-mark { display: grid; place-items: center; width: 38px; height: 38px; border: 1px solid #54d6ad; border-radius: 10px; color: #54d6ad; font-weight: 700; }
    .startup p { margin: 0; color: #a4a4b6; }
    .startup button { min-height: 36px; padding: 0 14px; border: 1px solid #54d6ad; border-radius: 5px; background: transparent; color: inherit; cursor: pointer; }
  `],
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class StartupComponent implements OnInit {
  protected readonly messages = STARTUP_SHELL_MESSAGES;
  private readonly outlet = viewChild.required('appOutlet', { read: ViewContainerRef });
  private readonly environmentInjector = inject(EnvironmentInjector);
  protected readonly phase = signal<'loading' | 'ready' | 'failed'>('loading');

  ngOnInit(): void {
    void this.loadWorkspace();
    startSystemInfo();
  }

  protected retry(): void {
    // A module evaluation failure is cached for the lifetime of the document.
    if (this.phase() === 'failed') window.location.reload();
  }

  private async loadWorkspace(): Promise<void> {
    performance.mark('gk:startup:workspace-import-start');
    let session: GitKhronosService | undefined;
    try {
      const workspace = import('./app.component');
      void workspace.catch(() => undefined);
      const { GitKhronosService } = await import('./git-khronos.service');
      session = this.environmentInjector.get(GitKhronosService);
      session.prepareSession();
      const { AppComponent } = await workspace;
      try {
        const shortcuts = localStorage.getItem('gk.shortcut-overrides.v1');
        if (shortcuts) (await import('./shortcut-customization')).loadShortcutOverrides(shortcuts);
      } catch { /* Optional local preferences cannot prevent startup. */ }
      performance.mark('gk:startup:workspace-import-ready');
      this.outlet().createComponent(AppComponent, { environmentInjector: this.environmentInjector });
      this.phase.set('ready');
      performance.mark('gk:startup:workspace-created');
    } catch (error) {
      session?.stopIncomingRepositoryLinks();
      console.error('Git Khronos workspace startup failed', error);
      this.phase.set('failed');
    }
  }
}
