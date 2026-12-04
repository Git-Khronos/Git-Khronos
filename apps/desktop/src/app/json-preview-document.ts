import { jsonLanguage } from '@codemirror/lang-json';

export type JsonMode = 'original' | 'formatted';
interface FieldRange { from: number; value: number; to: number }
export interface JsonField {
  key: string;
  parent?: JsonField;
  type: 'object' | 'array' | 'value';
  children: JsonField[];
  duplicate?: boolean;
  ambiguousKeys?: boolean;
  original: FieldRange;
  formatted: FieldRange;
}
export interface JsonDocument {
  original: string;
  formatted: string | null;
  root?: JsonField;
  notice?: string;
  error?: { from: number; to: number; line: number; column: number };
}

function firstError(source: string): JsonDocument['error'] {
  const bom = Number(source.startsWith('\uFEFF'));
  const cursor = jsonLanguage.parser.parse(source.slice(bom)).cursor();
  do {
    if (cursor.type.isError) {
      const from = cursor.from + bom, prefix = source.slice(0, from);
      return { from, to: Math.min(source.length, Math.max(from + 1, cursor.to + bom)),
        line: prefix.split('\n').length, column: from - prefix.lastIndexOf('\n') };
    }
  } while (cursor.next());
  return undefined;
}

// Keep offsets in CodeMirror coordinates (LF), but never normalize source tokens.
// The same bounded walk lays out values and indexes both presentations.
export function jsonPreviewDocument(blob: string): JsonDocument {
  const original = blob.replace(/\r\n?/g, '\n');
  try { JSON.parse(original.replace(/^\uFEFF/, '')); } catch {
    return { original, formatted: null, notice: 'This file is not valid JSON. Showing the original source.', error: firstError(original) };
  }
  let formatted = '', lines = 1, previous = '', root: JsonField | undefined;
  let parent: JsonField | undefined, key: { name: string; raw: number; pretty: number } | undefined;
  let depth = 0;
  for (const match of original.matchAll(/"(?:[^"\\]|\\.)*"|[{}[\],:]|[^\s{}[\],:"]+/g)) {
    const token = match[0], opens = token === '{' || token === '[', closes = token === '}' || token === ']';
    const wasOpen = previous === '{' || previous === '[';
    if (closes) depth--;
    if ((closes && !wasOpen) || (!closes && (wasOpen || previous === ','))) {
      formatted += '\n' + '  '.repeat(depth);
      lines++;
    } else if (previous === ':') formatted += ' ';
    const pretty = formatted.length, raw = match.index;
    formatted += token;
    if (closes && parent) {
      parent.original.to = raw + 1;
      parent.formatted.to = pretty + 1;
      if (parent.type === 'object' && parent.children.length > 1) {
        const seen = new Map<string, JsonField>();
        for (const child of parent.children) {
          const other = seen.get(child.key);
          if (other) { child.duplicate = other.duplicate = parent.ambiguousKeys = true; }
          else seen.set(child.key, child);
        }
      }
      parent = parent.parent;
    } else if (parent?.type === 'object' && (previous === '{' || previous === ',')) {
      key = { name: JSON.parse(token) as string, raw, pretty };
    } else if (token !== ':' && token !== ',') {
      const field: JsonField = {
        parent, key: key?.name ?? (parent ? String(parent.children.length) : ''),
        type: token === '{' ? 'object' : token === '[' ? 'array' : 'value', children: [],
        original: { from: key?.raw ?? raw, value: raw, to: raw + token.length },
        formatted: { from: key?.pretty ?? pretty, value: pretty, to: pretty + token.length },
      };
      if (parent) parent.children.push(field); else root = field;
      if (opens) { depth++; parent = field; }
      key = undefined;
    }
    if (depth > 128 || lines > 50_000 || formatted.length > 2 * 1024 * 1024) {
      return { original, formatted: null, notice: 'Formatting would exceed the preview limit. Showing the original source.' };
    }
    previous = token;
  }
  return { original, formatted, root };
}

export function fieldAt(root: JsonField, pos: number, mode: JsonMode): JsonField {
  let node = root;
  for (;;) {
    const children = node.children;
    let lo = 0, hi = children.length;
    while (lo < hi) {
      const mid = (lo + hi) >>> 1;
      if (children[mid][mode].from <= pos) lo = mid + 1; else hi = mid;
    }
    const child = children[lo - 1];
    if (!child || pos >= child[mode].to) return node;
    node = child;
  }
}

export function fieldPath(node: JsonField) {
  const keys: string[] = [];
  let ambiguous = false;
  for (let n: JsonField | undefined = node; n?.parent; n = n.parent) {
    keys.push(n.key);
    ambiguous ||= !!n.duplicate;
  }
  keys.reverse();
  return { label: keys.length ? keys.map(k => k || '""').join(' › ') : 'Root',
    pointer: ambiguous ? null : keys.map(k => '/' + k.replaceAll('~', '~0').replaceAll('/', '~1')).join('') };
}
