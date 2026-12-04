import { bracketMatching, codeFolding, foldEffect, foldedRanges, foldGutter, foldKeymap, HighlightStyle, syntaxHighlighting, unfoldEffect } from '@codemirror/language';
import { json } from '@codemirror/lang-json';
import { search, searchKeymap, setSearchQuery } from '@codemirror/search';
import { EditorState, type StateEffect } from '@codemirror/state';
import { Decoration, EditorView, highlightActiveLine, highlightActiveLineGutter, keymap, lineNumbers, MatchDecorator, ViewPlugin, WidgetType, type ViewUpdate } from '@codemirror/view';
import { tags } from '@lezer/highlight';
import { fieldAt, type JsonDocument, type JsonField, type JsonMode } from './json-preview-document';
import type { FieldChange, JsonSide } from './json-preview-changes';
import type { JsonPlace } from './json-preview-place';

const colors = HighlightStyle.define([
  { tag: tags.propertyName, color: 'var(--teal)' },
  { tag: tags.string, color: 'var(--accent)' },
  { tag: tags.number, color: 'var(--orange)' },
  { tag: tags.bool, color: 'color-mix(in srgb,var(--purple) 60%,var(--text))' },
  { tag: tags.null, color: 'var(--chrome-control-text)', fontStyle: 'italic' },
  { tag: tags.punctuation, color: 'var(--inspector-text)' },
]);

const indentation = new MatchDecorator({ regexp: /^ +/g, decoration: Decoration.mark({ class: 'json-indent' }) });
const guides = ViewPlugin.fromClass(class {
  constructor(view: EditorView) { this.decorations = indentation.createDeco(view); }
  decorations: ReturnType<typeof indentation.createDeco>;
  update(update: ViewUpdate) { this.decorations = indentation.updateDeco(update, this.decorations); }
}, { decorations: plugin => plugin.decorations });

const theme = EditorView.theme({
  '&': { backgroundColor: 'var(--inspector-control)', color: 'var(--text)', fontSize: 'var(--diff-font-size,13px)' },
  '&.cm-focused': { outline: '2px solid var(--focus-ring)', outlineOffset: '-2px' },
  '.cm-scroller': { overflow: 'auto', maxHeight: '54vh', fontFamily: 'var(--font-mono)', lineHeight: '1.65' },
  '.cm-content': { paddingBlock: '8px', caretColor: 'var(--text)' },
  '.cm-gutters': { backgroundColor: 'var(--panel)', color: 'var(--graph-row-muted)', borderRight: '1px solid var(--divider)' },
  '.cm-foldGutter .cm-gutterElement': { paddingInline: '4px', cursor: 'pointer' },
  '.cm-activeLine, .cm-activeLineGutter': { backgroundColor: 'var(--row-hover)' },
  '.cm-foldPlaceholder': { backgroundColor: 'var(--surface-raised)', color: 'var(--inspector-text)', border: '1px solid var(--divider)', borderRadius: '3px', paddingInline: '5px' },
  '.cm-matchingBracket': { outline: '1px solid var(--accent)' },
  '.json-indent': { backgroundImage: 'repeating-linear-gradient(to right,var(--divider) 0 1px,transparent 1px 2ch)' },
  '.cm-panels': { backgroundColor: 'var(--panel)', color: 'var(--text)' },
  '.cm-searchMatch': { backgroundColor: 'color-mix(in srgb,var(--orange) 28%,transparent)' },
  '.json-changed, .json-added, .json-removed': { borderBottom: '2px solid var(--orange)', backgroundColor: 'color-mix(in srgb,var(--orange) 12%,transparent)' },
  '.json-added': { borderColor: 'var(--accent)' },
  '.json-removed': { borderColor: 'var(--danger)' },
  '.json-error': { textDecoration: 'wavy underline var(--danger)' },
  '.json-eof': { borderInlineStart: '2px solid var(--danger)' },
}, { dark: true });

class ErrorCaret extends WidgetType {
  toDOM(): HTMLElement {
    const caret = document.createElement('span');
    caret.className = 'json-eof';
    caret.textContent = '\u200b';
    return caret;
  }
}

export function changeMarks(changes: FieldChange[], side: JsonSide, mode: JsonMode) {
  const ranges = changes.flatMap(change => {
    // Missing values have a navigation anchor in their parent, not a fake highlight.
    const node = change[side];
    if (!node || (change.kind === 'Added' && side === 'before') || (change.kind === 'Removed' && side === 'after')) return [];
    const { from, value, to } = node[mode];
    return [Decoration.mark({ class: `json-${change.kind.toLowerCase()}`, attributes: { title: change.kind } })
      .range(from, node.type === 'value' ? to : value + 1)];
  });
  return EditorView.decorations.of(Decoration.set(ranges, true));
}

export function revealJson(view: EditorView, from: number, to = from) {
  const effects: StateEffect<unknown>[] = [];
  foldedRanges(view.state).between(from, to, (start, end) => { effects.push(unfoldEffect.of({ from: start, to: end })); });
  effects.push(EditorView.scrollIntoView(from, { y: 'center' }));
  view.dispatch({ selection: { anchor: from, head: to }, effects });
  view.focus();
}

export function foldLevelTwo(view: EditorView, root: JsonField, mode: JsonMode) {
  const effects: StateEffect<unknown>[] = [];
  foldedRanges(view.state).between(0, view.state.doc.length, (from, to) => { effects.push(unfoldEffect.of({ from, to })); });
  for (const child of root.children) for (const branch of child.children) {
    if (branch.children.length) effects.push(foldEffect.of({ from: branch[mode].value + 1, to: branch[mode].to - 1 }));
  }
  view.dispatch({ effects });
}

export function createJsonEditor(parent: HTMLElement, model: JsonDocument, mode: JsonMode, label: string, nonce: string | null,
  place: JsonPlace | undefined, changes: FieldChange[], side: JsonSide, onCursor: (pos: number) => void) {
  const doc = model[mode]!;
  const saved = place?.length === doc.length ? place : undefined;
  const error = model.error;
  const initial = EditorState.create({
    doc, selection: saved?.selection,
    extensions: [
      EditorState.readOnly.of(true),
      EditorView.contentAttributes.of({ 'aria-label': label, 'aria-readonly': 'true', tabindex: '0', inputmode: 'none' }),
      ...(nonce ? [EditorView.cspNonce.of(nonce)] : []),
      json(), syntaxHighlighting(colors), lineNumbers(), foldGutter(), bracketMatching(), guides, changeMarks(changes, side, mode),
      codeFolding({
        preparePlaceholder: (_, range) => {
          if (!model.root) return '…';
          const field = fieldAt(model.root, range.from - 1, mode), count = field.children.length;
          if (field[mode].value !== range.from - 1) return '…';
          return `… ${count} ${field.type === 'array' ? count === 1 ? 'item' : 'items' : count === 1 ? 'property' : 'properties'}`;
        },
        placeholderDOM: (_, open, summary: string) => {
          const button = document.createElement('button');
          button.type = 'button'; button.className = 'cm-foldPlaceholder'; button.textContent = summary;
          button.setAttribute('aria-label', `Unfold ${summary.slice(2)}`); button.onclick = open;
          return button;
        },
      }),
      ...(error ? [EditorView.decorations.of(Decoration.set([error.to > error.from
        ? Decoration.mark({ class: 'json-error' }).range(error.from, error.to)
        : Decoration.widget({ widget: new ErrorCaret() }).range(error.from)]))] : []),
      EditorView.updateListener.of(update => { if (update.selectionSet) onCursor(update.state.selection.main.head); }),
      highlightActiveLine(), highlightActiveLineGutter(), search({ top: true }),
      keymap.of([...foldKeymap, ...searchKeymap]), theme,
    ],
  });
  const state = saved ? initial.update({ effects: [...saved.folds.map(fold => foldEffect.of(fold)), setSearchQuery.of(saved.query)] }).state : initial;
  const view = new EditorView({ parent, state, scrollTo: saved?.scroll });
  if (saved) {
    // Let the virtual viewport measure the restored folds before applying the
    // exact offset. On resize keep CodeMirror's line-based snapshot instead.
    requestAnimationFrame(() => {
      if (view.dom.isConnected && view.scrollDOM.clientWidth === saved.width) view.scrollDOM.scrollTo(saved.left, saved.top);
    });
  }
  onCursor(view.state.selection.main.head);
  return view;
}
