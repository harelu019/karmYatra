import assert from 'node:assert/strict';
import test from 'node:test';
import { decodeFirestoreFieldNames, encodeFirestoreFieldNames, setFirestoreDocument } from '../src/lib/firestoreFieldNames';

test('Firestore field-name encoding round-trips reserved and escaped keys recursively', () => {
  const value = {
    summarySnapshot: {
      focusTimePerCategory: { __uncategorized__: 900 },
      nested: [{ __reserved__: { value: 1 } }],
    },
    karmyatra_firestore_field_v1_existing: 'preserved',
    ordinary: 'unchanged',
  };

  const encoded = encodeFirestoreFieldNames(value);
  assert.notDeepEqual(encoded, value);
  assert.deepEqual(decodeFirestoreFieldNames(encoded), value);
  assert.deepEqual(value.summarySnapshot.focusTimePerCategory, { __uncategorized__: 900 });
});

test('Firestore set writes receive only compatible nested field names', () => {
  const value = { summarySnapshot: { focusTimePerCategory: { __uncategorized__: 900 } } };
  let written: unknown;
  const result = setFirestoreDocument(data => {
    written = data;
    return 'written';
  }, value);

  assert.equal(result, 'written');
  assert.notDeepEqual(written, value);
  assert.deepEqual(decodeFirestoreFieldNames(written), value);
  const inspect = (item: unknown): void => {
    if (Array.isArray(item)) item.forEach(inspect);
    else if (item && typeof item === 'object') {
      for (const [key, nested] of Object.entries(item)) {
        assert.equal(key.startsWith('__') && key.endsWith('__'), false);
        inspect(nested);
      }
    }
  };
  inspect(written);
});
