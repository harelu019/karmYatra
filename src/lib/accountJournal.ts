import type { AccountOutboxRecord } from './storage/localDatabase';
import type { BufferedCloudOp } from './cloudWriteBuffer';
import { mergeLocalValues, updateLocalFields, type LocalTransform } from './storage/localValues';

const VALUE_TAG = '__karmyatra_sync_value_v1';
export type JournalOp = Record<string, unknown> & {
  path: string;
  kind: 'set' | 'update' | 'delete';
  baseline?: Record<string, unknown>;
};

/** Persist public value semantics, never Firebase SDK internals. */
export function encodeJournalValue(value: unknown, decode: (value: unknown) => LocalTransform | undefined): unknown {
  const transform = decode(value);
  if (transform) return { [VALUE_TAG]: transform.kind, ...('values' in transform ? { values: encodeJournalValue(transform.values, decode) } : {}), ...('value' in transform ? { value: transform.value } : {}) };
  if (Array.isArray(value)) return value.map(item => encodeJournalValue(item, decode));
  if (value && typeof value === 'object') return Object.fromEntries(Object.entries(value).map(([key, item]) => [key, encodeJournalValue(item, decode)]));
  return value;
}

export function decodeJournalTransform(value: unknown): LocalTransform | undefined {
  if (!value || typeof value !== 'object') return undefined;
  const item = value as Record<string, unknown>;
  if (item[VALUE_TAG] === 'delete') return { kind: 'delete' };
  if (item[VALUE_TAG] === 'union' || item[VALUE_TAG] === 'remove') return { kind: item[VALUE_TAG], values: item.values as unknown[] };
  if (item[VALUE_TAG] === 'timestamp') return { kind: 'timestamp', value: item.value };
  return undefined;
}

export function serializeJournalOp(op: BufferedCloudOp, decode: (value: unknown) => LocalTransform | undefined): JournalOp {
  if (op.kind === 'delete') return { path: op.ref.path, kind: op.kind };
  if (op.kind === 'update') return { path: op.ref.path, kind: op.kind, fields: encodeJournalValue(op.fields, decode) };
  if (op.options && 'mergeFields' in op.options) throw new Error('Explicit mergeFields are not supported by the durable workspace store.');
  return { path: op.ref.path, kind: op.kind, data: encodeJournalValue(op.data, decode), merge: Boolean(op.options && 'merge' in op.options && op.options.merge) };
}

export function sameDocumentValue(a: unknown, b: unknown): boolean {
  if (a === b) return true;
  if (Array.isArray(a) || Array.isArray(b)) return Array.isArray(a) && Array.isArray(b) && a.length === b.length && a.every((item, i) => sameDocumentValue(item, b[i]));
  if (a && b && typeof a === 'object' && typeof b === 'object') {
    const left = Object.entries(a).filter(([, value]) => value !== undefined);
    const right = Object.entries(b).filter(([, value]) => value !== undefined);
    return left.length === right.length && left.every(([key, value]) => Object.prototype.hasOwnProperty.call(b, key) && sameDocumentValue(value, (b as Record<string, unknown>)[key]));
  }
  return false;
}

export function applyJournalOp(previous: Record<string, unknown> | undefined, op: JournalOp): Record<string, unknown> | undefined {
  if (op.kind === 'delete') return undefined;
  if (op.kind === 'update') return updateLocalFields(previous, op.fields as Array<[string[], unknown]>, decodeJournalTransform);
  return mergeLocalValues(op.merge ? previous ?? {} : {}, op.data as Record<string, unknown>, decodeJournalTransform, true);
}

const at = (data: unknown, path: string[]): unknown => path.reduce((value: any, key) => value?.[key], data);
function mergePaths(data: Record<string, unknown>, prefix: string[] = []): string[][] {
  return Object.entries(data).flatMap(([key, value]) => {
    const path = [...prefix, key];
    if (value && typeof value === 'object' && !Array.isArray(value) && !decodeJournalTransform(value) && Object.keys(value).length) return mergePaths(value as Record<string, unknown>, path);
    return [path];
  });
}

/** Check only edited fields so unrelated edits from another device survive. */
export function reconcileJournalOp(remote: Record<string, unknown> | undefined, op: JournalOp): Record<string, unknown> | undefined {
  const desired = applyJournalOp(op.baseline, op);
  if (sameDocumentValue(remote, desired)) return remote; // Commit succeeded before the local acknowledgement.
  const paths = op.kind === 'update' ? (op.fields as Array<[string[], unknown]>).map(([path]) => path)
    : op.kind === 'set' && op.merge ? mergePaths(op.data as Record<string, unknown>) : null;
  const conflict = paths
    ? paths.some(path => !sameDocumentValue(at(remote, path), at(op.baseline, path)) && !sameDocumentValue(at(remote, path), at(desired, path)))
    : !sameDocumentValue(remote, op.baseline);
  if (conflict) throw new Error('This record changed on another device. Your local edit is saved; review the latest cloud version before retrying.');
  return applyJournalOp(remote, op);
}

/** Collapse an ordered local history to one field-aware precondition per document. */
export function coalesceJournalOps(ops: JournalOp[]): JournalOp[] {
  const grouped = new Map<string, JournalOp[]>();
  for (const op of ops) grouped.set(op.path, [...(grouped.get(op.path) ?? []), op]);
  return [...grouped].map(([path, history]): JournalOp | undefined => {
    const baseline = history[0].baseline;
    let desired = baseline;
    for (const op of history) desired = applyJournalOp(desired, op);
    if (sameDocumentValue(baseline, desired)) return undefined;
    const replaces = history.some(op => op.kind === 'delete' || (op.kind === 'set' && !op.merge));
    if (replaces || baseline === undefined) return desired === undefined ? { path, kind: 'delete', baseline } : { path, kind: 'set', baseline, data: desired };
    const changed = history.flatMap(op => op.kind === 'update' ? (op.fields as Array<[string[], unknown]>).map(([field]) => field) : mergePaths(op.data as Record<string, unknown>));
    const unique = changed.filter((field, index) => changed.findIndex(other => sameDocumentValue(field, other)) === index)
      .filter(field => !changed.some(other => other.length < field.length && other.every((part, i) => field[i] === part)))
      .filter(field => !sameDocumentValue(at(baseline, field), at(desired, field)));
    return { path, kind: 'update', baseline, fields: unique.map(field => [field, at(desired, field) === undefined ? { [VALUE_TAG]: 'delete' } : at(desired, field)]) };
  }).filter((op): op is JournalOp => op !== undefined);
}


/** Acknowledgement and concurrent edits are persisted in one IndexedDB transaction.
 * Rebase only the paths confirmed by this commit, preserving edits saved while
 * the cloud transaction was running and the server's unrelated fields.
 */
export function planAccountAcknowledgement(
  records: AccountOutboxRecord[], ids: string[], committed: Map<string, Record<string, unknown> | undefined>,
): { records: AccountOutboxRecord[]; documents: Map<string, Record<string, unknown> | undefined> } {
  const acknowledged = new Set(ids);
  const pendingAcknowledgements = new Set(records.filter(record => acknowledged.has(record.id)).flatMap(record => record.ops.map(op => String(op.path))));
  const documents = new Map([...committed].filter(([path]) => pendingAcknowledgements.has(path)));
  const remaining = records.filter(record => !acknowledged.has(record.id)).map(record => ({
    ...record,
    ops: record.ops.map(raw => {
      const op = raw as JournalOp;
      if (!documents.has(op.path)) return op;
      const previous = documents.get(op.path);
      const rebased = { ...op, baseline: previous };
      documents.set(op.path, applyJournalOp(previous, rebased));
      return rebased;
    }),
  }));
  return { records: remaining, documents };
}
