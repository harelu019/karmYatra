import test from 'node:test';
import assert from 'node:assert/strict';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { DayReviewSection } from '../src/components/day/DayReviewSection';

test('day closure sections start expanded, with review content accessible immediately', () => {
  for (const title of ['Habits', 'Goals', 'Promises']) {
    const html = renderToStaticMarkup(createElement(DayReviewSection, { title, children: 'Review this section' }));
    assert.match(html, /aria-expanded="true"/);
    assert.match(html, /data-state="open"/);
    assert.match(html, /Review this section/);
  }
});
