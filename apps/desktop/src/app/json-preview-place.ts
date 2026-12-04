import { foldedRanges } from '@codemirror/language';
import { getSearchQuery } from '@codemirror/search';
import type { EditorView } from '@codemirror/view';
import type { FileMediaSelection } from './file-media.component';
import type { FileMediaSide } from '@git-khronos/contracts';
import type { JsonMode } from './json-preview-document';
import type { JsonSide } from './json-preview-changes';

function viewport(view: EditorView) {
  return { scroll: view.scrollSnapshot(), top: view.scrollDOM.scrollTop, left: view.scrollDOM.scrollLeft, width: view.scrollDOM.clientWidth };
}
function capturePlace(view: EditorView, position: ReturnType<typeof viewport>) {
  const folds: { from: number; to: number }[] = [];
  foldedRanges(view.state).between(0, view.state.doc.length, (from, to) => { folds.push({ from, to }); });
  return { ...position, length: view.state.doc.length, selection: view.state.selection, folds, query: getSearchQuery(view.state) };
}
export type JsonPlace = ReturnType<typeof capturePlace>;

export function trackPlace(view: EditorView, saved?: JsonPlace): () => JsonPlace {
  let last: ReturnType<typeof viewport> | undefined = saved;
  const record = () => { if (view.dom.isConnected) last = viewport(view); };
  view.scrollDOM.addEventListener('scroll', record, { passive: true });
  return () => {
    view.scrollDOM.removeEventListener('scroll', record);
    // Angular may already have detached this side; its DOM offsets are then zero.
    return capturePlace(view, !view.dom.isConnected && last ? last : viewport(view));
  };
}
interface Places { mode?: JsonMode; original?: JsonPlace; formatted?: JsonPlace }
const history = new Map<string, Places>();
const transient = new WeakMap<FileMediaSide, Places>();

export function jsonPlaces(selection: FileMediaSelection, side: FileMediaSide, position: JsonSide): Places {
  const context = selection.request.context;
  if (context.kind !== 'commit' || !side.oid) {
    const places = transient.get(side) ?? {};
    transient.set(side, places);
    return places;
  }
  const key = JSON.stringify([selection.repoId, context.oid, position, side.path, side.oid]);
  const places = history.get(key) ?? {};
  history.delete(key);
  history.set(key, places);
  if (history.size > 12) history.delete(history.keys().next().value!);
  return places;
}
