import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { DayReviewGrid, DayReviewItem } from '../src/components/day/DayReviewItem';
import { DayReviewCommitmentCard } from '../src/components/day/DayReviewCommitmentCard';

test('wrapped goal cards size from their own titles and notes instead of their position', () => {
  const makeCard = (title: string, description?: string) => createElement(DayReviewCommitmentCard, {
    item: { id: title, title, description }, kind: 'goal', onChange: async () => {},
  });
  const html = renderToStaticMarkup(createElement(DayReviewGrid, null,
    makeCard('Read'), makeCard('A goal title at length to test combined sizing', 'with a twenty-word description that pushes this entry toward a medium tile.'),
    makeCard('A long title '.repeat(20))));
  assert.deepEqual([...html.matchAll(/data-size="([a-z]+)"/g)].map(match => match[1]), ['compact', 'medium', 'wide']);
});

test('review grid keeps content order and gives a long final note a wide card', () => {
  const notes = '<script>' + 'Long note. '.repeat(50);
  const html = renderToStaticMarkup(createElement(DayReviewGrid, null,
    createElement(DayReviewItem, { title: 'First', actions: createElement('button', null, 'Action') }),
    createElement(DayReviewItem, { title: 'Second' }),
    createElement(DayReviewItem, { title: 'Long note', notes })));
  assert.deepEqual([...html.matchAll(/data-size="([a-z]+)"/g)].map(match => match[1]), ['compact', 'compact', 'wide']);
  assert.deepEqual([...html.matchAll(/>(First|Second|Long note)<\/span>/g)].map(match => match[1]), ['First', 'Second', 'Long note']);
  assert.match(html, /&lt;script&gt;/);
  assert.doesNotMatch(html, /<script>/);
});
