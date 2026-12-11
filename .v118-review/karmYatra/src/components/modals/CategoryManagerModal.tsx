import { CaptureDialog } from '../capture/CaptureDialog';
import React, { useState } from 'react';
import {
  X,
  Tag,
  Plus,
  Check,
  Edit2,
  Trash2,
  Archive,
  AlertTriangle,
} from 'lucide-react';
import { useCategories } from '../../hooks/useCategories';
import { useSettings } from '@/context/SettingsContext';
import { Category } from '../../types/categories';
import { CATEGORY_COLOR_PALETTE, CATEGORY_ICON_MAP, getCategoryIconComponent } from '@/utils/categoryAppearance';
import { toast } from '@/lib/toast';

interface CategoryManagerModalProps {
  isOpen: boolean;
  selectedCategoryId?: string | null;
  initialCreateOpen?: boolean;
  onClose: () => void;
  onSelectCategory: (categoryId: string | null) => void;
}

export function CategoryManagerModal({
  isOpen,
  selectedCategoryId,
  initialCreateOpen = false,
  onClose,
  onSelectCategory,
}: CategoryManagerModalProps) {
  const {
    categories,
    addCategory,
    editCategory,
    deleteCategory,
    mergeCategories,
    unassignAndArchiveCategory,
  } = useCategories();
  const { settings, updateSetting } = useSettings();

  const [isEditing, setIsEditing] = useState(false);
  const [editingCatId, setEditingCatId] = useState<string | null>(null);
  const [name, setName] = useState('');
  const [color, setColor] = useState('#8b5cf6');
  const [icon, setIcon] = useState('Bookmark');
  const [isSubject, setIsSubject] = useState(false);

  const [confirmDeleteCat, setConfirmDeleteCat] = useState<Category | null>(null);
  const [deleteTargetId, setDeleteTargetId] = useState<string>('');
  const [submitting, setSubmitting] = useState(false);

  React.useEffect(() => {
    if (isOpen && initialCreateOpen) {
      setEditingCatId(null);
      setName('');
      setColor('#8b5cf6');
      setIcon('Bookmark');
      setIsSubject(false);
      setIsEditing(true);
    } else if (!isOpen) {
      setIsEditing(false);
      setEditingCatId(null);
    }
  }, [isOpen, initialCreateOpen]);

  const syncDefaultSubject = (removedId: string, targetId?: string | null) => {
    if (settings.defaultSubject === removedId) {
      void updateSetting('defaultSubject', targetId || 'other');
    }
  };

  const startCreate = () => {
    setEditingCatId(null);
    setName('');
    setColor('#8b5cf6');
    setIcon('Bookmark');
    setIsSubject(false);
    setIsEditing(true);
  };

  const startEdit = (cat: Category, e: React.MouseEvent) => {
    e.stopPropagation();
    setEditingCatId(cat.id);
    setName(cat.name);
    setColor(cat.color || '#8b5cf6');
    setIcon(cat.icon || 'Bookmark');
    setIsSubject(Boolean(cat.isSubject));
    setIsEditing(true);
  };

  const handleSaveForm = async (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = name.trim();
    if (!trimmed) {
      toast.error('Please enter a category name');
      return;
    }

    setSubmitting(true);
    try {
      if (editingCatId) {
        await editCategory(editingCatId, {
          name: trimmed,
          color,
          icon,
          isSubject,
        });
        toast.success(`Updated "${trimmed}"`);
      } else {
        const created = await addCategory({
          name: trimmed,
          color,
          icon,
          isSubject,
        });
        onSelectCategory(created.id);
        toast.success(`Created category "${trimmed}"`);
      }
      setIsEditing(false);
    } catch (err: unknown) {
      toast.error(err instanceof Error ? err.message : 'Failed to save category');
    } finally {
      setSubmitting(false);
    }
  };

  const handleDeletePermanently = async (cat: Category) => {
    setSubmitting(true);
    try {
      const targetId = deleteTargetId && deleteTargetId !== cat.id ? deleteTargetId : null;
      await deleteCategory(cat.id, { targetCategoryId: targetId });
      syncDefaultSubject(cat.id, targetId);
      toast.success(`Permanently deleted "${cat.name}"`);
      if (selectedCategoryId === cat.id) {
        onSelectCategory(targetId);
      }
      setConfirmDeleteCat(null);
      setDeleteTargetId('');
    } catch (err: unknown) {
      toast.error(err instanceof Error ? err.message : 'Failed to delete category');
    } finally {
      setSubmitting(false);
    }
  };

  const handleArchiveOnly = async (cat: Category) => {
    setSubmitting(true);
    try {
      const targetId = deleteTargetId && deleteTargetId !== cat.id ? deleteTargetId : '';
      if (targetId) {
        await mergeCategories(cat.id, targetId);
      } else {
        await unassignAndArchiveCategory(cat.id);
      }
      syncDefaultSubject(cat.id, targetId || null);
      toast.success(`Category "${cat.name}" archived`);
      if (selectedCategoryId === cat.id) {
        onSelectCategory(targetId || null);
      }
      setConfirmDeleteCat(null);
      setDeleteTargetId('');
    } catch (err: unknown) {
      toast.error(err instanceof Error ? err.message : 'Failed to archive category');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <CaptureDialog
      open={isOpen}
      onClose={onClose}
      title="Task category"
      className="app-popup-surface max-w-lg max-h-[90dvh] overflow-y-auto rounded-3xl border border-border/80 bg-card p-6 shadow-2xl space-y-5"
    >
      {/* Header */}
      <div className="flex items-center justify-between pb-3 border-b border-border/50">
        <div className="flex items-center gap-2.5">
          <div className="p-2 rounded-xl bg-primary/15 text-primary">
            <Tag className="w-5 h-5" />
          </div>
          <div>
            <h2 id="category-manager-title" className="text-base font-bold text-foreground">
              {isEditing
                ? editingCatId
                  ? 'Edit Category'
                  : 'New Category'
                : 'Select & Manage Categories'}
            </h2>
            <p className="text-xs text-muted-foreground">
              {isEditing
                ? 'Customize color, icon, and focus tracking'
                : 'Assign, edit, archive, or delete categories'}
            </p>
          </div>
        </div>
        <button
          type="button"
          onClick={onClose}
          className="p-1.5 rounded-xl text-muted-foreground hover:text-foreground hover:bg-muted transition"
          aria-label="Close modal"
        >
          <X className="w-4 h-4" />
        </button>
      </div>

      {/* Delete / Archive Confirmation Warning */}
      {confirmDeleteCat && (
        <div className="p-4 rounded-2xl border border-rose-500/30 bg-rose-500/10 space-y-3">
          <div className="flex items-center gap-2 text-rose-500 dark:text-rose-400 font-bold text-xs">
            <AlertTriangle className="w-4 h-4 shrink-0" />
            <span>Remove &ldquo;{confirmDeleteCat.name}&rdquo;?</span>
          </div>
          <p className="text-xs text-muted-foreground">
            Choose where to move linked tasks and focus sessions, or leave them <strong>Uncategorized</strong>.
          </p>
          <select
            value={deleteTargetId}
            onChange={(e) => setDeleteTargetId(e.target.value)}
            aria-label="Reassign linked items to"
            className="w-full h-9 px-2.5 rounded-xl border border-border bg-background text-xs text-foreground"
          >
            <option value="">Uncategorized</option>
            {categories
              .filter((c) => c.id !== confirmDeleteCat.id)
              .map((c) => (
                <option key={c.id} value={c.id}>
                  {c.name}
                </option>
              ))}
          </select>
          <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
            <button
              type="button"
              disabled={submitting}
              onClick={() => handleArchiveOnly(confirmDeleteCat)}
              className="inline-flex items-center gap-1 py-1.5 px-2.5 rounded-lg text-xs text-muted-foreground hover:text-foreground hover:bg-muted/70 disabled:opacity-50"
            >
              <Archive className="w-3.5 h-3.5" />
              Archive instead
            </button>
            <div className="flex items-center gap-2">
              <button
                type="button"
                disabled={submitting}
                onClick={() => {
                  setConfirmDeleteCat(null);
                  setDeleteTargetId('');
                }}
                className="py-1.5 px-3 rounded-lg border border-border text-xs text-foreground hover:bg-muted disabled:opacity-50"
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={submitting}
                onClick={() => handleDeletePermanently(confirmDeleteCat)}
                className="py-1.5 px-3 rounded-lg bg-rose-600 hover:bg-rose-700 text-white text-xs font-bold disabled:opacity-50"
              >
                {submitting ? 'Deleting…' : 'Delete Permanently'}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Form View: Create / Edit Category */}
      {isEditing ? (
        <form onSubmit={handleSaveForm} className="space-y-4">
          <div className="space-y-1.5">
            <label className="text-xs font-semibold text-foreground">
              Category Title
            </label>
            <input
              type="text"
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder="e.g. Biology, Client Work, Writing..."
              autoFocus
              className="w-full h-10 px-3.5 rounded-xl border border-border bg-background text-sm font-medium text-foreground placeholder:text-muted-foreground/60 focus:outline-none focus:border-primary"
            />
          </div>

          <div className="space-y-1.5">
            <label className="text-xs font-semibold text-foreground">
              Theme Color
            </label>
            <div className="flex flex-wrap gap-2">
              {CATEGORY_COLOR_PALETTE.map((c) => {
                const isSelected = color.toLowerCase() === c.toLowerCase();
                return (
                  <button
                    key={c}
                    type="button"
                    onClick={() => setColor(c)}
                    style={{ backgroundColor: c }}
                    className={`w-7 h-7 rounded-xl transition-transform flex items-center justify-center ${
                      isSelected
                        ? 'ring-2 ring-offset-2 ring-foreground scale-110 shadow-md'
                        : 'opacity-85 hover:opacity-100 hover:scale-105'
                    }`}
                  >
                    {isSelected && <Check className="w-3.5 h-3.5 text-white stroke-[3]" />}
                  </button>
                );
              })}
            </div>
          </div>

          <div className="space-y-1.5">
            <label className="text-xs font-semibold text-foreground">
              Icon Glyph
            </label>
            <div className="grid grid-cols-8 gap-1.5">
              {Object.keys(CATEGORY_ICON_MAP).map((iconKey) => {
                const IconComp = CATEGORY_ICON_MAP[iconKey];
                const isSelected = icon === iconKey;
                return (
                  <button
                    key={iconKey}
                    type="button"
                    onClick={() => setIcon(iconKey)}
                    title={iconKey}
                    className={`p-2 rounded-xl border flex items-center justify-center transition ${
                      isSelected
                        ? 'border-primary bg-primary/15 text-primary font-bold'
                        : 'border-border/60 bg-muted/20 text-muted-foreground hover:text-foreground'
                    }`}
                  >
                    <IconComp className="w-4 h-4" />
                  </button>
                );
              })}
            </div>
          </div>

          <label className="flex items-center gap-2.5 p-3 rounded-xl border border-border/60 bg-muted/20 cursor-pointer">
            <input
              type="checkbox"
              checked={isSubject}
              onChange={(e) => setIsSubject(e.target.checked)}
              className="rounded border-border text-primary focus:ring-primary"
            />
            <div className="text-xs">
              <span className="font-semibold text-foreground block">
                Track in Focus Timer Analytics
              </span>
              <span className="text-[11px] text-muted-foreground">
                Shows in study subject filters &amp; time allocation graphs.
              </span>
            </div>
          </label>

          <div className="flex items-center gap-2 pt-2 border-t border-border/50">
            <button
              type="button"
              onClick={() => setIsEditing(false)}
              className="flex-1 py-2.5 rounded-xl border border-border text-xs font-semibold text-foreground hover:bg-muted"
            >
              Back to List
            </button>
            <button
              type="submit"
              disabled={submitting}
              className="flex-1 py-2.5 rounded-xl bg-primary hover:bg-primary/90 text-primary-foreground text-xs font-bold transition flex items-center justify-center gap-1.5 shadow-sm disabled:opacity-50"
            >
              <Check className="w-4 h-4" />
              {submitting ? 'Saving…' : editingCatId ? 'Save Changes' : 'Create Category'}
            </button>
          </div>
        </form>
      ) : (
        <div className="space-y-4">
          <div className="flex items-center justify-between">
            <span className="text-xs font-semibold text-muted-foreground">
              Active Categories ({categories.length})
            </span>
            <button
              type="button"
              onClick={startCreate}
              className="py-1.5 px-3 rounded-xl bg-primary hover:bg-primary/90 text-primary-foreground text-xs font-bold transition flex items-center gap-1.5 shadow-sm"
            >
              <Plus className="w-3.5 h-3.5" /> New Category
            </button>
          </div>

          <button
            type="button"
            onClick={() => {
              onSelectCategory(null);
              onClose();
            }}
            className={`w-full p-3 rounded-2xl border text-left text-xs transition flex items-center justify-between ${
              !selectedCategoryId
                ? 'border-primary bg-primary/10 text-primary font-bold'
                : 'border-border/60 bg-muted/10 text-foreground hover:bg-muted/40'
            }`}
          >
            <div className="flex items-center gap-2.5">
              <div className="w-7 h-7 rounded-lg bg-muted flex items-center justify-center text-muted-foreground text-xs font-mono">
                Ø
              </div>
              <div>
                <span className="font-semibold block">Uncategorized</span>
                <span className="text-[10px] text-muted-foreground">
                  No category assigned
                </span>
              </div>
            </div>
            {!selectedCategoryId && <Check className="w-4 h-4 text-primary" />}
          </button>

          <div className="space-y-2 max-h-72 overflow-y-auto pr-1">
            {categories.map((cat) => {
              const IconComp = getCategoryIconComponent(cat.icon);
              const isSelected = selectedCategoryId === cat.id;

              return (
                <div
                  key={cat.id}
                  onClick={() => {
                    onSelectCategory(cat.id);
                    onClose();
                  }}
                  className={`group w-full p-2.5 rounded-2xl border text-left text-xs transition flex items-center justify-between cursor-pointer ${
                    isSelected
                      ? 'border-primary bg-primary/10 text-foreground font-semibold shadow-sm'
                      : 'border-border/60 bg-muted/20 text-foreground hover:bg-muted/50'
                  }`}
                >
                  <div className="flex items-center gap-2.5 min-w-0">
                    <div
                      className="w-8 h-8 rounded-xl flex items-center justify-center text-white shrink-0 shadow-sm"
                      style={{ backgroundColor: cat.color || '#8b5cf6' }}
                    >
                      <IconComp className="w-4 h-4" />
                    </div>
                    <div className="min-w-0">
                      <span className="font-bold text-xs truncate block">
                        {cat.name}
                      </span>
                      {cat.isSubject && (
                        <span className="text-[10px] text-muted-foreground">
                          Focus subject
                        </span>
                      )}
                    </div>
                  </div>

                  <div className="flex items-center gap-1 shrink-0 ml-2">
                    {isSelected && (
                      <Check className="w-4 h-4 text-primary mr-1" />
                    )}
                    <button
                      type="button"
                      onClick={(e) => startEdit(cat, e)}
                      title={`Edit ${cat.name}`}
                      aria-label={`Edit ${cat.name}`}
                      className="p-1.5 rounded-lg text-muted-foreground hover:text-foreground hover:bg-muted sm:opacity-0 sm:group-hover:opacity-100 focus-visible:opacity-100 transition"
                    >
                      <Edit2 className="w-3.5 h-3.5" />
                    </button>
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        setConfirmDeleteCat(cat);
                        setDeleteTargetId('');
                      }}
                      title={`Delete ${cat.name}`}
                      aria-label={`Delete ${cat.name}`}
                      className="p-1.5 rounded-lg text-muted-foreground hover:text-rose-500 hover:bg-rose-500/15 sm:opacity-0 sm:group-hover:opacity-100 focus-visible:opacity-100 transition"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      )}
    </CaptureDialog>
  );
}
