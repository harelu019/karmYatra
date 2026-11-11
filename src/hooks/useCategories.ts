import { createContext, createElement, useContext, type ReactNode } from "react";
import { useEffect, useState, useMemo, useCallback, useRef } from "react";
import {
  collection,
  onSnapshot,
  setDoc,
  updateDoc,
  doc,
  query,
  orderBy,
  getDocs,
  writeBatch,
  where,
} from "@/lib/dataStore";
import { db } from "../lib/firebase";
import { useAuth } from "../context/AuthContext";
import { localCache } from "../lib/localCache";
import { LOCAL_WORKSPACE_UID } from '@/lib/storage/localDatabase';
import { Category, DEFAULT_CATEGORIES } from "../types/categories";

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
  const categoryCreations = useRef(new Map<string, Promise<Category>>());

  // Sync with Firestore
  useEffect(() => {
    if (!uid) {
      setCategories(DEFAULT_CATEGORIES);
      setLoading(false);
      return;
    }

    const categoriesRef = collection(db, "users", uid, "categories");
    const q = query(categoriesRef, orderBy("order", "asc"));

    const unsubscribe = onSnapshot(
      q,
      async (snapshot) => {
        if (snapshot.empty) {
          // A cache-only empty snapshot is not proof that the account has no
          // remote categories. Keep usable defaults on screen, then wait for
          // server confirmation before creating remote documents.
          if (snapshot.metadata.fromCache && uid !== LOCAL_WORKSPACE_UID) {
            const cachedCategories = localCache.get<Category[]>(uid, 'categories');
            setCategories(cachedCategories && cachedCategories.length ? cachedCategories : DEFAULT_CATEGORIES);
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
            console.warn("Failed to seed default categories:", e);
          }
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
        setCategories(items);
        localCache.set(uid, "categories", items);
        setLoading(false);
      },
      (err) => {
        console.error("Error fetching categories:", err);
        setError(err.message);
        setLoading(false);
      }
    );

    return () => unsubscribe();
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
      const next = categoriesRef.current.some(item => item.id === newCategory.id) ? categoriesRef.current : [...categoriesRef.current, newCategory];
      categoriesRef.current = next; setCategories(next); localCache.set(uid, 'categories', next);
      return newCategory;
    })().finally(() => { categoryCreations.current.delete(key); });
    categoryCreations.current.set(key, creation);
    return creation;
  };

  const editCategory = async (
    id: string,
    updates: Partial<Omit<Category, "id" | "createdAt">>
  ): Promise<void> => {
    const nextList = categories.map((c) =>
      c.id === id ? { ...c, ...updates, updatedAt: new Date().toISOString() } : c
    );
    setCategories(nextList);
    if (uid) {
      localCache.set(uid, "categories", nextList);
      try {
        await updateDoc(doc(db, "users", uid, "categories", id), {
          ...updates,
          updatedAt: new Date().toISOString(),
        });
      } catch (e) {
        console.error("Error updating category:", e);
      }
    }
  };

  const archiveCategory = async (id: string): Promise<void> => {
    await editCategory(id, { archivedAt: new Date().toISOString() });
  };

  const unarchiveCategory = async (id: string): Promise<void> => {
    await editCategory(id, { archivedAt: null });
  };

  const reorderCategories = async (orderedIds: string[]): Promise<void> => {
    const nextList = [...categories];
    orderedIds.forEach((id, index) => {
      const idx = nextList.findIndex((c) => c.id === id);
      if (idx !== -1) {
        nextList[idx] = { ...nextList[idx], order: index };
      }
    });
    nextList.sort((a, b) => a.order - b.order);
    setCategories(nextList);

    if (uid) {
      localCache.set(uid, "categories", nextList);
      try {
        const batch = writeBatch(db);
        orderedIds.forEach((id, index) => {
          const docRef = doc(db, "users", uid, "categories", id);
          batch.update(docRef, { order: index });
        });
        await batch.commit();
      } catch (e) {
        console.error("Error reordering categories:", e);
      }
    }
  };

  // Merge source category into target category:
  // Re-points tasks and focus sessions from source to target, then archives source.
  const mergeCategories = async (
    sourceId: string,
    targetId: string
  ): Promise<void> => {
    if (sourceId === targetId) return;

    // Archive source
    await archiveCategory(sourceId);

    if (!uid) return;

    try {
      // Update tasks with sourceId
      const tasksRef = collection(db, "users", uid, "segmentTasks");
      const qTasks = query(tasksRef, where("categoryId", "==", sourceId));
      const taskSnaps = await getDocs(qTasks);
      if (!taskSnaps.empty) {
        const batch = writeBatch(db);
        taskSnaps.forEach((d) => {
          batch.update(d.ref, { categoryId: targetId });
        });
        await batch.commit();
      }

      // Update focus sessions with sourceId
      const sessionsRef = collection(db, "users", uid, "focusSessions");
      const qSessions = query(sessionsRef, where("categoryId", "==", sourceId));
      const sessionSnaps = await getDocs(qSessions);
      if (!sessionSnaps.empty) {
        const batch = writeBatch(db);
        sessionSnaps.forEach((d) => {
          batch.update(d.ref, { categoryId: targetId });
        });
        await batch.commit();
      }
    } catch (e) {
      console.error("Error updating documents during category merge:", e);
    }
  };

  return {
    categories: activeCategories,
    allCategories: categories,
    subjects,
    loading,
    error,
    getCategory,
    addCategory,
    editCategory,
    archiveCategory,
    unarchiveCategory,
    reorderCategories,
    mergeCategories,
  };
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
