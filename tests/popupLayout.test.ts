// Protect the popup layout policy: phones get sheets, and columns follow the screen width.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { resolvePopupLayout } from '../src/utils/popupLayout';

test('phones show dialogs as bottom sheets and drawers as full-screen panels, always one column', () => {
  assert.deepEqual(resolvePopupLayout({ viewportWidth: 390, layout: 'dialog', columns: 3 }), { presentation: 'sheet', columns: 1 });
  assert.deepEqual(resolvePopupLayout({ viewportWidth: 390, layout: 'drawer', columns: 2 }), { presentation: 'fullscreen', columns: 1 });
});

test('the sheet and centred-dialog boundary sits at the narrow breakpoint', () => {
  assert.equal(resolvePopupLayout({ viewportWidth: 639, layout: 'dialog' }).presentation, 'sheet');
  assert.deepEqual(resolvePopupLayout({ viewportWidth: 640, layout: 'dialog' }), { presentation: 'dialog', columns: 1 });
});

test('a requested third column only appears on wide screens', () => {
  assert.equal(resolvePopupLayout({ viewportWidth: 1024, layout: 'dialog', columns: 3 }).columns, 2);
  assert.equal(resolvePopupLayout({ viewportWidth: 1366, layout: 'dialog', columns: 3 }).columns, 3);
});

test('drawers use the side panel on larger screens and never exceed two columns', () => {
  assert.deepEqual(resolvePopupLayout({ viewportWidth: 1366, layout: 'drawer', columns: 3 }), { presentation: 'drawer', columns: 2 });
  assert.deepEqual(resolvePopupLayout({ viewportWidth: 1366, layout: 'drawer', columns: 1 }), { presentation: 'drawer', columns: 1 });
});

test('a popup with no column request stays on one column at every width', () => {
  assert.equal(resolvePopupLayout({ viewportWidth: 1920, layout: 'dialog' }).columns, 1);
});
