import test from 'node:test';
import assert from 'node:assert/strict';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { DayReviewCommitmentCard } from '../src/components/day/DayReviewCommitmentCard';
import { DayReviewGrid } from '../src/components/day/DayReviewItem';

function card(kind: 'goal' | 'promise', health: unknown, extra = {}) {
  return createElement(DayReviewCommitmentCard, {
    item: { id: 'review', title: 'Keep my commitment', health }, kind, onChange: async () => {}, ...extra,
  });
}

test('closure goals and promises expose two accessible status choices with the saved choice selected', () => {
  for (const kind of ['goal', 'promise'] as const) {
    for (const health of ['on-track', 'at-risk']) {
      const html = renderToStaticMarkup(card(kind, health));
      assert.match(html, new RegExp(`day-review-commitment--${health}`));
      assert.match(html, new RegExp(`Progress status for ${kind}`));
      assert.equal((html.match(/<button/g) ?? []).length, 2);
      assert.equal((html.match(/aria-pressed="true"/g) ?? []).length, 1);
      const selected = (html.match(/<button[^>]*>[\s\S]*?<\/button>/g) ?? []).find(value => value.includes('aria-pressed="true"'))!;
      assert.ok(selected.includes(health === 'at-risk' ? 'At risk' : 'On track'));
    }
  }
});

test('legacy promise health is mapped to the same risk assessment as goals', () => {
  for (const value of ['medium', 'off-track', 'at-risk']) {
    assert.match(renderToStaticMarkup(card('promise', value)), /day-review-commitment--at-risk/);
  }
  assert.match(renderToStaticMarkup(card('goal', undefined)), /day-review-commitment--on-track/);
});

test('rendering the review never writes a default status or changes completion', () => {
  let writes = 0;
  renderToStaticMarkup(card('goal', 'completed', { onChange: async () => { writes++; } }));
  assert.equal(writes, 0);
});

test('interactive commitment cards retain bento layout styles and escape descriptions', () => {
  const first = card('goal', 'on-track', { size: 'medium', item: { id: 'goal', title: 'Goal', description: '<script>unsafe</script>' } });
  const second = card('promise', 'at-risk', { size: 'medium' });
  const html = renderToStaticMarkup(createElement(DayReviewGrid, null, first, second));
  assert.match(html, /--review-bento-span:8/);
  assert.match(html, /--review-bento-span:4/);
  assert.match(html, /&lt;script&gt;/);
  assert.doesNotMatch(html, /<script>/);
});
