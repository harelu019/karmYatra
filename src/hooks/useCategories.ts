import { createContext, createElement, useContext, type ReactNode } from "react";
import { useEffect, useState, useMemo, useCallback, useRef } from "react";
import { createLatestActionMap } from '@/utils/focusLatestActions';
import {
  collection,
  onSnapshot,
  setDoc,
  updateDoc,
  doc,
  query,
  orderBy,
  writeBatch,
} from "@/lib/dataStore";
import { isTransientNetworkError } from "@/lib/firebaseNetwork";
import { db } from "../lib/firebase";
import { useAuth } from "../context/AuthContext";
import { localCache } from "../lib/localCache";
import { reportNonFatal } from '@/lib/diagnostics';
import { LOCAL_WORKSPACE_UID } from '@/lib/storage/localDatabase';
import { Category, DEFAULT_CATEGORIES } from "../types/categories";
import {
  persistCategoryDelete,
  persistCategoryMerge,
  persistCategoryOrder,
  persistCategoryUnassignAndArchive,
} from "@/utils/categoryPersistence";

function useCategoriesState() {
  const { user } = useAuth();
  const uid = user?.uid ?? "";

  const cached = uid ? localCache.get<Category[]>(uid, "categories") : null;
  const [categories, setCategories] = useState<Category[]>(
    cached && cached.length > 0 ? cached : DEFAULT_CATEGORIES
  );
  const [loading, setLoading] = useState<boolean>(!cached);
  const [error, setError] = useState<string | null>(null);

  const categoriesRef = useRef(categories); categoriesRef.current = categories;
  const currentUid = useRef(uid); currentUid.current = uid;
  const categoryCreations = useRef(new Map<string, Promise<Category>>());

  // Sync with Firestore
  useEffect(() => {
    if (!uid) {
      categoriesRef.current = DEFAULT_CATEGORIES;
      setCategories(DEFAULT_CATEGORIES);
      setError(null);
      setLoading(false);
      return;
    }

    const freshCached = localCache.get<Category[]>(uid, "categories");
    const initial = freshCached?.length ? freshCached : DEFAULT_CATEGORIES;
    categoriesRef.current = initial;
    setCategories(initial);
    setError(null);
    setLoading(!freshCached);
    const reference = collection(db, "users", uid, "categories");
    const q = query(reference, orderBy("order", "asc"));
    let active = true;

    const unsubscribe = onSnapshot(
      q,
      async (snapshot) => {
        if (!active) return;
        if (snapshot.empty) {
          // A cache-only empty snapshot is not proof that the account has no
          // remote categories. Keep usable defaults on screen, then wait for
          // server confirmation before creating remote documents.
          if (snapshot.metadata.fromCache && uid !== LOCAL_WORKSPACE_UID) {
            const cachedCategories = localCache.get<Category[]>(uid, 'categories');
            const fallback = cachedCategories?.length ? cachedCategories : DEFAULT_CATEGORIES;
            categoriesRef.current = fallback;
            setCategories(fallback);
            setLoading(false);
            return;
          }
          // Auto-seed default categories if user has none
          try {
            const batch = writeBatch(db);
            DEFAULT_CATEGORIES.forEach((cat) => {
              const docRef = doc(db, "users", uid, "categories", cat.id);
              batch.set(docRef, cat);
            });
            await batch.commit();
          } catch (e) {
            if (active) setError(e instanceof Error ? e.message : "Failed to save default categories.");
            console.warn("Failed to seed default categories:", e);
          }
          if (!active) return;
          categoriesRef.current = DEFAULT_CATEGORIES;
          setCategories(DEFAULT_CATEGORIES);
          localCache.set(uid, "categories", DEFAULT_CATEGORIES);
          setLoading(false);
          return;
        }

        const items: Category[] = snapshot.docs.map((docSnap) => {
          const data = docSnap.data();
          return {
            id: docSnap.id,
            name: data.name || "Untitled",
            color: data.color || "#8b5cf6",
            icon: data.icon || "Bookmark",
            isSubject: Boolean(data.isSubject),
            order: typeof data.order === "number" ? data.order : 0,
            archivedAt: data.archivedAt || null,
            createdAt: data.createdAt || new Date().toISOString(),
            updatedAt: data.updatedAt,
          };
        });

        items.sort((a, b) => a.order - b.order);
        categoriesRef.current = items;
        setCategories(items);
        localCache.set(uid, "categories", items);
        setLoading(false);
      },
      (err) => {
        if (!active) return;
        if (isTransientNetworkError(err) && categoriesRef.current.length > 0) {
          console.warn("Transient network pause while using local categories.");
        } else {
          reportNonFatal('useCategories.listener', err);
          setError(err.message);
        }
        setLoading(false);
      }
    );

    return () => { active = false; unsubscribe(); };
  }, [uid]);

  // Derived lists
  const activeCategories = useMemo(
    () => categories.filter((c) => !c.archivedAt),
    [categories]
  );

  const subjects = useMemo(
    () => activeCategories.filter((c) => c.isSubject),
    [activeCategories]
  );

  const getCategory = useCallback(
    (idOrName?: string | null): Category | undefined => {
      if (!idOrName) return undefined;
      const lower = idOrName.toLowerCase();
      return (
        categories.find((c) => c.id === idOrName) ||
        categories.find((c) => c.name.toLowerCase() === lower)
      );
    },
    [categories]
  );

  const addCategory = (cat: Omit<Category, "id" | "order" | "createdAt">): Promise<Category> => {
    const name = cat.name.trim();
    if (!uid || !name) return Promise.reject(new Error('A signed-in workspace and category name are required.'));
    const existing = categoriesRef.current.find(item => !item.archivedAt && item.name.trim().toLowerCase() === name.toLowerCase());
    if (existing) return Promise.resolve(existing);
    const key = `${uid}:${name.toLowerCase()}`;
    const pending = categoryCreations.current.get(key);
    if (pending) return pending;
    const newCategory: Category = { ...cat, name, id: `cat_${crypto.randomUUID()}`, order: categoriesRef.current.length, createdAt: new Date().toISOString(), archivedAt: null };
    const creation = (async () => {
      // Keep the draft until durable storage accepts the new category.
      await setDoc(doc(db, 'users', uid, 'categories', newCategory.id), newCategory);
      const current = currentUid.current === uid ? categoriesRef.current : (localCache.get<Category[]>(uid, 'categories') ?? []);
      const next = current.some(item => item.id === newCategory.id) ? current : [...current, newCategory];
      localCache.set(uid, 'categories', next);
      if (currentUid.current === uid) { categoriesRef.current = next; setCategories(next); }
      return newCategory;
    })().finally(() => { categoryCreations.current.delete(key); });
    categoryCreations.current.set(key, creation);
    return creation;
  };

  const editCategory = async (
    id: string,
    updates: Partial<Omit<Category, "id" | "createdAt">>
  ): Promise<void> => {
    if (!uid) throw new Error('A signed-in workspace is required.');
    const persisted = { ...updates, updatedAt: new Date().toISOString() };
    await updateDoc(doc(db, "users", uid, "categories", id), persisted);
    // The subscription publishes committed values, avoiding an older write's
    // acknowledgement overwriting a newer snapshot in memory.
  };

  const archiveCategory = async (id: string): Promise<void> => {
    await editCategory(id, { archivedAt: new Date().toISOString() });
  };

  const unarchiveCategory = async (id: string): Promise<void> => {
    await editCategory(id, { archivedAt: null });
  };

  const reorderCategories = async (orderedIds: string[]): Promise<void> => {
    if (!uid) throw new Error('A signed-in workspace is required.');
    const ids = [...new Set(orderedIds)];
    if (ids.some(id => !categoriesRef.current.some(category => category.id === id))) {
      throw new Error('A category no longer exists. Refresh before reordering.');
    }
    await persistCategoryOrder(db, uid, ids);
  };

  // Reassign records first. A failure keeps the source available for a retry.
  const mergeCategories = async (sourceId: string, targetId: string): Promise<void> => {
    if (!uid) throw new Error('A signed-in workspace is required.');
    await persistCategoryMerge(db, uid, sourceId, targetId);
  };

  const unassignAndArchiveCategory = async (sourceId: string): Promise<void> => {
    if (!uid) throw new Error('A signed-in workspace is required.');
    await persistCategoryUnassignAndArchive(db, uid, sourceId);
  };

  const deleteCategory = async (
    sourceId: string,
    options?: { targetCategoryId?: string | null },
  ): Promise<void> => {
    if (!uid) throw new Error('A signed-in workspace is required.');
    await persistCategoryDelete(db, uid, sourceId, options);
  };

  const actionsRef = useRef<Record<string, unknown>>({});
  actionsRef.current = {
    getCategory,
    addCategory,
    editCategory,
    archiveCategory,
    unarchiveCategory,
    reorderCategories,
    mergeCategories,
    unassignAndArchiveCategory,
    deleteCategory,
  };
  const [getAction] = useState(() => createLatestActionMap(() => actionsRef.current));

  return useMemo(() => ({
    categories: activeCategories,
    allCategories: categories,
    subjects,
    loading,
    error,
    getCategory: getAction('getCategory') as typeof getCategory,
    addCategory: getAction('addCategory') as typeof addCategory,
    editCategory: getAction('editCategory') as typeof editCategory,
    archiveCategory: getAction('archiveCategory') as typeof archiveCategory,
    unarchiveCategory: getAction('unarchiveCategory') as typeof unarchiveCategory,
    reorderCategories: getAction('reorderCategories') as typeof reorderCategories,
    mergeCategories: getAction('mergeCategories') as typeof mergeCategories,
    unassignAndArchiveCategory: getAction('unassignAndArchiveCategory') as typeof unassignAndArchiveCategory,
    deleteCategory: getAction('deleteCategory') as typeof deleteCategory,
  }), [activeCategories, categories, subjects, loading, error, getAction]);
}

const CategoriesContext = createContext<ReturnType<typeof useCategoriesState> | null>(null);
export function CategoriesProvider({ children }: { children: ReactNode }) {
  const value = useCategoriesState();
  return createElement(CategoriesContext.Provider, { value }, children);
}
export function useCategories() {
  const value = useContext(CategoriesContext);
  if (!value) throw new Error("useCategories requires CategoriesProvider");
  return value;
}
