import assert from 'node:assert/strict';
import { bakeRadialTexture, buildCssRadialBackground, resolveCssColorVars } from '../src/utils/bakedGradient';
import { NAV_SHORTCUTS, shortcutBinding } from '../src/hooks/useKeyboardShortcuts';
import { getPracticeMeta } from '../src/utils/shortcutPractice';

const fakeStyles = {
  getPropertyValue(name: string) {
    if (name === '--chart-3') return '26 84% 60%';
    if (name === '--primary') return '262 84% 58%';
    if (name === '--alias') return 'var(--primary)';
    return '';
  },
} as CSSStyleDeclaration;

assert.equal(resolveCssColorVars('hsl(var(--chart-3) / .40)', fakeStyles), 'hsl(26 84% 60% / .40)');
assert.equal(resolveCssColorVars('hsl(var(--alias) / .20)', fakeStyles), 'hsl(262 84% 58% / .20)');
assert.equal(resolveCssColorVars('hsl(var(--missing, 200 50% 50%) / .5)', fakeStyles), 'hsl(200 50% 50% / .5)');

assert.equal(
  buildCssRadialBackground([
    { cxPct: 20, cyPct: 15, color: 'hsl(var(--chart-3) / .40)', stopPct: 72 },
  ]),
  'radial-gradient(ellipse at 20% 15%, hsl(var(--chart-3) / .40), transparent 72%)',
);

assert.equal(
  buildCssRadialBackground([
    { cxPct: 0, cyPct: 0, rxPct: 51, ryPct: 46, color: 'hsl(var(--primary) / .20)', stopPct: 73 },
  ]),
  'radial-gradient(ellipse 51% 46% at 0% 0%, hsl(var(--primary) / .20), transparent 73%)',
);

// Outside a DOM, bakeRadialTexture returns null cleanly so CSS fallback is used.
assert.equal(
  bakeRadialTexture([{ cxPct: 20, cyPct: 15, color: 'hsl(var(--chart-3) / .40)', stopPct: 72 }]),
  null,
);

// User-facing Goal Calendar naming remains consistent in shortcuts and practice drills.
const goalCalNav = NAV_SHORTCUTS.find((item) => item.key === 'goal-calendar');
assert.equal(goalCalNav?.label, 'Goal Calendar');
assert.equal(goalCalNav?.href, '/goal-calendar');
const goalCalDrill = getPracticeMeta('nav:goal-calendar');
assert.ok(!/kaalchakra/i.test(goalCalDrill.prompt) && !/kaalchakra/i.test(goalCalDrill.outcome));
assert.equal(shortcutBinding({ 'nav:kaalchakra': 'Alt+G' }, 'nav:goal-calendar'), 'Alt+G');
assert.equal(getPracticeMeta('nav:kaalchakra').id, 'nav:goal-calendar');

console.log('Baked gradient and Goal Calendar label checks passed.');
