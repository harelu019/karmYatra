import test from 'node:test';
import assert from 'node:assert/strict';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { DayReviewSection } from '../src/components/day/DayReviewSection';

test('day closure sections start collapsed by default with live header summaries and expand when opened', () => {
  for (const title of ['Habits', 'Goals', 'Promises', 'Today’s journal']) {
    const collapsedHtml = renderToStaticMarkup(
      createElement(DayReviewSection, {
        title,
        summary: '3/5 reviewed',
        children: 'Review this section',
      }),
    );
    assert.match(collapsedHtml, /aria-expanded="false"/);
    assert.match(collapsedHtml, /data-state="closed"/);
    assert.match(collapsedHtml, /3\/5 reviewed/);

    const expandedHtml = renderToStaticMarkup(
      createElement(DayReviewSection, {
        title,
        summary: '3/5 reviewed',
        open: true,
        children: 'Review this section',
      }),
    );
    assert.match(expandedHtml, /aria-expanded="true"/);
    assert.match(expandedHtml, /data-state="open"/);
    assert.match(expandedHtml, /Review this section/);
  }
});
