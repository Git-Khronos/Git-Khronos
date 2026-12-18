import {
  afterNextRender,
  ChangeDetectionStrategy,
  Component,
  computed,
  ElementRef,
  inject,
  input,
  output,
  signal,
  TemplateRef,
  ViewEncapsulation,
  viewChild,
} from '@angular/core';
import { NgTemplateOutlet } from '@angular/common';
import type { AppTheme } from './app-theme';
import { GitKhronosService } from './git-khronos.service';
import { BrandMarkComponent } from './brand-mark.component';
import { IconComponent } from './icon.component';
import { WELCOME_LAUNCHER_MESSAGES } from './messages/welcome-launcher.messages';
import type { RepositoryDialogMode } from './repository-dialog.component';

@Component({
  selector: 'gk-welcome-launcher',
  imports: [BrandMarkComponent, NgTemplateOutlet, IconComponent],
  templateUrl: './welcome-launcher.component.html',
  styleUrl: './welcome-launcher.component.scss',
  // The workspace menu is stamped from a template owned by the app shell.
  encapsulation: ViewEncapsulation.None,
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class WelcomeLauncherComponent {
  protected readonly messages = WELCOME_LAUNCHER_MESSAGES;
  protected readonly git = inject(GitKhronosService);
  private readonly openRepositoryAction = viewChild.required<ElementRef<HTMLButtonElement>>('openRepositoryAction');
  private readonly repositoryFilter = viewChild<ElementRef<HTMLInputElement>>('repositoryFilter');
  protected readonly repositoryQuery = signal('');
  protected readonly repositoryHistoryCount = computed(() =>
    this.git.favoritePaths().length + this.git.unpinnedRecentPaths().length);
  protected readonly filteredFavoritePaths = computed(() =>
    this.filterRepositoryPaths(this.git.favoritePaths()));
  protected readonly filteredRecentPaths = computed(() =>
    this.filterRepositoryPaths(this.git.unpinnedRecentPaths()));
  protected readonly visibleRepositoryCount = computed(() =>
    this.filteredFavoritePaths().length + this.filteredRecentPaths().length);
  readonly workspaceControl = input.required<TemplateRef<unknown>>();
  readonly restoreNotice = input<TemplateRef<unknown> | null>(null);
  readonly appTheme = input.required<AppTheme>();
  readonly openShortcut = input.required<string>();
  readonly openAriaShortcut = input.required<string>();
  readonly reopenShortcut = input.required<string>();
  readonly favoriteShortcut = input.required<string>();
  readonly focusOpenAction = input(false);
  readonly repositoryChosen = output<void>();
  readonly repositoryManagerOpened = output<RepositoryDialogMode>();
  readonly closedRepositoryReopened = output<void>();
  readonly favoriteOpened = output<string>();
  readonly repositoryOpened = output<string>();
  readonly themeToggled = output<void>();
  readonly editorDraftRecoveryOpened = output<void>();
  readonly applicationUpdatesOpened = output<void>();

  constructor() {
    afterNextRender(() => {
      const hasRepositoryHistory = this.git.favoritePaths().length > 0
        || this.git.unpinnedRecentPaths().length > 0;
      if ((this.focusOpenAction() || !hasRepositoryHistory) && document.activeElement === document.body) {
        this.openRepositoryAction().nativeElement.focus();
      }
    });
  }

  protected clearRepositoryFilter(): void {
    this.repositoryQuery.set('');
    queueMicrotask(() => this.repositoryFilter()?.nativeElement.focus());
  }

  private filterRepositoryPaths(paths: readonly string[]): string[] {
    const query = this.repositoryQuery().trim().toLocaleLowerCase();
    if (!query) return [...paths];
    return paths.filter((path) =>
      path.toLocaleLowerCase().includes(query)
      || this.git.pathLabel(path).toLocaleLowerCase().includes(query));
  }
}
