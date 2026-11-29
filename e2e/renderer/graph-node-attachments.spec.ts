import { expect, test } from '@playwright/test';

for (const compact of [false, true]) {
  test(`keeps continuing lanes vertical when neighboring lanes close and reopen (${compact ? 'compact' : 'expanded'})`, async ({ page }) => {
    await page.goto('/');
    await expect(page.locator('.author-node').first()).toBeVisible();
    await page.evaluate(compact => {
      const app = (window as any).ng.getComponent(document.querySelector('gk-app'));
      const repo = app.git.repository();
      const template = repo.commits[0];
      const topology: Array<[string, string[]]> = [
        ['merge', ['left', 'middle', 'right']],
        ['left', ['middle']],
        ['new-tip', ['new-parent']],
        ['new-parent', []],
        ['middle', ['base']],
        ['right', ['base']],
        ['base', []],
      ];
      const commits = topology.map(([oid, parents]) => ({
        ...template, oid, parents, subject: oid, decorations: [],
      }));
      app.hiddenBranches.set([]);
      app.soloBranches.set([]);
      app.smartBranchVisibility.set(false);
      app.pinnedBranch.set(null);
      app.git.repositories.update((items: any[]) => items.map(item => item.id === repo.id ? {
        ...item, commits: commits.slice(0, 3), worktrees: [], stashes: [], branches: [],
      } : item));
      app.setCompactGraphColumn(compact);
      app.graphColumnWidth.set(240);
      const initialRows = app.graphRows();
      (window as any).__straightLanes = { commits, initialRows };
    }, compact);
    await page.evaluate(() => {
      const app = (window as any).ng.getComponent(document.querySelector('gk-app'));
      const repo = app.git.repository();
      app.git.repositories.update((items: any[]) => items.map(item => item.id === repo.id
        ? { ...item, commits: (window as any).__straightLanes.commits } : item));
    });
    await expect(page.locator('[data-commit-oid="base"]')).toBeVisible();
    const geometry = await page.evaluate(() => {
      const app = (window as any).ng.getComponent(document.querySelector('gk-app'));
      const rows = app.graphRows();
      const initial = (window as any).__straightLanes.initialRows;
      const samples = rows.flatMap((row: any) => {
        const element = document.querySelector(`[data-commit-oid="${row.commit.oid}"]`)!;
        const paths = element.querySelectorAll('.graph-edges path');
        return row.segments.flatMap((segment: any, index: number) => segment.bypassNode ? [{
          oid: row.commit.oid, x1: segment.x1, x2: segment.x2,
          path: paths[index].getAttribute('d'),
        }] : []);
      });
      return {
        samples,
        initialOffsets: initial.map((row: any) => row.nodeOffset),
        appendedOffsets: rows.slice(0, initial.length).map((row: any) => row.nodeOffset),
        offsets: Object.fromEntries(rows.map((row: any) => [row.commit.oid, row.nodeOffset])),
      };
    });
    expect(geometry.samples.length).toBeGreaterThan(0);
    for (const sample of geometry.samples) {
      expect(sample.x2, JSON.stringify(sample)).toBe(sample.x1);
      expect(sample.path, JSON.stringify(sample)).toBe(`M ${sample.x1} 0 V 40`);
    }
    expect(geometry.appendedOffsets).toEqual(geometry.initialOffsets);
    expect(geometry.offsets['new-tip']).toBe(geometry.offsets['left']);
    expect(geometry.offsets['new-parent']).toBe(geometry.offsets['new-tip']);
    expect(geometry.offsets['right']).toBe(compact ? 78 : 96);
  });

  test(`keeps a shared-parent bypass clear while the real parent link leaves the bottom center (${compact ? 'compact' : 'expanded'})`, async ({ page }) => {
    await page.goto('/');
    await expect(page.locator('.author-node').first()).toBeVisible();
    await page.evaluate(compact => {
      const app = (window as any).ng.getComponent(document.querySelector('gk-app'));
      const repo = app.git.repository();
      const template = repo.commits[0];
      // Neutral form of Git-Khronos's dev/recovery/checkpoint/shared-parent graph.
      const topology = [
        ['tip', ['shared']], ['checkpoint', ['shared']],
        ['checkpoint-a', ['main']], ['checkpoint-b', ['main']],
        ['recovery', ['parent']], ['shared', ['parent']],
        ['parent', ['older']], ['older', ['main']], ['main', []],
      ] as const;
      const commits = topology.map(([oid, parents]) => ({ ...template, oid, parents: [...parents],
        subject: oid, decorations: [] }));
      app.hiddenBranches.set([]);
      app.soloBranches.set([]);
      app.smartBranchVisibility.set(false);
      app.pinnedBranch.set(null);
      app.git.repositories.update((items: any[]) => items.map(item => item.id === repo.id ? {
        ...item, commits, worktrees: [], stashes: [], branches: [],
      } : item));
      app.setCompactGraphColumn(compact);
      app.graphColumnWidth.set(240);
    }, compact);
    const row = page.locator('[data-commit-oid="shared"]');
    await expect(row).toBeVisible();
    const nonOrthogonalPaths = await page.locator('.graph-edges path').evaluateAll(paths =>
      paths.map(path => path.getAttribute('d') ?? '')
        .filter(path => /[CQLST]/i.test(path) || !/^M [-\d.]+ [-\d.]+(?: [HVA] [-\d. ]+)+$/.test(path)));
    expect(nonOrthogonalPaths).toEqual([]);
    const routing = await page.evaluate(() => ({
      rounded: [...document.querySelectorAll('.graph-edges path')]
        .filter(path => (path.getAttribute('d') ?? '').includes(' A ')).length,
      lanes: [...new Set([...document.querySelectorAll<HTMLElement>('.author-node')]
        .map(node => Number(node.dataset['laneOffset'])))].sort((a, b) => a - b),
    }));
    expect(routing.rounded).toBeGreaterThan(0);
    expect(routing.lanes.length).toBeGreaterThan(1);
    for (let index = 1; index < routing.lanes.length; index++) {
      expect(routing.lanes[index] - routing.lanes[index - 1]).toBe(compact ? 32 : 40);
    }
    const geometry = await row.evaluate(element => {
      const avatar = element.querySelector('.author-node')!;
      const node = avatar.getBoundingClientRect();
      const offset = Number((avatar as HTMLElement).dataset['laneOffset']);
      const app = (window as any).ng.getComponent(document.querySelector('gk-app'));
      const graphRow = app.graphRows().find((candidate: any) => candidate.commit.oid === 'shared');
      let departure: { x: number; y: number } | undefined;
      let expectedX = NaN;
      let clearance = Infinity;
      for (const [index, path] of [...element.querySelectorAll<SVGPathElement>('.graph-edges path')].entries()) {
        if (/[CQLST]/i.test(path.getAttribute('d') ?? '')) {
          throw new Error(`Non-orthogonal graph edge: ${path.getAttribute('d')}`);
        }
        const length = path.getTotalLength();
        const start = path.getPointAtLength(0), end = path.getPointAtLength(length);
        const matrix = path.getScreenCTM()!;
        const connection = graphRow.segments[index].nodeConnection;
        if (connection?.part === 'source') {
          const point = new DOMPoint(start.x, start.y).matrixTransform(matrix);
          departure = { x: point.x, y: point.y };
          expectedX = node.x + node.width / 2;
        }
        if (graphRow.segments[index].bypassNode) {
          for (let step = 0; step <= 100; step++) {
            const point = path.getPointAtLength(length * step / 100);
            const screen = new DOMPoint(point.x, point.y).matrixTransform(matrix);
            clearance = Math.min(clearance, Math.hypot(screen.x - (node.x + node.width / 2),
              screen.y - (node.y + node.height / 2)) - node.width / 2);
          }
        }
      }
      return { departure, clearance, offset, expectedX, bottomY: node.bottom };
    });
    expect(Number.isFinite(geometry.clearance), JSON.stringify(geometry)).toBe(true);
    expect(geometry.clearance, JSON.stringify(geometry)).toBeGreaterThanOrEqual(0.5);
    expect(geometry.departure).toBeDefined();
    expect(Math.abs(geometry.departure!.x - geometry.expectedX), JSON.stringify(geometry)).toBeLessThan(0.1);
    // The row divider slightly scales SVG height; the stroke must still touch the circle.
    expect(Math.abs(geometry.departure!.y - geometry.bottomY), JSON.stringify(geometry)).toBeLessThan(0.5);
    await test.info().attach('Shared-parent bottom-center routing', {
      body: await page.locator('.virtual-commit-rows').screenshot({
        path: test.info().outputPath('orthogonal-shared-parent.png'),
      }), contentType: 'image/png',
    });
  });

  test(`keeps converging incoming lanes stacked at the pinned avatar (${compact ? 'compact' : 'expanded'})`, async ({ page }) => {
    await page.goto('/');
    await expect(page.locator('.author-node').first()).toBeVisible();
    await page.evaluate(compact => {
      const app = (window as any).ng.getComponent(document.querySelector('gk-app'));
      const repo = app.git.repository();
      const template = repo.commits[0];
      const topology: Array<[string, string[]]> = [
        ['fork', ['parent', 'target', 'source', 'other']],
        ['source', ['target']],
        ['target', ['parent']],
        ['other', ['base']],
        ['parent', ['base']],
        ['base', []],
      ];
      const commits = topology.map(([oid, parents]) => ({
        ...template, oid, parents, subject: oid, decorations: [],
      }));
      app.hiddenBranches.set([]);
      app.soloBranches.set([]);
      app.smartBranchVisibility.set(false);
      app.pinnedBranch.set('pinned');
      app.git.repositories.update((items: any[]) => items.map(item => item.id === repo.id ? {
        ...item, commits, headOid: 'target', worktrees: [], stashes: [],
        branches: [{ ...repo.branches[0], name: 'pinned', fullName: 'refs/heads/pinned',
          oid: 'target', current: true, remote: false }],
        status: { ...repo.status, branch: 'pinned', staged: 0, unstaged: 0, entries: [] },
      } : item));
      app.setCompactGraphColumn(compact);
      app.graphColumnWidth.set(240);
    }, compact);
    const row = page.locator('[data-commit-oid="target"]');
    await expect(row).toBeVisible();
    const incoming: { from: number; trackY: number; attachmentY: number; radiusError: number; visible: boolean }[] =
      await row.evaluate(element => {
        const app = (window as any).ng.getComponent(document.querySelector('gk-app'));
        const graphRow = app.graphRows().find((candidate: any) => candidate.commit.oid === 'target');
        const node = element.querySelector('.author-node')!.getBoundingClientRect();
        const paths = element.querySelectorAll<SVGPathElement>('.graph-edges path');
        const laneGap = app.compactGraphColumn() ? 32 : 40;
        const radius = app.compactGraphColumn() ? 10 : 12;
        const probeX = graphRow.nodeOffset + radius + (laneGap - radius) / 2;
        return graphRow.segments.flatMap((segment: any, index: number) => {
          if (!segment.parentNodeRadius || segment.x1 === segment.x2) return [];
          const path = paths[index];
          const trackY = segment.horizontalTrack?.y;
          if (trackY === undefined) throw new Error('Incoming edge was not assigned a track');
          const probe = new DOMPoint(probeX, trackY).matrixTransform(path.getScreenCTM()!);
          const point = path.getPointAtLength(path.getTotalLength());
          const attachment = new DOMPoint(point.x, point.y).matrixTransform(path.getScreenCTM()!);
          return [{
            from: segment.x1, trackY: probe.y, attachmentY: attachment.y,
            radiusError: Math.abs(Math.hypot(attachment.x - (node.x + node.width / 2),
              attachment.y - (node.y + node.height / 2)) - node.width / 2),
            visible: document.elementFromPoint(probe.x, probe.y) === path,
          }];
        });
      });
    expect(incoming).toHaveLength(2);
    incoming.sort((a, b) => a.from - b.from);
    expect(incoming[0].trackY).toBeLessThan(incoming[1].trackY);
    for (const edge of incoming) {
      expect(edge.visible, JSON.stringify(incoming)).toBe(true);
      expect(Math.abs(edge.trackY - edge.attachmentY)).toBeLessThan(0.1);
      expect(edge.radiusError).toBeLessThan(0.5);
    }
    await test.info().attach('Stacked incoming lanes', {
      body: await row.locator('.graph-cell').screenshot({
        path: test.info().outputPath(`stacked-incoming-${compact ? 'compact' : 'expanded'}.png`),
      }), contentType: 'image/png',
    });
  });

  for (const direction of ['right-to-left', 'left-to-right'] as const) {
    for (const edgeCount of [2, 3, 14]) {
      test(`keeps ${edgeCount} overlapping graph edges visible on separate tracks (${direction}, ${compact ? 'compact' : 'expanded'})`, async ({ page }) => {
        if (edgeCount === 14) await page.setViewportSize({ width: 1920, height: 900 });
        await page.goto('/');
        await expect(page.locator('.author-node').first()).toBeVisible();
        await page.evaluate(({ compact, direction, edgeCount }) => {
          const app = (window as any).ng.getComponent(document.querySelector('gk-app'));
          const repo = app.git.repository();
          const template = repo.commits[0];
          const parents = Array.from({ length: edgeCount - 1 }, (_, index) => `parent-${index}`);
          const forkParents = direction === 'left-to-right'
            ? ['merge', 'filler', 'source', ...parents]
            : [...parents, 'source', 'filler', 'merge'];
          const topology: Array<[string, string[]]> = [
            ['fork', forkParents],
            ['source', ['merge']],
            ['merge', parents],
            ['filler', ['base']],
            ...parents.map((parent): [string, string[]] => [parent, ['base']]),
            ['base', []],
          ];
          const commits = topology.map(([oid, commitParents]) => ({
            ...template, oid, parents: commitParents, subject: oid, decorations: [],
          }));
          app.hiddenBranches.set([]);
          app.soloBranches.set([]);
          app.smartBranchVisibility.set(false);
          app.pinnedBranch.set(null);
          app.git.repositories.update((items: any[]) => items.map(item => item.id === repo.id ? {
            ...item, commits, worktrees: [], stashes: [], branches: [],
          } : item));
          app.setCompactGraphColumn(compact);
          app.graphColumnWidth.set(Math.max(240, (forkParents.length + 1) * 40));
        }, { compact, direction, edgeCount });
        const row = page.locator('[data-commit-oid="merge"]');
        await expect(row).toBeVisible();
        const geometry: {
          tracks: {
            y: number; stroke: string; width: number; visible: boolean;
            attachmentY: number; radiusError: number; outgoing: boolean; distance: number; hasBoundaryCap: boolean;
            mergeTarget: boolean; arrowStroke: string | null; arrowWidth: number | null;
          }[];
          join: { sourceX: number; parentX: number; gap: number; sourceWidth: number; parentWidth: number };
        } = await row.evaluate((element, direction) => {
          const app = (window as any).ng.getComponent(document.querySelector('gk-app'));
          const rows = app.graphRows();
          const graphRow = rows.find((candidate: any) => candidate.commit.oid === 'merge');
          const incomingIndex = graphRow.segments.findIndex((segment: any) => segment.nodeConnection?.part === 'parent');
          if (incomingIndex < 0) throw new Error('Missing incoming adjacent-parent connection');
          const incoming = graphRow.segments[incomingIndex];
          const laneGap = app.compactGraphColumn() ? 32 : 40;
          const probeX = incoming.x1 + (direction === 'left-to-right' ? -laneGap / 2 : laneGap / 2);
          const paths = element.querySelectorAll<SVGPathElement>('.graph-edges path');
          const node = element.querySelector('.author-node')!.getBoundingClientRect();
          const tracks = graphRow.segments.flatMap((segment: any, index: number) => {
            if (segment.nodeConnection?.part !== 'parent'
              && !(segment.sourceNodeRadius && segment.x1 !== segment.x2)) return [];
            const path = paths[index];
            const tokens = (path.getAttribute('d') ?? '').match(/[A-Za-z]|-?\d+(?:\.\d+)?/g) ?? [];
            let x = 0, y = 0, trackY: number | undefined;
            while (tokens.length) {
              const command = tokens.shift();
              if (command === 'M') { x = Number(tokens.shift()); y = Number(tokens.shift()); }
              else if (command === 'V') y = Number(tokens.shift());
              else if (command === 'H') {
                const endX = Number(tokens.shift());
                if (probeX > Math.min(x, endX) && probeX < Math.max(x, endX)) trackY = y;
                x = endX;
              } else if (command === 'A') {
                const arc = tokens.splice(0, 7).map(Number);
                x = arc[5]; y = arc[6];
              } else throw new Error(`Unexpected path command ${command}`);
            }
            if (trackY === undefined) throw new Error(`No horizontal edge at ${probeX}: ${path.getAttribute('d')}`);
            const point = new DOMPoint(probeX, trackY).matrixTransform(path.getScreenCTM()!);
            const outgoing = !!segment.sourceNodeRadius;
            const attachment = path.getPointAtLength(outgoing ? 0 : path.getTotalLength());
            const attachmentPoint = new DOMPoint(attachment.x, attachment.y).matrixTransform(path.getScreenCTM()!);
            const arrow = path.nextElementSibling?.classList.contains('graph-merge-arrow')
              ? path.nextElementSibling : null;
            return [{
              y: point.y,
              stroke: getComputedStyle(path).stroke,
              width: parseFloat(getComputedStyle(path).strokeWidth),
              visible: document.elementFromPoint(point.x, point.y) === path,
              attachmentY: attachmentPoint.y,
              radiusError: Math.abs(Math.hypot(attachmentPoint.x - (node.x + node.width / 2),
                attachmentPoint.y - (node.y + node.height / 2)) - node.width / 2 - (segment.mergeTarget ? 2 : 0)),
              outgoing,
              distance: Math.abs(segment.x2 - segment.x1),
              mergeTarget: !!segment.mergeTarget,
              arrowStroke: arrow ? getComputedStyle(arrow).stroke : null,
              arrowWidth: arrow ? parseFloat(getComputedStyle(arrow).strokeWidth) : null,
              hasBoundaryCap: !!path.ownerSVGElement!.querySelector(
                `.graph-edge-cap[cx="${outgoing ? segment.x2 : segment.x1}"][cy="${outgoing ? 40 : 0}"]`),
            }];
          });
          const sourceRow = rows.find((candidate: any) => candidate.commit.oid === 'source');
          const sourceIndex = sourceRow.segments.findIndex((segment: any) => segment.nodeConnection?.part === 'source');
          if (sourceIndex < 0) throw new Error('Missing source adjacent-parent connection');
          const sourceElement = document.querySelector('[data-commit-oid="source"]')!;
          const sourcePath = sourceElement.querySelectorAll<SVGPathElement>('.graph-edges path')[sourceIndex];
          const parentPath = paths[incomingIndex];
          const toScreen = (path: SVGPathElement, atEnd: boolean) => {
            const point = path.getPointAtLength(atEnd ? path.getTotalLength() : 0);
            return new DOMPoint(point.x, point.y).matrixTransform(path.getScreenCTM()!);
          };
          const sourceEnd = toScreen(sourcePath, true), parentStart = toScreen(parentPath, false);
          return {
            tracks,
            join: {
              sourceX: sourceEnd.x, parentX: parentStart.x, gap: parentStart.y - sourceEnd.y,
              sourceWidth: parseFloat(getComputedStyle(sourcePath).strokeWidth),
              parentWidth: parseFloat(getComputedStyle(parentPath).strokeWidth),
            },
          };
        }, direction);
        const { tracks, join } = geometry;
        expect(tracks).toHaveLength(edgeCount);
        expect(new Set(tracks.map(track => track.stroke)).size).toBe(Math.min(edgeCount, 12));
        expect(tracks.every(track => track.visible), JSON.stringify(tracks)).toBe(true);
        const ordered = [...tracks].sort((a, b) => a.y - b.y);
        for (let index = 1; index < ordered.length; index++) {
          expect(ordered[index].y - ordered[index - 1].y, JSON.stringify(tracks))
            .toBeGreaterThan(Math.max(ordered[index].width, ordered[index - 1].width));
        }
        for (const track of tracks) {
          expect(Math.abs(track.y - track.attachmentY), JSON.stringify(track)).toBeLessThan(0.1);
          expect(track.radiusError, JSON.stringify(track)).toBeLessThan(0.5);
          if (track.mergeTarget) {
            expect(track.arrowStroke).toBe(track.stroke);
            expect(track.arrowWidth).toBeCloseTo(track.width, 4);
          } else {
            expect(track.arrowStroke).toBeNull();
          }
          if (track.width < 2) expect(track.hasBoundaryCap, JSON.stringify(track)).toBe(true);
        }
        const outgoing = tracks.filter(track => track.outgoing).sort((a, b) => a.distance - b.distance);
        for (let index = 1; index < outgoing.length; index++) {
          expect(outgoing[index - 1].y, JSON.stringify(outgoing)).toBeGreaterThan(outgoing[index].y);
        }
        expect(Math.abs(join.sourceX - join.parentX)).toBeLessThan(0.1);
        expect(join.gap).toBeGreaterThanOrEqual(0);
        expect(join.gap).toBeLessThanOrEqual((join.sourceWidth + join.parentWidth) / 2);
        await test.info().attach('Separated graph tracks', {
          body: await row.locator('.graph-cell').screenshot({
            path: test.info().outputPath(`stacked-${edgeCount}-${direction}-${compact ? 'compact' : 'expanded'}.png`),
          }), contentType: 'image/png',
        });
      });
    }

    test(`connects adjacent avatars from the source bottom center (${direction}, ${compact ? 'compact' : 'expanded'})`, async ({ page }) => {
      await page.goto('/');
      await expect(page.locator('.author-node').first()).toBeVisible();
      await page.evaluate(({ compact, direction }) => {
        const app = (window as any).ng.getComponent(document.querySelector('gk-app'));
        const repo = app.git.repository();
        const template = repo.commits[0];
        const topology: Array<[string, string[]]> = direction === 'right-to-left'
          ? [['tip', ['parent']], ['source', ['parent']], ['parent', []]]
          : [['merge', ['source', 'other']], ['tip', ['parent']], ['source', ['parent']],
            ['parent', []], ['other', []]];
        const commits = topology.map(([oid, parents]) => ({ ...template, oid, parents,
          subject: oid, decorations: [] }));
        app.hiddenBranches.set([]);
        app.soloBranches.set([]);
        app.smartBranchVisibility.set(false);
        app.pinnedBranch.set(null);
        app.git.repositories.update((items: any[]) => items.map(item => item.id === repo.id ? {
          ...item, commits, worktrees: [], stashes: [], branches: [],
        } : item));
        app.setCompactGraphColumn(compact);
        app.graphColumnWidth.set(240);
      }, { compact, direction });
      await expect(page.locator('[data-commit-oid="source"]')).toBeVisible();
      await expect(page.locator('[data-commit-oid="parent"]')).toBeVisible();
      const geometry = await page.evaluate(() => {
        const app = (window as any).ng.getComponent(document.querySelector('gk-app'));
        const rows = app.graphRows();
        const read = (oid: string, part: 'source' | 'parent') => {
          const row = rows.find((candidate: any) => candidate.commit.oid === oid);
          const index = row.segments.findIndex((segment: any) => segment.nodeConnection?.part === part);
          if (index < 0) throw new Error(`Missing ${part} connection for ${oid}`);
          const element = document.querySelector(`[data-commit-oid="${oid}"]`)!;
          const node = element.querySelector('.author-node')!.getBoundingClientRect();
          const path = element.querySelectorAll<SVGPathElement>('.graph-edges path')[index];
          const matrix = path.getScreenCTM()!;
          const screenPoint = (length: number) => {
            const point = path.getPointAtLength(length);
            const screen = new DOMPoint(point.x, point.y).matrixTransform(matrix);
            return { x: screen.x, y: screen.y };
          };
          return {
            node: { left: node.left, right: node.right, centerX: node.x + node.width / 2,
              centerY: node.y + node.height / 2, bottom: node.bottom },
            segment: row.segments[index], start: screenPoint(0), end: screenPoint(path.getTotalLength()),
            strokeWidth: parseFloat(getComputedStyle(path).strokeWidth),
            linecap: getComputedStyle(path).strokeLinecap,
          };
        };
        return { source: read('source', 'source'), parent: read('parent', 'parent') };
      });
      const { source, parent } = geometry;
      expect(source.node.centerY).toBeLessThan(parent.node.centerY);
      const sourceIsLeft = source.segment.nodeConnection.sourceOffset < source.segment.nodeConnection.parentOffset;
      expect(sourceIsLeft).toBe(direction === 'left-to-right');
      expect(source.segment.x2).toBe(parent.segment.x1);
      expect(Math.abs(source.start.x - source.node.centerX)).toBeLessThan(0.1);
      expect(Math.abs(source.start.y - source.node.bottom)).toBeLessThan(source.strokeWidth / 2);
      expect(Math.abs(source.end.x - source.start.x)).toBeLessThan(0.1);
      expect(Math.abs(source.end.x - parent.start.x)).toBeLessThan(0.1);
      expect([source.linecap, parent.linecap]).toEqual(['round', 'round']);
      expect(parent.start.y - source.end.y).toBeGreaterThanOrEqual(0);
      expect(parent.start.y - source.end.y).toBeLessThanOrEqual((source.strokeWidth + parent.strokeWidth) / 2);
      expect(Math.abs(parent.end.x - (sourceIsLeft ? parent.node.left : parent.node.right))).toBeLessThan(0.1);
      expect(Math.abs(parent.end.y - parent.node.centerY)).toBeLessThan(0.1);
    });
  }

  test(`connects an adjacent merge arrow without disturbing its continuing lane (${compact ? 'compact' : 'expanded'})`, async ({ page }) => {
    await page.goto('/');
    await expect(page.locator('.author-node').first()).toBeVisible();
    await page.evaluate((compact) => {
      const app = (window as any).ng.getComponent(document.querySelector('gk-app'));
      const repo = app.git.repository();
      const template = repo.commits[0];
      const topology: Array<[string, string[]]> = [
        ['merge', ['base', 'feature']], ['feature', ['base']], ['base', []],
      ];
      const commits = topology.map(([oid, parents]) => ({ ...template, oid, parents,
        subject: oid, decorations: [] }));
      app.hiddenBranches.set([]);
      app.soloBranches.set([]);
      app.smartBranchVisibility.set(false);
      app.pinnedBranch.set(null);
      app.git.repositories.update((items: any[]) => items.map(item => item.id === repo.id ? {
        ...item, commits, worktrees: [], stashes: [], branches: [],
      } : item));
      app.setCompactGraphColumn(compact);
      app.graphColumnWidth.set(240);
    }, compact);
    await expect(page.locator('[data-commit-oid="feature"]')).toBeVisible();
    const geometry = await page.evaluate(() => {
      const app = (window as any).ng.getComponent(document.querySelector('gk-app'));
      const rows = app.graphRows();
      return ['merge', 'feature'].map((oid) => {
        const row = rows.find((candidate: any) => candidate.commit.oid === oid);
        const element = document.querySelector(`[data-commit-oid="${oid}"]`)!;
        const paths = [...element.querySelectorAll<SVGPathElement>('.graph-edges path')];
        const node = element.querySelector('.author-node')!.getBoundingClientRect();
        const lines: {
          part?: 'source' | 'parent';
          mergeTarget: boolean;
          start: { x: number; y: number };
          end: { x: number; y: number };
          strokeWidth: number;
          arrow: { tip: { x: number; y: number }; tail: { x: number; y: number } } | null;
        }[] = row.segments.map((segment: any, index: number) => {
          const path = paths[index];
          const matrix = path.getScreenCTM()!;
          const at = (length: number) => {
            const point = new DOMPoint(path.getPointAtLength(length).x, path.getPointAtLength(length).y)
              .matrixTransform(matrix);
            return { x: point.x, y: point.y };
          };
          const arrow = path.nextElementSibling?.classList.contains('graph-merge-arrow')
            ? path.nextElementSibling as SVGPolylineElement : null;
          const arrowPoint = (index: number) => {
            const point = arrow!.points.getItem(index).matrixTransform(matrix);
            return { x: point.x, y: point.y };
          };
          return {
            part: segment.nodeConnection?.part, mergeTarget: !!segment.mergeTarget,
            start: at(0), end: at(path.getTotalLength()),
            strokeWidth: parseFloat(getComputedStyle(path).strokeWidth),
            arrow: arrow ? { tip: arrowPoint(1), tail: arrowPoint(0) } : null,
          };
        });
        return { node: { centerX: node.x + node.width / 2, centerY: node.y + node.height / 2,
          radius: node.width / 2, bottom: node.bottom }, lines };
      });
    });
    const [merge, feature] = geometry;
    const lane = merge.lines.find(line => !line.part && !line.mergeTarget)!;
    const source = merge.lines.find(line => line.mergeTarget)!;
    const continuing = feature.lines.find(line => !line.part
      && Math.abs(line.start.x - merge.node.centerX) < 0.1 && line.end.y > feature.node.bottom)!;
    const incoming = feature.lines.find(line => !line.part
      && Math.abs(line.start.x - feature.node.centerX) < 0.1 && line.end.y <= feature.node.centerY + 0.1)!;
    expect(continuing).toBeTruthy();
    expect(incoming).toBeTruthy();
    expect(feature.lines).toHaveLength(3);
    // The first-parent lane remains centered and the merge link continues into the feature row.
    expect(Math.abs(lane.end.x - merge.node.centerX)).toBeLessThan(0.1);
    expect(Math.abs(continuing.start.x - merge.node.centerX)).toBeLessThan(0.1);
    expect(Math.abs(source.end.x - incoming.start.x)).toBeLessThan(0.1);
    expect(incoming.start.y - source.end.y).toBeGreaterThanOrEqual(0);
    expect(incoming.start.y - source.end.y).toBeLessThanOrEqual((source.strokeWidth + incoming.strokeWidth) / 2);
    expect(Math.abs(Math.hypot(source.start.x - merge.node.centerX, source.start.y - merge.node.centerY)
      - merge.node.radius - 2)).toBeLessThan(0.1);
    expect(source.arrow).not.toBeNull();
    expect(Math.abs(source.arrow!.tip.x - source.start.x)).toBeLessThan(0.1);
    expect(Math.abs(source.arrow!.tip.y - source.start.y)).toBeLessThan(0.1);
    expect(source.arrow!.tail.x).toBeGreaterThan(source.arrow!.tip.x);
    await test.info().attach('Merge arrow beside continuing lane', {
      body: await page.locator('.virtual-commit-rows').screenshot({
        path: test.info().outputPath(`merge-arrow-beside-lane-${compact ? 'compact' : 'expanded'}.png`),
      }), contentType: 'image/png',
    });
  });

  test(`aligns each avatar connection with its assigned side position (${compact ? 'compact' : 'expanded'})`, async ({ page }) => {
    await page.goto('/?unmerged-branch-preview');
    await expect(page.locator('.author-node').first()).toBeVisible();
    await page.evaluate(compact => {
      const app = (window as any).ng.getComponent(document.querySelector('gk-app'));
      app.setCompactGraphColumn(compact);
    }, compact);
    const attachments = await page.evaluate(() => {
      const app = (window as any).ng.getComponent(document.querySelector('gk-app'));
      return app.graphRows().flatMap((row: any) => {
        const element = document.querySelector(`[data-commit-oid="${row.commit.oid}"]`);
        const node = element?.querySelector('.author-node')?.getBoundingClientRect();
        if (!element || !node) return [];
        const paths = element.querySelectorAll('.graph-edges path');
        const edges = row.segments.flatMap((segment: any, index: number) => {
          if (segment.x1 === segment.x2 || (!segment.sourceNodeRadius && !segment.parentNodeRadius && !segment.nodeConnection)) return [];
          const path = paths[index] as SVGPathElement;
          const source = segment.sourceNodeRadius || segment.nodeConnection?.part === 'source';
          const length = source ? 0 : path.getTotalLength();
          const point = path.getPointAtLength(length);
          const screen = new DOMPoint(point.x, point.y).matrixTransform(path.getScreenCTM()!);
          const right = source ? segment.x2 > segment.x1 : segment.x1 > segment.x2;
          const verticalOffset = (segment.horizontalTrack?.y ?? 20) - 20;
          const radius = node.width / 2;
          const connectionRadius = radius + (segment.mergeTarget ? 2 : 0);
          const sideX = Math.sqrt(Math.max(0, connectionRadius * connectionRadius - verticalOffset * verticalOffset));
          const scaleY = path.ownerSVGElement!.getBoundingClientRect().height / 40;
          return [{ oid: row.commit.oid, x: screen.x, y: screen.y,
            expectedX: segment.nodeConnection?.part === 'source' ? node.x + node.width / 2
              : node.x + radius + (right ? sideX : -sideX),
            expectedY: segment.nodeConnection?.part === 'source' ? node.bottom
              : node.y + node.height / 2 + verticalOffset * scaleY }];
        });
        const connector = element.querySelector('.ref-connector')?.getBoundingClientRect();
        return connector ? [...edges, { oid: row.commit.oid, x: node.left,
          expectedX: node.left, y: connector.y + connector.height / 2,
          expectedY: node.y + node.height / 2 }] : edges;
      });
    });
    expect(attachments.length).toBeGreaterThan(0);
    for (const attachment of attachments) {
      expect(Math.abs(attachment.x - attachment.expectedX), JSON.stringify(attachment)).toBeLessThan(0.1);
      expect(Math.abs(attachment.y - attachment.expectedY), JSON.stringify(attachment)).toBeLessThan(0.1);
    }
  });

  test(`joins a lane relocated by a pinned branch at the avatar side (${compact ? 'compact' : 'expanded'})`, async ({ page }) => {
    await page.goto('/');
    await expect(page.locator('.author-node').first()).toBeVisible();
    const oid = 'c'.repeat(40);
    await page.evaluate(({ compact, oid }) => {
      const app = (window as any).ng.getComponent(document.querySelector('gk-app'));
      const repo = app.git.repository();
      const [merge, other, base] = ['a', 'b', 'd'].map(letter => letter.repeat(40));
      const template = repo.commits[0];
      const commits = [
        { ...template, oid: merge, parents: [other, oid], decorations: [], subject: 'Merge' },
        { ...template, oid: other, parents: [base], decorations: [], subject: 'Other lane' },
        { ...template, oid, parents: [base], decorations: ['main'], subject: 'Pinned lane' },
        { ...template, oid: base, parents: [], decorations: [], subject: 'Base' },
      ];
      app.hiddenBranches.set([]);
      app.soloBranches.set([]);
      app.smartBranchVisibility.set(false);
      app.pinnedBranch.set('main');
      app.git.repositories.update((items: any[]) => items.map(item => item.id === repo.id ? {
        ...item, commits, headOid: oid, worktrees: [], stashes: [],
        branches: [{ ...repo.branches[0], name: 'main', fullName: 'refs/heads/main', oid, current: true, remote: false }],
        status: { ...repo.status, branch: 'main', staged: 0, unstaged: 0, entries: [] },
      } : item));
      app.setCompactGraphColumn(compact);
    }, { compact, oid });
    const row = page.locator(`[data-commit-oid="${oid}"]`);
    await expect(row).toBeVisible();
    const attachment = await row.evaluate(element => {
      const node = element.querySelector('.author-node')!.getBoundingClientRect();
      const path = element.querySelector('.graph-edges path') as SVGPathElement;
      const point = path.getPointAtLength(path.getTotalLength());
      const screen = new DOMPoint(point.x, point.y).matrixTransform(path.getScreenCTM()!);
      return { d: path.getAttribute('d'), x: screen.x, y: screen.y,
        expectedX: node.right, expectedY: node.y + node.height / 2 };
    });
    expect(attachment.d).toMatch(/ A 10 10 0 0 [01] /);
    expect(Math.abs(attachment.x - attachment.expectedX), JSON.stringify(attachment)).toBeLessThan(0.1);
    expect(Math.abs(attachment.y - attachment.expectedY), JSON.stringify(attachment)).toBeLessThan(0.1);
    await test.info().attach('Pinned branch side attachment', {
      body: await page.locator('.virtual-commit-rows').screenshot(), contentType: 'image/png',
    });
  });
}

test('keeps commit graph geometry when only a dirty worktree file count changes', async ({ page }) => {
  await page.goto('/');
  await expect(page.locator('.commit-row[data-commit-oid]').first()).toBeVisible();
  const result = await page.evaluate(() => {
    const app = (window as any).ng.getComponent(document.querySelector('gk-app'));
    const repository = app.git.repository();
    const [tip, other] = repository.commits;
    const current = { ...repository.worktrees.find((worktree: any) => worktree.current), oid: tip.oid, branch: null };
    const update = (oid: string, changes: number) => app.git.repositories.update((items: any[]) =>
      items.map(item => item.id === repository.id ? { ...item, worktrees: [{ ...current, oid, changes }] } : item));
    update(tip.oid, 1);
    const before = app.graphRows();
    update(tip.oid, 2);
    const identityPreserved = before === app.graphRows();
    const visibleCount = app.worktreeWipRows()[0].worktree.changes;
    update(other.oid, 2);
    return { identityPreserved, visibleCount, tipChangeRebuilds: before !== app.graphRows() };
  });
  expect(result).toEqual({ identityPreserved: true, visibleCount: 2, tipChangeRebuilds: true });
});

test('graph shortcuts traverse hidden first parents and refresh connections after history changes', async ({ page }) => {
  await page.goto('/');
  await expect(page.locator('.commit-row[data-commit-oid]').first()).toBeVisible();
  await page.evaluate(() => {
    const app = (window as any).ng.getComponent(document.querySelector('gk-app'));
    const repo = app.git.repository();
    const template = repo.commits[0];
    const commit = (oid: string, parents: string[], hidden = false) => ({
      ...template, oid, parents, subject: oid, decorations: [],
      authorEmail: hidden ? 'other@example.test' : 'shown@example.test',
    });
    const commits = [commit('merge', ['middle', 'side']), commit('middle', ['base'], true),
      commit('side', ['base']), commit('base', [])];
    app.smartBranchVisibility.set(false);
    app.hiddenBranches.set([]);
    app.soloBranches.set([]);
    app.pinnedBranch.set(null);
    app.authorFilter.set('shown@example.test');
    app.git.repositories.update((items: any[]) => items.map(item => item.id === repo.id
      ? { ...item, worktrees: [], branches: [], stashes: [], commits } : item));
    (window as any).__keyboardGraph = { app, repo, commit };
  });
  const row = (oid: string) => page.locator(`.commit-row[data-commit-oid="${oid}"]`);
  const selected = (oid: string) => expect(row(oid)).toHaveAttribute('aria-pressed', 'true');
  await row('merge').click();
  await page.keyboard.press('Shift+J');
  await selected('base');
  await page.keyboard.press('Shift+K');
  await selected('side'); // closer visible child than the hidden first-parent chain
  await row('merge').click();
  await page.keyboard.press('ArrowRight');
  await selected('side');
  await page.keyboard.press('ArrowLeft');
  await selected('base'); // parent wins when both adjacent rows are equally close
  await row('merge').click();
  await page.evaluate(() => {
    const { app, repo, commit } = (window as any).__keyboardGraph;
    const commits = [commit('merge', ['middle', 'added-side']), commit('middle', ['base'], true),
      commit('added-side', ['base']), commit('base', [])];
    app.git.repositories.update((items: any[]) => items.map(item => item.id === repo.id
      ? { ...item, commits } : item));
  });
  await expect(row('added-side')).toBeVisible();
  await page.keyboard.press('ArrowRight');
  await selected('added-side');
});

test('graph range comparisons use visible commit order and skip non-contiguous multi-selection', async ({ page }) => {
  await page.goto('/');
  await expect(page.locator('.commit-row[data-commit-oid]').first()).toBeVisible();
  const oids = await page.evaluate(() => {
    const app = (window as any).ng.getComponent(document.querySelector('gk-app'));
    (window as any).__graphRanges = [];
    app.git.compareCommits = async (before: string, after: string) => {
      (window as any).__graphRanges.push([before, after]);
    };
    return app.visibleGraphRows().slice(0, 5).map((row: any) => row.commit.oid) as string[];
  });
  const row = (index: number) => page.locator(`.commit-row[data-commit-oid="${oids[index]}"]`);
  const comparisons = () => page.evaluate(() => (window as any).__graphRanges);
  await row(4).click();
  await row(0).click({ modifiers: ['Shift'] });
  await expect(page.locator('.commit-row.range-selected')).toHaveCount(5);
  expect(await comparisons()).toEqual([[oids[4], oids[0]]]);
  await row(4).click();
  await row(0).click({ modifiers: ['Control'] });
  expect(await comparisons()).toEqual([[oids[4], oids[0]], [oids[4], oids[0]]]);
  await row(2).click({ modifiers: ['Control'] });
  await expect(page.locator('.commit-row.range-selected')).toHaveCount(3);
  expect(await comparisons()).toEqual([[oids[4], oids[0]], [oids[4], oids[0]]]);
});

test('large selected and searched ranges keep bounded markers and selected row semantics', async ({ page }) => {
  await page.goto('/');
  await expect(page.locator('.commit-row[data-commit-oid]').first()).toBeVisible();
  await page.evaluate(() => {
    const app = (window as any).ng.getComponent(document.querySelector('gk-app'));
    const repo = app.git.repository();
    const template = repo.commits[0];
    const commits = Array.from({ length: 240 }, (_, index) => ({
      ...template, oid: 'marker-' + index, subject: 'marker match ' + index,
      parents: index === 239 ? [] : ['marker-' + (index + 1)], decorations: [],
    }));
    app.smartBranchVisibility.set(false);
    app.hiddenBranches.set([]);
    app.soloBranches.set([]);
    app.pinnedBranch.set(null);
    app.git.repositories.update((items: any[]) => items.map(item => item.id === repo.id
      ? { ...item, commits, branches: [], stashes: [], worktrees: [] } : item));
    app.changesOpen.set(false);
    app.commitFilter.set('marker match');
    app.selectedCommit.set(commits[0].oid);
    app.selectedCommits.set(commits.map(commit => commit.oid));
  });
  const markers = page.getByRole('navigation', { name: 'Commit graph scroll markers' });
  for (const kind of ['Selected', 'Search']) {
    await expect(markers.getByRole('button', { name: new RegExp('^' + kind + ' · marker match ') })).toHaveCount(80);
    for (const index of [0, 239]) {
      await expect(markers.getByRole('button', { name: `${kind} · marker match ${index}`, exact: true })).toHaveCount(1);
    }
  }
  const first = page.locator('.commit-row[data-commit-oid="marker-0"]');
  await expect(first).toHaveAttribute('aria-pressed', 'true');
  await expect(first).toHaveClass(/range-selected/);
  await first.press('End');
  const last = page.locator('.commit-row[data-commit-oid="marker-239"]');
  await expect(last).toBeFocused();
  await expect(last).toHaveAttribute('aria-pressed', 'true');
  await expect(last).not.toHaveClass(/range-selected/);
});

test('multi-commit context actions keep cherry-pick and revert in opposite graph order', async ({ page }) => {
  await page.goto('/');
  await expect(page.locator('.commit-row[data-commit-oid]').first()).toBeVisible();
  const oids = await page.evaluate(() => {
    const app = (window as any).ng.getComponent(document.querySelector('gk-app'));
    return app.visibleGraphRows().slice(0, 5).map((row: any) => row.commit.oid) as string[];
  });
  const row = (index: number) => page.locator(`.commit-row[data-commit-oid="${oids[index]}"]`);
  const pick = page.getByRole('menuitem', { name: 'Cherry-pick 3 commits' });
  const revert = page.getByRole('menuitem', { name: 'Revert 3 commits' });
  const pendingOids = () => page.evaluate(() => {
    const app = (window as any).ng.getComponent(document.querySelector('gk-app'));
    return app.pendingHistoryAction()?.oids;
  });
  await row(2).click();
  await row(0).click({ modifiers: ['Control'] });
  await row(4).click({ modifiers: ['Control'] });
  await row(2).click({ button: 'right' });
  await pick.click();
  expect(await pendingOids()).toEqual([oids[4], oids[2], oids[0]]);
  await page.keyboard.press('Escape');
  await expect.poll(pendingOids).toBeUndefined();
  await row(2).click({ button: 'right' });
  await revert.click();
  expect(await pendingOids()).toEqual([oids[0], oids[2], oids[4]]);
});

test('refreshes hovered ancestry when another history page resolves a parent', async ({ page }) => {
  await page.goto('/');
  await expect(page.locator('.commit-row[data-commit-oid]').first()).toBeVisible();
  await page.evaluate(() => {
    const app = (window as any).ng.getComponent(document.querySelector('gk-app'));
    const repo = app.git.repository();
    const template = repo.commits[0];
    const commits = [
      { ...template, oid: 'hover-child', subject: 'Hover child', parents: ['hover-parent'], decorations: [] },
      { ...template, oid: 'hover-other', subject: 'Hover unrelated', parents: [], decorations: [] },
    ];
    app.smartBranchVisibility.set(false);
    app.hiddenBranches.set([]);
    app.soloBranches.set([]);
    app.pinnedBranch.set(null);
    app.git.repositories.update((items: any[]) => items.map(item => item.id === repo.id
      ? { ...item, commits, branches: [], stashes: [], worktrees: [] } : item));
  });
  const row = (oid: string) => page.locator(`.commit-row[data-commit-oid="${oid}"]`);
  await row('hover-child').hover();
  await expect(row('hover-child')).toHaveClass(/branch-highlighted/);
  await expect(row('hover-other')).toHaveClass(/branch-dimmed/);
  await page.evaluate(() => {
    const app = (window as any).ng.getComponent(document.querySelector('gk-app'));
    const repo = app.git.repository();
    const parent = { ...repo.commits[0], oid: 'hover-parent', subject: 'Hover parent', parents: ['hover-root'] };
    const root = { ...parent, oid: 'hover-root', subject: 'Hover root', parents: [] };
    app.git.repositories.update((items: any[]) => items.map(item => item.id === repo.id
      ? { ...item, commits: [...item.commits, parent, root] } : item));
  });
  await expect(row('hover-parent')).toHaveClass(/branch-highlighted/);
  await expect(row('hover-root')).toHaveClass(/branch-highlighted/);
  await expect(row('hover-other')).toHaveClass(/branch-dimmed/);
});
