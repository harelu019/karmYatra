// Protect Day Closure habit outcome colors and result labels from drifting apart.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { DayReviewHabitCard } from '../src/components/day/DayReviewHabitCard';
import type { HabitDefinition, HabitHistory, HabitState } from '../src/types/habits';

const habit: HabitDefinition = { id: 'read', name: 'Read', type: 'checkmark' };
function render(state: HabitState, definition = habit, history: HabitHistory = {}) {
  return renderToStaticMarkup(createElement(DayReviewHabitCard, {
    habit: definition, state, history, dateId: '2026-11-11', busy: false, onSave: async () => true,
  }));
}
function button(html: string, label: string) {
  const result = (html.match(/<button\b[^>]*>[\s\S]*?<\/button>/g) ?? []).find((markup) => markup.includes(label));
  assert.ok(result, 'Expected ' + label + ' control');
  return result;
}

test('habit result cards and controls use one matching color for each saved status', () => {
  for (const [status, label, fill] of [
    ['finished', 'Complete', 'bg-emerald-600'],
    ['skipped', 'Skip', 'bg-pink-600'],
    ['pending', 'Unmark', 'bg-rose-600'],
  ] as const) {
    const html = render({ status });
    const selected = button(html, label);
    assert.match(selected, /aria-pressed="true"/);
    assert.ok(selected.includes(fill));
    assert.ok(html.includes(`day-review-result--${status === 'finished' ? 'success' : status === 'pending' ? 'pending' : 'skipped'}`));
    assert.equal((html.match(/aria-pressed="true"/g) ?? []).length, 1);
  }
});

test('closure streak is anchored to its review date and ignores future completions', () => {
  const html = render({ status: 'finished' }, habit, { read: {
    '2026-11-10': { status: 'finished' },
    '2026-11-11': { status: 'finished' },
    '2026-11-12': { status: 'finished' },
  } });
  assert.match(html, /2 days streak/);
  assert.match(html, /Streak through 2026-11-11/);
  assert.doesNotMatch(html, /3 days streak/);
});

test('habit tiles scale with the displayed name', () => {
  assert.match(render({ status: 'pending' }), /data-size="compact"/);
  assert.match(render({ status: 'pending' }, { ...habit, name: 'A longer habit title '.repeat(7) }), /data-size="medium"/);
});

test('streak tracking preference and weekly units are respected', () => {
  assert.doesNotMatch(render({ status: 'pending' }, { ...habit, trackStreaks: false }), /days? streak/);
  const weekly = { ...habit, schedule: { type: 'weekly_frequency' as const, targetCount: 1 } };
  assert.match(render({ status: 'finished' }, weekly, { read: { '2026-11-11': { status: 'finished' } } }), /1 week streak/);
  assert.match(render({ status: 'pending' }, weekly, { read: { '2026-11-12': { status: 'finished' } } }), /0 weeks streak/);
});

test('numeric completion highlights its saved value control without a manual completion override', () => {
  const html = render({ status: 'finished', value: 10 }, { ...habit, type: 'numerical', targetAtLeast: 10, unit: 'pages' });
  assert.ok(button(html, 'Save value').includes('bg-emerald-600'));
  assert.doesNotMatch(html, />Complete<\/button>/);
  assert.match(html, /10 pages/);
});
