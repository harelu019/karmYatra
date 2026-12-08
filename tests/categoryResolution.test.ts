import assert from 'node:assert/strict';
import test from 'node:test';
import type { Category } from '../src/types/categories';
import type { FocusSession } from '../src/types/focus';
import {
  UNCATEGORIZED_CATEGORY_ID,
  buildCategoryLookupIndex,
  buildSessionCategoryFilterOptions,
  normalizeDefaultSubjectSettingValue,
  resolveCategoryReference,
  resolveDefaultFocusCategory,
} from '../src/utils/categoryResolution';
import { buildDayReviewSummary } from '../src/utils/dayReviewSummary';
import { computeFocusMetrics, getGranularityRange } from '../src/utils/focusTime';

const ACTIVE_ONLY: Category[] = [
  { id: 'cat-phy', name: 'भौतिकी', color: '#84cc16', icon: 'Atom', order: 0, isSubject: true, createdAt: '2026-01-01T00:00:00Z' },
  { id: 'cat-chem', name: 'रसायन विज्ञान', color: '#3b82f6', icon: 'Flask', order: 1, isSubject: true, createdAt: '2026-01-01T00:00:00Z' },
  { id: 'cat-u', name: 'U', color: '#ec4899', icon: 'Bookmark', order: 2, isSubject: false, createdAt: '2026-01-01T00:00:00Z' },
];

const ARCHIVED_WORK: Category = {
  id: 'cat_work',
  name: 'Work',
  color: '#0d9488',
  icon: 'Briefcase',
  order: 3,
  isSubject: true,
  createdAt: '2025-12-01T00:00:00Z',
  archivedAt: '2026-05-01T00:00:00Z',
};

const ALL_CATEGORIES = [...ACTIVE_ONLY, ARCHIVED_WORK];

function makeSession(overrides: Partial<FocusSession> = {}): FocusSession {
  return {
    schemaVersion: 1,
    id: 's1',
    uid: 'u1',
    mode: 'pomodoro',
    phase: 'focus',
    startedAt: '2026-11-11T09:00:00',
    endedAt: '2026-11-11T09:30:00',
    durationSeconds: 1800,
    targetDurationSeconds: 1800,
    completed: true,
    createdAt: '2026-11-11T09:00:00Z',
    updatedAt: '2026-11-11T09:30:00Z',
    ...overrides,
  };
}

test('resolveCategoryReference never synthesizes phantom General or Work defaults for missing/legacy sessions', () => {
  const index = buildCategoryLookupIndex(ALL_CATEGORIES);

  // Unassigned / legacy 'other' / deleted General or empty -> Uncategorized
  for (const probe of [
    {},
    { subject: 'other' },
    { subject: 'Other' },
    { subject: 'General' },
    { categoryId: 'cat_general', subject: 'general' },
    { categoryId: UNCATEGORIZED_CATEGORY_ID },
  ]) {
    const res = resolveCategoryReference(probe, index);
    assert.equal(res.kind, 'uncategorized');
    assert.equal(res.key, UNCATEGORIZED_CATEGORY_ID);
    assert.equal(res.label, 'Uncategorized');
  }

  // Active category by ID or name
  const phy = resolveCategoryReference({ categoryId: 'cat-phy' }, index);
  assert.equal(phy.kind, 'active');
  assert.equal(phy.label, 'भौतिकी');

  // Archived category preserves its identity and flags archived status
  const work = resolveCategoryReference({ categoryId: 'cat_work', subject: 'Work' }, index);
  assert.equal(work.kind, 'archived');
  assert.equal(work.isArchived, true);
  assert.equal(work.label, 'Work');
  assert.equal(work.displayLabel, 'Work (Archived)');
  assert.equal(work.color, '#0d9488');

  // Permanently deleted custom category ID not in categories -> resolves to Uncategorized cleanly (no ghost creation)
  const deleted = resolveCategoryReference({ categoryId: 'cat-deleted-99', subject: 'Old Subject' }, index);
  assert.equal(deleted.kind, 'uncategorized');
  assert.equal(deleted.key, UNCATEGORIZED_CATEGORY_ID);
});

test('resolveDefaultFocusCategory and normalizeDefaultSubjectSettingValue sync with active categories + Uncategorized', () => {
  assert.equal(normalizeDefaultSubjectSettingValue('other', ACTIVE_ONLY), 'other');
  assert.equal(normalizeDefaultSubjectSettingValue('', ACTIVE_ONLY), 'other');
  assert.equal(normalizeDefaultSubjectSettingValue('cat_work', ACTIVE_ONLY), 'other');
  assert.equal(normalizeDefaultSubjectSettingValue('cat-phy', ACTIVE_ONLY), 'cat-phy');

  const fallback = resolveDefaultFocusCategory('other', ACTIVE_ONLY);
  assert.equal(fallback, null);

  const archivedDefault = resolveDefaultFocusCategory('cat_work', ACTIVE_ONLY);
  assert.equal(archivedDefault, null);

  const active = resolveDefaultFocusCategory('cat-chem', ACTIVE_ONLY);
  assert.ok(active);
  assert.equal(active.id, 'cat-chem');
  assert.equal(active.name, 'रसायन विज्ञान');
});

test('computeFocusMetrics, buildDayReviewSummary, and category filter options drop phantom Work/General', () => {
  const sessions: FocusSession[] = [
    makeSession({ id: 's-phy', categoryId: 'cat-phy', durationSeconds: 1800 }),
    makeSession({ id: 's-other', subject: 'other', durationSeconds: 1200 }),
    makeSession({ id: 's-none', durationSeconds: 600 }),
    makeSession({ id: 's-arch', categoryId: 'cat_work', subject: 'Work', durationSeconds: 900 }),
  ];

  const range = getGranularityRange('day', new Date(2026, 10, 11, 12), 'monday', 4);
  const metrics = computeFocusMetrics(sessions, range, 4, ALL_CATEGORIES);
  assert.equal(metrics.subjectMinutes['cat-phy'], 30);
  assert.equal(metrics.subjectMinutes[UNCATEGORIZED_CATEGORY_ID], 30);
  assert.equal(metrics.subjectMinutes['cat_work'], 15);
  assert.equal(metrics.subjectMinutes['General'], undefined);
  assert.equal(metrics.subjectMinutes['general'], undefined);

  const summary = buildDayReviewSummary({
    dateId: '2026-11-11',
    dayBoundaryHour: 4,
    sessions: [
      makeSession({ id: 's1', categoryId: 'cat-phy', startedAt: '2026-11-11T10:00:00', endedAt: '2026-11-11T10:30:00', durationSeconds: 1800 }),
      makeSession({ id: 's2', subject: 'other', startedAt: '2026-11-11T11:00:00', endedAt: '2026-11-11T11:20:00', durationSeconds: 1200 }),
      makeSession({ id: 's3', categoryId: 'cat_work', startedAt: '2026-11-11T12:00:00', endedAt: '2026-11-11T12:15:00', durationSeconds: 900 }),
    ],
    tasks: [],
    habits: [],
    history: {},
    priorities: [],
    rating: 4,
    categories: ALL_CATEGORIES,
  });
  assert.equal(summary.focusTimePerCategory['cat-phy'], 1800);
  assert.equal(summary.focusTimePerCategory[UNCATEGORIZED_CATEGORY_ID], 1200);
  assert.equal(summary.focusTimePerCategory['cat_work'], 900);
  assert.equal(summary.focusTimePerCategory['general'], undefined);

  const filterOpts = buildSessionCategoryFilterOptions(sessions, ALL_CATEGORIES);
  assert.ok(filterOpts.some((opt) => opt.key === 'cat-phy' && opt.kind === 'active'));
  assert.ok(filterOpts.some((opt) => opt.key === UNCATEGORIZED_CATEGORY_ID && opt.kind === 'uncategorized'));
  assert.ok(filterOpts.some((opt) => opt.key === 'cat_work' && opt.kind === 'archived'));
  assert.equal(filterOpts.some((opt) => opt.label.toLowerCase() === 'general'), false);
});
