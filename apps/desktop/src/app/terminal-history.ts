import type { TerminalHistory, TerminalHistoryRun } from '@git-khronos/contracts';
import type { ITheme, Terminal } from '@xterm/xterm';
import { terminalTheme } from './terminal-theme';

const MAX_LINES = 500;
const MAX_RUNS = 4_000;
const MAX_TEXT_BYTES = 64_000;
// Include unused screen cells in the work budget, not the storage budget.
const MAX_CELLS = 250_000;
const encoder = new TextEncoder();
const ansi = [
  'black', 'red', 'green', 'yellow', 'blue', 'magenta', 'cyan', 'white',
  'brightBlack', 'brightRed', 'brightGreen', 'brightYellow',
  'brightBlue', 'brightMagenta', 'brightCyan', 'brightWhite',
] as const;
const defaults = terminalTheme('khronos');

function hex(rgb: number): string {
  return '#' + rgb.toString(16).padStart(6, '0');
}

function color(value?: string): string | null {
  return value && /^#[0-9a-f]{6}$/i.test(value) ? value.toLowerCase() : null;
}

function palette(index: number, theme: ITheme): string | null {
  if (index < 16) return color(theme[ansi[index]]) ?? color(defaults[ansi[index]]);
  const override = color(theme.extendedAnsi?.[index - 16]);
  if (override) return override;
  if (index >= 232) return hex((8 + (index - 232) * 10) * 0x010101);
  const levels = [0, 95, 135, 175, 215, 255];
  const cube = index - 16;
  return hex(levels[Math.floor(cube / 36)] * 65536 + levels[Math.floor(cube / 6) % 6] * 256 + levels[cube % 6]);
}

// Keep a contiguous suffix of whole display rows. Never split a grapheme or
// silently skip an oversized row to retrieve older output.
function tail(
  count: number,
  limit: number,
  read: (index: number) => TerminalHistoryRun[] | null,
  truncated = false,
): TerminalHistory {
  const lines: TerminalHistoryRun[][] = [];
  const max = Number.isInteger(limit) ? Math.min(MAX_LINES, Math.max(0, limit)) : 0;
  let bytes = 0;
  let runs = 0;
  for (let i = count - 1; i >= 0; i--) {
    const line = lines.length < max ? read(i) : null;
    if (!line || runs + line.length > MAX_RUNS) return { truncated: true, lines: lines.reverse() };
    runs += line.length;
    for (const run of line) bytes += encoder.encode(run.text).length;
    if (bytes > MAX_TEXT_BYTES) return { truncated: true, lines: lines.reverse() };
    lines.push(line);
  }
  return { truncated, lines: lines.reverse() };
}

/** Never save raw input or terminal bytes. The private tmux client paints its
 * entire display into the active screen, including nested full-screen programs. */
export function captureTerminalHistory(terminal: Terminal, limit: number, live = false): TerminalHistory {
  const buffer = live ? terminal.buffer.active : terminal.buffer.normal;
  const cell = buffer.getNullCell();
  const theme = terminal.options.theme ?? defaults;
  const brightBold = terminal.options.drawBoldTextInBrightColors;
  const colors = new Map<number, string | null>();
  const indexed = (index: number) => {
    if (!colors.has(index)) colors.set(index, palette(index, theme));
    return colors.get(index) ?? null;
  };
  let remaining = MAX_CELLS;
  let end = buffer.length;
  // xterm includes the entire viewport, even if the shell printed a single line.
  while (end > 0) {
    const line = buffer.getLine(end - 1);
    if (!line || line.length > remaining) return { truncated: true, lines: [] };
    remaining -= line.length;
    if (line.translateToString(true)) break;
    end--;
  }
  return tail(end, limit, index => {
    const line = buffer.getLine(index);
    if (!line || line.length > remaining) return null;
    remaining -= line.length;
    const runs: TerminalHistoryRun[] = [];
    let units = 0;
    for (let x = line.length - 1; x >= 0; x--) {
      if (!line.getCell(x, cell) || !cell.getWidth()) continue;
      const hidden = cell.isInvisible();
      const chars = hidden ? '' : cell.getChars();
      if (!chars && !runs.length) continue;
      if (chars.length > MAX_TEXT_BYTES - units) return null;
      const text = chars.replace(/[\x00-\x1f\x7f-\x9f]/g, '') || ' '.repeat(cell.getWidth());
      units += text.length;
      const bold = !!cell.isBold();
      const italic = !!cell.isItalic();
      const underline = !!cell.isUnderline();
      const foreground = cell.getFgColor();
      let fg = cell.isFgRGB() ? hex(foreground) : cell.isFgPalette()
        ? indexed(bold && brightBold && foreground < 8 ? foreground + 8 : foreground) : null;
      let bg = cell.isBgRGB() ? hex(cell.getBgColor()) : cell.isBgPalette() ? indexed(cell.getBgColor()) : null;
      if (cell.isInverse()) [fg, bg] = [bg ?? color(theme.background), fg ?? color(theme.foreground)];
      const last = runs.at(-1);
      if (last && last.bold === bold && last.italic === italic && last.underline === underline
        && last.fg === fg && last.bg === bg) {
        last.text = text + last.text;
      } else {
        if (runs.length === MAX_RUNS) return null;
        runs.push({ text, bold, italic, underline, fg, bg });
      }
    }
    return runs.reverse();
  });
}

/** Only combine with the frozen prior session, never another snapshot of this shell. */
export function mergeTerminalHistory(
  previous: TerminalHistory | null,
  current: TerminalHistory,
  limit: number,
): TerminalHistory {
  const older = current.truncated ? [] : previous?.lines ?? [];
  return tail(older.length + current.lines.length, limit,
    i => i < older.length ? older[i] : current.lines[i - older.length],
    current.truncated || !!previous?.truncated);
}


/** Join successive displays of one tmux pane without repeating a full redraw.
 * This is a sampled view, not a reconstruction of bytes produced while detached. */
export function mergeLiveDisplay(
  previous: TerminalHistory,
  current: TerminalHistory,
  limit: number,
  lastDisplay?: TerminalHistory,
): TerminalHistory {
  if (current.truncated) return mergeTerminalHistory(previous, current, limit);
  if (!current.lines.length) return previous;
  const before = (lastDisplay ?? previous).lines.map(line => JSON.stringify(line));
  const after = current.lines.map(line => JSON.stringify(line));
  // A progress update often changes just the final row. Only a known
  // viewport, not the start of saved history, can establish a stable prefix.
  const shared = Math.min(before.length, after.length);
  let prefix = 0;
  if (lastDisplay && !lastDisplay.truncated) {
    while (prefix < shared && before[prefix] === after[prefix]) prefix++;
  }
  // Scrolling can leave a longer overlap than a stationary redraw.
  let overlap = shared;
  for (; overlap > prefix; overlap--) {
    const start = before.length - overlap;
    if (after[0] !== before[start]) continue;
    let i = 1;
    while (i < overlap && before[start + i] === after[i]) i++;
    if (i === overlap) break;
  }
  return mergeTerminalHistory(previous, { ...current, lines: current.lines.slice(overlap) }, limit);
}
