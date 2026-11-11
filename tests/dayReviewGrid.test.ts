import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { DayReviewGrid, DayReviewItem, type DayReviewLayoutProps } from '../src/components/day/DayReviewItem';

// Interactive cards own their labels; the grid must accept their layout contract.
function HabitCard({ size, style }: DayReviewLayoutProps) {
  return createElement(DayReviewItem, { title: 'Read', size, style, detail: 'Pending' });
}

test('review grid renders wrapped habit cards without requiring a title prop', () => {
  const html = renderToStaticMarkup(createElement(DayReviewGrid, null,
    createElement(HabitCard, { size: 'medium' }),
    createElement(HabitCard, { size: 'medium' })));
  assert.equal((html.match(/data-size="medium"/g) ?? []).length, 2);
  assert.match(html, /--review-bento-span:8/);
  assert.match(html, /--review-bento-span:4/);
  assert.match(html, /Read/);
});

test('review grid gives the longer note more room and keeps its content escaped', () => {
  const notes = '<script>' + 'Long note. '.repeat(50);
  const html = renderToStaticMarkup(createElement(DayReviewGrid, null,
    createElement(DayReviewItem, { title: 'Goal', notes }),
    createElement(DayReviewItem, { title: 'Promise' })));
  assert.match(html, /--review-bento-span:8/);
  assert.match(html, /--review-bento-span:4/);
  assert.match(html, /data-size="wide"/);
  assert.match(html, /&lt;script&gt;/);
  assert.doesNotMatch(html, /<script>/);
});

test('review grid handles an empty section', () => {
  assert.doesNotThrow(() => renderToStaticMarkup(createElement(DayReviewGrid, null)));
});


test('review grid combines a tall feature with stacked side cards without reordering content', () => {
  const html = renderToStaticMarkup(createElement(DayReviewGrid, null,
    ...['First', 'Second', 'Third', 'Fourth', 'Fifth', 'Sixth'].map((title) => createElement(DayReviewItem, { key: title, title }))));
  assert.equal((html.match(/--review-bento-rows:2/g) ?? []).length, 2);
  assert.equal((html.match(/--review-bento-span:8/g) ?? []).length, 2);
  const labels = [...html.matchAll(/>(First|Second|Third|Fourth|Fifth|Sixth)<\/span>/g)].map((match) => match[1]);
  assert.deepEqual(labels, ['First', 'Second', 'Third', 'Fourth', 'Fifth', 'Sixth']);
});

test('a long final note gets full width instead of a narrow side tile', () => {
  const html = renderToStaticMarkup(createElement(DayReviewGrid, null,
    createElement(DayReviewItem, { title: 'First' }),
    createElement(DayReviewItem, { title: 'Second' }),
    createElement(DayReviewItem, { title: 'Long note', notes: 'Note '.repeat(100) })));
  assert.match(html, /--review-bento-span:12/);
  assert.equal((html.match(/--review-bento-rows:2/g) ?? []).length, 0);
});
