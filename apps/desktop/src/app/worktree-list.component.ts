import { NgTemplateOutlet } from '@angular/common';
import { ChangeDetectionStrategy, Component, TemplateRef, inject, input, output } from '@angular/core';
import type { Worktree } from '@git-khronos/contracts';
import { GitKhronosService } from './git-khronos.service';
import { IconComponent } from './icon.component';

// Keep variable-height rows mounted, but don't recheck them when the graph,
// inspector or toolbar changes. The workspace still owns menu focus and actions.
@Component({
  selector: 'div[gkWorktreeList]',
  imports: [IconComponent, NgTemplateOutlet],
  templateUrl: './worktree-list.component.html',
  styleUrl: './worktree-list.component.scss',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class WorktreeListComponent {
  protected readonly git = inject(GitKhronosService);
  readonly worktrees = input.required<readonly Worktree[]>();
  readonly menuPath = input.required<string | null>();
  readonly menu = input.required<TemplateRef<unknown>>();
  readonly selected = output<Worktree>();
  readonly menuOpened = output<{ event: MouseEvent; path: string }>();
  readonly menuToggled = output<{ event: MouseEvent; path: string }>();
}
