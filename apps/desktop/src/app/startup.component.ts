import type { AppComponent } from './app.component';
import type { GitKhronosService } from './git-khronos.service';
import { startSystemInfo } from './startup-system-info';
import {
  ChangeDetectionStrategy,
  Component,
  EnvironmentInjector,
  OnInit,
  ViewContainerRef,
  computed,
  inject,
  signal,
  viewChild,
} from '@angular/core';
import { STARTUP_SHELL_MESSAGES } from './messages/startup-shell.messages';

/** Keep a single frame through import and restoration. Only the workspace
 * knows when a real repository, launcher or recovery view can replace it. */
@Component({
  selector: 'gk-root',
  template: `
    @if (frame(); as pending) {
      <div class="startup-frame">
        <div class="startup-toolbar">
          @if (failed()) {
            <button type="button" (click)="retry()">{{ messages.retry }}</button>
          } @else if (pending.launcher; as launcher) {
            <button type="button" (click)="launcher.open()">{{ launcher.label }}</button>
          }
        </div>
        <main class="startup-panes" [attr.aria-busy]="!failed()"></main>
        <footer>
          @if (failed()) {
            <span role="alert">{{ messages.workspaceUnavailable }}</span>
          } @else {
            <span role="status">{{ pending.status ?? messages.loadingWorkspace }}</span>
          }
        </footer>
      </div>
    }
    <ng-container #appOutlet />
  `,
  styles: [`
    :host { display: block; min-height: 100vh; background: var(--bg); }
    .startup-frame { position: fixed; inset: 0; z-index: 1; display: grid; grid-template-rows: 92px 1fr var(--statusbar-height); background: var(--bg); }
    .startup-toolbar { display: flex; align-items: center; padding: 0 12px; border-top: 39px solid var(--tabbar); border-bottom: 1px solid var(--chrome-edge); background: var(--panel); }
    .startup-panes { display: grid; grid-template-columns: 250px 1fr 355px; }
    .startup-panes::before, .startup-panes::after { content: ''; background: var(--panel); }
    .startup-panes::before { border-right: 1px solid var(--pane-edge); }
    .startup-panes::after { grid-column: 3; border-left: 1px solid var(--pane-edge); }
    footer { display: flex; align-items: center; gap: 8px; padding: 0 10px; border-top: 1px solid var(--status-border); background: var(--status-surface); color: var(--status-text); font-size: 12px; }
    footer span { overflow: hidden; white-space: nowrap; text-overflow: ellipsis; }
    [role=status]::before { content: ''; display: inline-block; width: 7px; height: 7px; margin-right: 8px; border-radius: 50%; background: var(--accent); }
    button { min-height: 36px; padding: 0 12px; border: 1px solid var(--accent); border-radius: 4px; background: var(--panel); color: var(--text); }
    button:hover { background: var(--surface-hover); }
    @media (max-width: 1100px) { .startup-panes { grid-template-columns: 205px 1fr 310px; } }
    @media (max-width: 1050px) {
      .startup-panes { display: block; }
      .startup-panes::before, .startup-panes::after { display: none; }
    }
  `],
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class StartupComponent implements OnInit {
  protected readonly messages = STARTUP_SHELL_MESSAGES;
  private readonly outlet = viewChild.required('appOutlet', { read: ViewContainerRef });
  private readonly environmentInjector = inject(EnvironmentInjector);
  protected readonly failed = signal(false);
  private readonly workspaceFrame = signal<AppComponent['startupFrame'] | null>(null);
  protected readonly frame = computed(() => {
    const workspace = this.workspaceFrame();
    return workspace ? workspace() : { status: null, launcher: null };
  });

  ngOnInit(): void {
    void this.loadWorkspace();
    startSystemInfo();
  }

  protected retry(): void {
    // A module evaluation failure is cached for the lifetime of the document.
    if (this.failed()) window.location.reload();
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
      const workspaceRef = this.outlet().createComponent(AppComponent, { environmentInjector: this.environmentInjector });
      this.workspaceFrame.set(workspaceRef.instance.startupFrame);
      performance.mark('gk:startup:workspace-created');
    } catch (error) {
      session?.stopIncomingRepositoryLinks();
      console.error('Git Khronos workspace startup failed', error);
      this.failed.set(true);
    }
  }
}
