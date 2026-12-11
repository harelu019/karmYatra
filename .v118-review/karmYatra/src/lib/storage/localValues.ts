/** Serializable values and atomic document update rules, independent of the UI. */
export type LocalTransform = { kind: 'delete' } | { kind: 'union'; values: unknown[] } | { kind: 'remove'; values: unknown[] } | { kind: 'timestamp'; value: unknown };
export type ValueDecoder = (value: unknown) => LocalTransform | undefined;
const isMap = (value: unknown): value is Record<string, unknown> => Boolean(value && typeof value === 'object' && !Array.isArray(value));
const blocked = new Set(['__proto__', 'prototype', 'constructor']);

function normalizedArrayValue(value: unknown, decode: ValueDecoder): unknown {
  if (value === undefined) throw new Error('Undefined array value');
  const transform = decode(value);
  if (transform?.kind === 'timestamp') return transform.value;
  if (transform) throw new Error('Field transforms are not supported inside array values');
  if (Array.isArray(value)) return value.map(item => normalizedArrayValue(item, decode));
  return isMap(value) ? mergeLocalValues({}, value, decode, false) : value;
}

function sameValue(left: unknown, right: unknown): boolean {
  if (left === right) return true;
  if (Array.isArray(left) || Array.isArray(right)) return Array.isArray(left) && Array.isArray(right) && left.length === right.length && left.every((item, index) => sameValue(item, right[index]));
  if (!isMap(left) || !isMap(right)) return false;
  const keys = Object.keys(left);
  return keys.length === Object.keys(right).length && keys.every(key => Object.prototype.hasOwnProperty.call(right, key) && sameValue(left[key], right[key]));
}

export function mergeLocalValues(previous: Record<string, unknown>, patch: Record<string, unknown>, decode: ValueDecoder, recursive: boolean): Record<string, unknown> {
  const result = { ...previous };
  for (const [key, value] of Object.entries(patch)) {
    if (blocked.has(key)) throw new Error('Unsafe document field');
    if (value === undefined) throw new Error(`Undefined value in field ${key}`);
    const transform = decode(value);
    if (transform?.kind === 'delete') delete result[key];
    else if (transform?.kind === 'timestamp') result[key] = transform.value;
    else if (transform?.kind === 'union') {
      const values = Array.isArray(result[key]) ? [...result[key] as unknown[]] : [];
      for (const raw of transform.values) {
        const item = normalizedArrayValue(raw, decode);
        if (!values.some(existing => sameValue(existing, item))) values.push(item);
      }
      result[key] = values;
    } else if (transform?.kind === 'remove') {
      result[key] = (Array.isArray(result[key]) ? result[key] as unknown[] : []).filter(item => !transform.values.some(removed => sameValue(normalizedArrayValue(removed, decode), item)));
    } else if (isMap(value)) {
      result[key] = mergeLocalValues(recursive && Object.keys(value).length > 0 && isMap(result[key]) ? result[key] as Record<string, unknown> : {}, value, decode, recursive);
    } else if (Array.isArray(value)) {
      result[key] = value.map(item => normalizedArrayValue(item, decode));
    } else result[key] = value;
  }
  return result;
}

export function updateLocalFields(previous: Record<string, unknown> | undefined, updates: Array<[string[], unknown]>, decode: ValueDecoder): Record<string, unknown> {
  if (!previous) throw new Error('Document does not exist');
  const result = structuredClone(previous);
  for (const [path, value] of updates) {
    if (!path.length || path.some(key => !key || blocked.has(key))) throw new Error('Invalid document field path');
    let target = result;
    for (const key of path.slice(0, -1)) {
      if (!isMap(target[key])) target[key] = {};
      target = target[key] as Record<string, unknown>;
    }
    const key = path[path.length - 1];
    const transformed = mergeLocalValues({ [key]: target[key] }, { [key]: value }, decode, false);
    if (key in transformed) target[key] = transformed[key]; else delete target[key];
  }
  return result;
}
