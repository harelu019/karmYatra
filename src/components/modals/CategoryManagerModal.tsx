import { CaptureDialog } from '../capture/CaptureDialog';
import React, { useState } from 'react';
import {
  X,
  Tag,
  Plus,
  Check,
  Edit2,
  Trash2,
  Bookmark,
  BookOpen,
  Code,
  Dumbbell,
  Palette,
  Brain,
  Atom,
  Heart,
  Sparkles,
  Calculator,
  Music,
  Globe,
  Compass,
  Target,
  Coffee,
  Laptop,
  AlertTriangle,
} from 'lucide-react';
import { useCategories } from '../../hooks/useCategories';
import { Category } from '../../types/categories';
import { toast } from '@/lib/toast';

interface CategoryManagerModalProps {
  isOpen: boolean;
  selectedCategoryId?: string | null;
  onClose: () => void;
  onSelectCategory: (categoryId: string | null) => void;
}

const ICON_MAP: Record<string, React.ComponentType<{ className?: string }>> = {
  Bookmark,
  BookOpen,
  Code,
  Dumbbell,
  Palette,
  Brain,
  Atom,
  Heart,
  Sparkles,
  Calculator,
  Music,
  Globe,
  Compass,
  Target,
  Coffee,
  Laptop,
};

const COLOR_PALETTE = [
  '#8b5cf6', // Violet
  '#6366f1', // Indigo
  '#3b82f6', // Blue
  '#06b6d4', // Cyan
  '#14b8a6', // Teal
  '#10b981', // Emerald
  '#84cc16', // Lime
  '#f59e0b', // Amber
  '#f97316', // Orange
  '#ef4444', // Red
  '#ec4899', // Pink
  '#64748b', // Slate
];

export function CategoryManagerModal({
  isOpen,
  selectedCategoryId,
  onClose,
  onSelectCategory,
}: CategoryManagerModalProps) {
  const { categories, addCategory, editCategory, mergeCategories, unassignAndArchiveCategory } = useCategories();

  const [isEditing, setIsEditing] = useState(false);
  const [editingCatId, setEditingCatId] = useState<string | null>(null);
  const [name, setName] = useState('');
  const [color, setColor] = useState('#8b5cf6');
  const [icon, setIcon] = useState('Bookmark');
  const [isSubject, setIsSubject] = useState(false);

  const [confirmDeleteCat, setConfirmDeleteCat] = useState<Category | null>(null);
  const [deleteTargetId, setDeleteTargetId] = useState<string>('');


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
    } catch (err: any) {
      toast.error(err?.message || 'Failed to save category');
    }
  };

  const handleDelete = async (cat: Category) => {
    try {
      const targetId = deleteTargetId && deleteTargetId !== cat.id ? deleteTargetId : '';
      if (targetId) {
        await mergeCategories(cat.id, targetId);
      } else {
        await unassignAndArchiveCategory(cat.id);
      }
      toast.success(`Category "${cat.name}" removed`);
      if (selectedCategoryId === cat.id) {
        onSelectCategory(targetId || null);
      }
      setConfirmDeleteCat(null);
      setDeleteTargetId('');
    } catch (err: unknown) {
      toast.error(err instanceof Error ? err.message : 'Failed to delete category');
    }
  };

  return (
    <CaptureDialog open={isOpen} onClose={onClose} title="Task category" className="app-popup-surface max-w-lg max-h-[90vh] overflow-y-auto rounded-3xl border border-border/80 bg-card p-6 shadow-2xl space-y-5">
        {/* Header */}
        <div className="flex items-center justify-between pb-3 border-b border-border/50">
          <div className="flex items-center gap-2">
            <div className="p-2 rounded-xl bg-purple-500/15 text-purple-500">
              <Tag className="w-5 h-5" />
            </div>
            <div>
              <h2 id="category-manager-title" className="text-base font-bold text-foreground">
                {isEditing
                  ? editingCatId
                    ? 'Edit Category'
                    : 'New Custom Category'
                  : 'Select & Manage Categories'}
              </h2>
              <p className="text-xs text-muted-foreground">
                {isEditing
                  ? 'Customize color, icon, and focus tracking'
                  : 'Assign, create, or modify task categories'}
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

        {/* Delete Confirmation Warning */}
        {confirmDeleteCat && (
          <div className="p-4 rounded-2xl border border-rose-500/30 bg-rose-500/10 space-y-3 animate-in fade-in">
            <div className="flex items-center gap-2 text-rose-400 font-bold text-xs">
              <AlertTriangle className="w-4 h-4 shrink-0" />
              <span>Delete &quot;{confirmDeleteCat.name}&quot;?</span>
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
            <div className="flex items-center justify-end gap-2 pt-1">
              <button
                type="button"
                onClick={() => {
                  setConfirmDeleteCat(null);
                  setDeleteTargetId('');
                }}
                className="py-1.5 px-3 rounded-lg border border-border text-xs text-foreground hover:bg-muted"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={() => handleDelete(confirmDeleteCat)}
                className="py-1.5 px-3 rounded-lg bg-rose-600 hover:bg-rose-700 text-white text-xs font-bold"
              >
                Confirm Delete
              </button>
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
                className="w-full h-10 px-3.5 rounded-xl border border-border bg-background text-sm font-medium text-foreground placeholder:text-muted-foreground/60 focus:outline-none focus:border-purple-500"
              />
            </div>

            {/* Color Palette */}
            <div className="space-y-1.5">
              <label className="text-xs font-semibold text-foreground">
                Theme Color
              </label>
              <div className="flex flex-wrap gap-2">
                {COLOR_PALETTE.map((c) => {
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

            {/* Icon Picker */}
            <div className="space-y-1.5">
              <label className="text-xs font-semibold text-foreground">
                Icon Glyph
              </label>
              <div className="grid grid-cols-8 gap-1.5">
                {Object.keys(ICON_MAP).map((iconKey) => {
                  const IconComp = ICON_MAP[iconKey];
                  const isSelected = icon === iconKey;
                  return (
                    <button
                      key={iconKey}
                      type="button"
                      onClick={() => setIcon(iconKey)}
                      title={iconKey}
                      className={`p-2 rounded-xl border flex items-center justify-center transition ${
                        isSelected
                          ? 'border-purple-500 bg-purple-500/15 text-purple-400 font-bold'
                          : 'border-border/60 bg-muted/20 text-muted-foreground hover:text-foreground'
                      }`}
                    >
                      <IconComp className="w-4 h-4" />
                    </button>
                  );
                })}
              </div>
            </div>

            {/* Subject Toggle */}
            <label className="flex items-center gap-2.5 p-3 rounded-xl border border-border/60 bg-muted/20 cursor-pointer">
              <input
                type="checkbox"
                checked={isSubject}
                onChange={(e) => setIsSubject(e.target.checked)}
                className="rounded border-border text-purple-500 focus:ring-purple-500"
              />
              <div className="text-xs">
                <span className="font-semibold text-foreground block">
                  Track in Focus Timer Analytics
                </span>
                <span className="text-[11px] text-muted-foreground">
                  Shows in study subject filters & time allocation graphs.
                </span>
              </div>
            </label>

            {/* Form Actions */}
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
                className="flex-1 py-2.5 rounded-xl bg-purple-600 hover:bg-purple-700 text-white text-xs font-bold transition flex items-center justify-center gap-1.5 shadow-md shadow-purple-500/20"
              >
                <Check className="w-4 h-4" />
                {editingCatId ? 'Save Changes' : 'Create Category'}
              </button>
            </div>
          </form>
        ) : (
          /* List & Selection View */
          <div className="space-y-4">
            <div className="flex items-center justify-between">
              <span className="text-xs font-semibold text-muted-foreground uppercase tracking-wider">
                Active Categories ({categories.length})
              </span>
              <button
                type="button"
                onClick={startCreate}
                className="py-1.5 px-3 rounded-xl bg-purple-600 hover:bg-purple-700 text-white text-xs font-bold transition flex items-center gap-1.5 shadow-sm"
              >
                <Plus className="w-3.5 h-3.5" /> New Category
              </button>
            </div>

            {/* None Option */}
            <button
              type="button"
              onClick={() => {
                onSelectCategory(null);
                onClose();
              }}
              className={`w-full p-3 rounded-2xl border text-left text-xs transition flex items-center justify-between ${
                !selectedCategoryId
                  ? 'border-purple-500 bg-purple-500/10 text-purple-400 font-bold'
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
              {!selectedCategoryId && <Check className="w-4 h-4 text-purple-400" />}
            </button>

            {/* Categories List */}
            <div className="space-y-2 max-h-72 overflow-y-auto pr-1">
              {categories.map((cat) => {
                const IconComp = ICON_MAP[cat.icon || 'Bookmark'] || Tag;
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
                        ? 'border-purple-500 bg-purple-500/10 text-foreground font-semibold shadow-sm'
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
                      <div className="truncate">
                        <div className="flex items-center gap-1.5">
                          <span className="font-bold text-xs truncate">
                            {cat.name}
                          </span>
                          {cat.isSubject && (
                            <span className="text-[9px] px-1.5 py-0.2 rounded-md bg-purple-500/20 text-purple-400 font-mono">
                              Subject
                            </span>
                          )}
                        </div>
                      </div>
                    </div>

                    <div className="flex items-center gap-1 shrink-0 ml-2">
                      {isSelected && (
                        <Check className="w-4 h-4 text-purple-500 mr-1" />
                      )}
                      <button
                        type="button"
                        onClick={(e) => startEdit(cat, e)}
                        title="Edit category"
                        className="p-1.5 rounded-lg text-muted-foreground hover:text-foreground hover:bg-muted opacity-0 group-hover:opacity-100 transition"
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
                        title="Delete category"
                        className="p-1.5 rounded-lg text-rose-400 hover:text-rose-300 hover:bg-rose-500/15 opacity-0 group-hover:opacity-100 transition"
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
