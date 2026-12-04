import type { FileMediaComparison, FileMediaSide } from '@git-khronos/contracts';
import { jsonPreviewDocument, type JsonDocument, type JsonField } from './json-preview-document';

const documents = new WeakMap<FileMediaSide, JsonDocument>();
export function sideDocument(side: FileMediaSide) {
  let doc = documents.get(side);
  if (!doc) { doc = jsonPreviewDocument(side.jsonText!); documents.set(side, doc); }
  return doc;
}

export type JsonSide = 'before' | 'after';
export interface FieldChange {
  kind: 'Added' | 'Removed' | 'Changed';
  field: JsonField;
  before?: JsonField;
  after?: JsonField;
  detail?: string;
}
export interface JsonChanges { changes: FieldChange[]; notice?: string }
const comparisons = new WeakMap<FileMediaComparison, JsonChanges>();
export function changedJsonFields(pair: FileMediaComparison): JsonChanges {
  const cached = comparisons.get(pair);
  if (cached) return cached;
  const before = pair.before.jsonText == null ? null : sideDocument(pair.before);
  const after = pair.after.jsonText == null ? null : sideDocument(pair.after);
  const changes: FieldChange[] = [];
  let notice: string | undefined;
  const limitNotice = 'Showing the first 1,000 field changes. Use Diff for the complete patch.';
  const visit = (a: JsonField, b: JsonField) => {
    if (changes.length === 1000) { notice = limitNotice; return; }
    let detail: string | undefined;
    if (a.type === b.type) {
      if (a.type === 'object' && !a.ambiguousKeys && !b.ambiguousKeys) {
        const remaining = new Map(a.children.map(c => [c.key, c]));
        for (const child of b.children) {
          if (changes.length === 1000) { notice = limitNotice; return; }
          const old = remaining.get(child.key);
          if (old) { remaining.delete(child.key); visit(old, child); }
          else changes.push({ kind: 'Added', field: child, before: a, after: child });
        }
        for (const old of remaining.values()) {
          if (changes.length === 1000) { notice = limitNotice; return; }
          changes.push({ kind: 'Removed', field: old, before: old, after: b });
        }
        return;
      }
      if (a.type === 'array' && a.children.length === b.children.length) {
        for (let i = 0; i < a.children.length && !notice; i++) visit(a.children[i], b.children[i]);
        return;
      }
      // Keep spelling changes visible; don't round numbers or silently pick
      // the last of several identical object keys.
      if (before!.formatted!.slice(a.formatted.value, a.formatted.to) === after!.formatted!.slice(b.formatted.value, b.formatted.to)) return;
      if (a.type === 'object') detail = 'Duplicate keys; inspect this object in Diff.';
      if (a.type === 'array') detail = `Array length ${a.children.length} → ${b.children.length}; items not paired.`;
      if (a.type === 'value') {
        const excerpt = (doc: JsonDocument, field: JsonField) => {
          const { value, to } = field.original;
          return doc.original.slice(value, Math.min(to, value + 48)) + (to - value > 48 ? '…' : '');
        };
        detail = `${excerpt(before!, a)} → ${excerpt(after!, b)}`;
      }
    }
    changes.push({ kind: 'Changed', field: b, before: a, after: b, detail });
  };
  if (before?.root && after?.root) {
    if (before.formatted !== after.formatted) visit(before.root, after.root);
  } else if (pair.before.state === 'absent' && after?.root) {
    changes.push({ kind: 'Added', field: after.root, after: after.root });
  } else if (pair.after.state === 'absent' && before?.root) {
    changes.push({ kind: 'Removed', field: before.root, before: before.root });
  } else notice = 'Field comparison unavailable. Use Diff to inspect these sides.';
  const result = { changes, notice };
  comparisons.set(pair, result);
  return result;
}
