import type { Category } from '@/types/categories';
import type { FocusSession } from '@/types/focus';

export const UNCATEGORIZED_CATEGORY_ID = '__uncategorized__';
export const ARCHIVED_CATEGORY_GROUP_ID = '__archived__';
export const UNCATEGORIZED_COLOR = '#64748b';
export const ARCHIVED_GROUP_COLOR = '#94a3b8';

const UNASSIGNED_SUBJECT_MARKERS = new Set([
  '',
  'other',
  'uncategorized',
  '__uncategorized__',
  'none',
  'unassigned',
]);

export type ResolvedCategoryKind = 'active' | 'archived' | 'uncategorized';

export interface ResolvedSessionCategory {
  kind: ResolvedCategoryKind;
  key: string;
  categoryId: string | null;
  label: string;
  displayLabel: string;
  color: string;
  isArchived: boolean;
}

export interface CategoryLookupIndex {
  byId: ReadonlyMap<string, Category>;
  byLowerName: ReadonlyMap<string, Category>;
  activeById: ReadonlyMap<string, Category>;
  activeByLowerName: ReadonlyMap<string, Category>;
}

export function buildCategoryLookupIndex(categories: readonly Category[]): CategoryLookupIndex {
  const byId = new Map<string, Category>();
  const byLowerName = new Map<string, Category>();
  const activeById = new Map<string, Category>();
  const activeByLowerName = new Map<string, Category>();

  for (const cat of categories) {
    byId.set(cat.id, cat);
    const lower = cat.name.trim().toLowerCase();
    if (lower && !byLowerName.has(lower)) {
      byLowerName.set(lower, cat);
    }
    if (!cat.archivedAt) {
      activeById.set(cat.id, cat);
      if (lower && !activeByLowerName.has(lower)) {
        activeByLowerName.set(lower, cat);
      }
    }
  }

  return { byId, byLowerName, activeById, activeByLowerName };
}

export function isUnassignedSubjectMarker(subject?: string | null): boolean {
  if (!subject) return true;
  return UNASSIGNED_SUBJECT_MARKERS.has(subject.trim().toLowerCase());
}

/**
 * Resolves a session or category/subject reference strictly against the user's real categories.
 * Never invents phantom default categories like "General" or "Work" when deleted/missing.
 */
export function resolveCategoryReference(
  ref: { categoryId?: string | null; subject?: string | null },
  categoriesOrIndex: readonly Category[] | CategoryLookupIndex,
): ResolvedSessionCategory {
  const index = Array.isArray(categoriesOrIndex)
    ? buildCategoryLookupIndex(categoriesOrIndex)
    : (categoriesOrIndex as CategoryLookupIndex);

  let matched: Category | undefined;
  const rawCatId = ref.categoryId?.trim();
  if (rawCatId && rawCatId !== UNCATEGORIZED_CATEGORY_ID) {
    matched = index.byId.get(rawCatId) ?? index.byLowerName.get(rawCatId.toLowerCase());
  }

  if (!matched && !isUnassignedSubjectMarker(ref.subject)) {
    const cleanSubject = ref.subject!.trim();
    const lowerSubject = cleanSubject.toLowerCase();
    matched =
      index.activeById.get(cleanSubject) ??
      index.activeByLowerName.get(lowerSubject) ??
      index.byId.get(cleanSubject) ??
      index.byLowerName.get(lowerSubject);
  }

  if (!matched) {
    return {
      kind: 'uncategorized',
      key: UNCATEGORIZED_CATEGORY_ID,
      categoryId: null,
      label: 'Uncategorized',
      displayLabel: 'Uncategorized',
      color: UNCATEGORIZED_COLOR,
      isArchived: false,
    };
  }

  const isArchived = Boolean(matched.archivedAt);
  return {
    kind: isArchived ? 'archived' : 'active',
    key: matched.id,
    categoryId: matched.id,
    label: matched.name,
    displayLabel: isArchived ? `${matched.name} (Archived)` : matched.name,
    color: matched.color || '#6366f1',
    isArchived,
  };
}

/**
 * Resolves the user's `defaultSubject` setting against active categories only.
 * Returns null (Uncategorized) if unset, `"other"`, archived, or deleted.
 */
export function resolveDefaultFocusCategory(
  defaultSubject: string | null | undefined,
  activeCategories: readonly Category[],
): Category | null {
  if (!defaultSubject || isUnassignedSubjectMarker(defaultSubject)) {
    return null;
  }
  const clean = defaultSubject.trim();
  const lower = clean.toLowerCase();
  return (
    activeCategories.find((c) => !c.archivedAt && c.id === clean) ??
    activeCategories.find((c) => !c.archivedAt && c.name.trim().toLowerCase() === lower) ??
    null
  );
}

/**
 * Returns the UI option value for `settings.defaultSubject`, falling back cleanly to
 * `'other'` (Uncategorized) if the saved value points to a deleted or archived category.
 */
export function normalizeDefaultSubjectSettingValue(
  defaultSubject: string | null | undefined,
  activeCategories: readonly Category[],
): string {
  const match = resolveDefaultFocusCategory(defaultSubject, activeCategories);
  return match ? match.id : 'other';
}

export interface CategoryFilterOption {
  key: string;
  label: string;
  kind: ResolvedCategoryKind;
  color: string;
}

/**
 * Builds deterministic dropdown/filter options combining active categories,
 * any archived categories present in sessions, and Uncategorized if present.
 */
export function buildSessionCategoryFilterOptions(
  sessions: readonly Pick<FocusSession, 'categoryId' | 'subject'>[],
  allCategories: readonly Category[],
): CategoryFilterOption[] {
  const index = buildCategoryLookupIndex(allCategories);
  const optionsByKey = new Map<string, CategoryFilterOption>();

  for (const cat of allCategories) {
    if (!cat.archivedAt) {
      optionsByKey.set(cat.id, {
        key: cat.id,
        label: cat.name,
        kind: 'active',
        color: cat.color || '#6366f1',
      });
    }
  }

  let hasUncategorized = false;
  for (const session of sessions) {
    const resolved = resolveCategoryReference(session, index);
    if (resolved.kind === 'uncategorized') {
      hasUncategorized = true;
    } else if (!optionsByKey.has(resolved.key)) {
      optionsByKey.set(resolved.key, {
        key: resolved.key,
        label: resolved.displayLabel,
        kind: resolved.kind,
        color: resolved.color,
      });
    }
  }

  const active = Array.from(optionsByKey.values()).filter((o) => o.kind === 'active');
  const archived = Array.from(optionsByKey.values())
    .filter((o) => o.kind === 'archived')
    .sort((a, b) => a.label.localeCompare(b.label));

  return [
    ...active,
    ...archived,
    ...(hasUncategorized
      ? [{
          key: UNCATEGORIZED_CATEGORY_ID,
          label: 'Uncategorized',
          kind: 'uncategorized' as const,
          color: UNCATEGORIZED_COLOR,
        }]
      : []),
  ];
}
