import React, { useState } from "react";
import {
  Tag,
  Plus,
  Trash2,
  Archive,
  RotateCcw,
  GitMerge,
  Check,
  Edit2,
  Bookmark,
} from "lucide-react";
import { useCategories } from "../../hooks/useCategories";
import { Category } from "../../types/categories";
import { Input } from "@/components/ui/input";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Switch } from "@/components/ui/switch";
import { toast } from "@/lib/toast";

const PRESET_COLORS = [
  "#3b82f6", // Blue
  "#10b981", // Emerald
  "#f59e0b", // Amber
  "#8b5cf6", // Purple
  "#ec4899", // Pink
  "#06b6d4", // Cyan
  "#f43f5e", // Rose
  "#84cc16", // Lime
];

export function CategoryManager() {
  const {
    allCategories,
    addCategory,
    editCategory,
    archiveCategory,
    unarchiveCategory,
    mergeCategories,
  } = useCategories();

  const [newName, setNewName] = useState("");
  const [newColor, setNewColor] = useState(PRESET_COLORS[0]);
  const [newIsSubject, setNewIsSubject] = useState(true);
  const [showArchived, setShowArchived] = useState(false);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [editName, setEditName] = useState("");
  const [mergeSourceId, setMergeSourceId] = useState<string | null>(null);
  const [mergeTargetId, setMergeTargetId] = useState<string>("");

  const activeCategories = allCategories.filter((c) => !c.archivedAt);
  const archivedCategories = allCategories.filter((c) => Boolean(c.archivedAt));

  const handleCreate = async (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = newName.trim();
    if (!trimmed) return;

    try {
      await addCategory({
        name: trimmed,
        color: newColor,
        isSubject: newIsSubject,
        icon: "Bookmark",
      });
      setNewName("");
      toast.success(`Category "${trimmed}" created`);
    } catch (err: any) {
      toast.error(err?.message || "Failed to create category");
    }
  };

  const handleSaveEdit = async (id: string) => {
    const trimmed = editName.trim();
    if (!trimmed) {
      setEditingId(null);
      return;
    }
    try {
      await editCategory(id, { name: trimmed });
      setEditingId(null);
      toast.success("Category updated");
    } catch (err: any) {
      toast.error(err?.message || "Failed to update category");
    }
  };

  const handleMerge = async () => {
    if (!mergeSourceId || !mergeTargetId) return;
    try {
      await mergeCategories(mergeSourceId, mergeTargetId);
      toast.success("Categories merged successfully");
      setMergeSourceId(null);
      setMergeTargetId("");
    } catch (err: any) {
      toast.error(err?.message || "Failed to merge categories");
    }
  };

  return (
    <div className="app-panel p-5 space-y-5">
      <div className="flex items-center justify-between pb-3 border-b border-border/40">
        <div>
          <h4 className="font-semibold text-sm text-foreground flex items-center gap-2">
            <Tag className="w-4 h-4 text-primary" />
            Shared Categories Ecosystem
          </h4>
          <p className="text-xs text-muted-foreground mt-0.5">
            Used across tasks, segments, habits, Focus sessions, and analytics.
          </p>
        </div>
        <button
          type="button"
          onClick={() => setShowArchived(!showArchived)}
          className="text-xs text-muted-foreground hover:text-foreground font-medium transition"
        >
          {showArchived ? "Hide Archived" : `Archived (${archivedCategories.length})`}
        </button>
      </div>

      {/* Add Category Form */}
      <form onSubmit={handleCreate} className="space-y-3">
        <span className="text-xs font-bold text-foreground block">
          Add New Category
        </span>
        <div className="flex flex-wrap items-center gap-2.5">
          <Input
            type="text"
            value={newName}
            onChange={(e) => setNewName(e.target.value)}
            placeholder="Category name (e.g. Work, Learning, Personal...)"
            className="flex-1 min-w-[180px] h-9 text-xs"
          />

          {/* Color Picker palette */}
          <div className="flex items-center gap-1">
            {PRESET_COLORS.map((c) => (
              <button
                key={c}
                type="button"
                aria-label={`Color ${c}`}
                onClick={() => setNewColor(c)}
                className="w-5 h-5 rounded-full border border-black/20 flex items-center justify-center transition"
                style={{ backgroundColor: c }}
              >
                {newColor === c && <Check className="w-3 h-3 text-white" />}
              </button>
            ))}
          </div>

          <label className="flex items-center gap-2 text-xs text-muted-foreground cursor-pointer select-none">
            <Switch
              checked={newIsSubject}
              onCheckedChange={setNewIsSubject}
              aria-label="Focus Area"
            />
            <span>Focus Area</span>
          </label>

          <button
            type="submit"
            disabled={!newName.trim()}
            className="px-3.5 py-2 rounded-xl bg-primary text-primary-foreground text-xs font-bold hover:bg-primary/90 transition shadow-sm disabled:opacity-40 flex items-center gap-1"
          >
            <Plus className="w-3.5 h-3.5" />
            <span>Create</span>
          </button>
        </div>
      </form>

      {/* Active Categories List */}
      <div className="space-y-2">
        <span className="text-xs font-bold uppercase tracking-wider text-muted-foreground block">
          Active Categories ({activeCategories.length})
        </span>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
          {activeCategories.map((cat) => {
            const isEditing = editingId === cat.id;
            return (
              <div
                key={cat.id}
                className="app-row flex items-center justify-between gap-3 text-xs"
              >
                <div className="flex items-center gap-2.5 min-w-0 flex-1 pr-2">
                  <span
                    className="w-3 h-3 rounded-full shrink-0"
                    style={{ backgroundColor: cat.color }}
                  />

                  {isEditing ? (
                    <Input
                      autoFocus
                      type="text"
                      value={editName}
                      onChange={(e) => setEditName(e.target.value)}
                      onKeyDown={(e) => {
                        if (e.key === "Enter") handleSaveEdit(cat.id);
                        if (e.key === "Escape") setEditingId(null);
                      }}
                      onBlur={() => handleSaveEdit(cat.id)}
                      className="h-7 px-2 text-xs font-semibold"
                    />
                  ) : (
                    <div className="min-w-0">
                      <span className="font-semibold text-foreground truncate block">
                        {cat.name}
                      </span>
                      {cat.isSubject && (
                        <span className="text-[10px] text-primary/80 font-medium">
                          Focus Area
                        </span>
                      )}
                    </div>
                  )}
                </div>

                <div className="flex items-center gap-1 shrink-0">
                  <button
                    type="button"
                    onClick={() => {
                      setEditingId(cat.id);
                      setEditName(cat.name);
                    }}
                    className="p-1.5 rounded-lg text-muted-foreground hover:text-foreground transition"
                    title="Rename category"
                  >
                    <Edit2 className="w-3.5 h-3.5" />
                  </button>

                  <button
                    type="button"
                    onClick={() => {
                      setMergeSourceId(cat.id);
                      setMergeTargetId(
                        activeCategories.find((c) => c.id !== cat.id)?.id || ""
                      );
                    }}
                    className="p-1.5 rounded-lg text-muted-foreground hover:text-foreground transition"
                    title="Merge into another category"
                  >
                    <GitMerge className="w-3.5 h-3.5" />
                  </button>

                  <button
                    type="button"
                    onClick={() => { void archiveCategory(cat.id).catch(err => toast.error(err?.message || "Failed to archive category")); }}
                    className="p-1.5 rounded-lg text-muted-foreground hover:text-rose-400 transition"
                    title="Archive category"
                  >
                    <Archive className="w-3.5 h-3.5" />
                  </button>
                </div>
              </div>
            );
          })}
        </div>
      </div>

      {/* Archived Categories List (if enabled) */}
      {showArchived && (
        <div className="space-y-2 pt-3 border-t border-border/40">
          <span className="text-xs font-bold uppercase tracking-wider text-muted-foreground block">
            Archived Categories ({archivedCategories.length})
          </span>
          {archivedCategories.length === 0 ? (
            <p className="text-xs text-muted-foreground italic">
              No archived categories.
            </p>
          ) : (
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
              {archivedCategories.map((cat) => (
                <div
                  key={cat.id}
                  className="app-row flex items-center justify-between gap-3 opacity-70 text-xs"
                >
                  <span className="text-muted-foreground font-medium">
                    {cat.name}
                  </span>
                  <button
                    type="button"
                    onClick={() => { void unarchiveCategory(cat.id).catch(err => toast.error(err?.message || "Failed to restore category")); }}
                    className="flex items-center gap-1 text-[11px] font-semibold text-primary hover:underline"
                  >
                    <RotateCcw className="w-3 h-3" />
                    Restore
                  </button>
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      {/* Merge Modal / Drawer */}
      {mergeSourceId && (
        <div className="app-glass-canvas fixed inset-0 z-50 flex items-center justify-center p-4 bg-background/80 surface-tint">
          <div className="app-glass-surface w-full max-w-md rounded-3xl border border-border bg-card p-5 shadow-2xl space-y-4">
            <h4 className="font-bold text-sm text-foreground flex items-center gap-2">
              <GitMerge className="w-4 h-4 text-primary" />
              Merge Category &ldquo;{allCategories.find((c) => c.id === mergeSourceId)?.name}&rdquo;
            </h4>
            <p className="text-xs text-muted-foreground leading-relaxed">
              Tasks and recorded focus sessions in this category will move to the selected
              category. The original category is archived after the move succeeds.
            </p>

            <div>
              <label className="text-xs font-semibold text-foreground block mb-1.5">
                Target Category:
              </label>
              <Select value={mergeTargetId} onValueChange={setMergeTargetId}>
                <SelectTrigger className="w-full h-9 text-xs app-control" aria-label="Target Category">
                  <SelectValue placeholder="Choose target category" />
                </SelectTrigger>
                <SelectContent>
                  {activeCategories
                    .filter((c) => c.id !== mergeSourceId && Boolean(c.id))
                    .map((c) => (
                      <SelectItem key={c.id} value={c.id}>
                        {c.name}
                      </SelectItem>
                    ))}
                </SelectContent>
              </Select>
            </div>

            <div className="flex items-center justify-end gap-2 pt-2 border-t border-border/40">
              <button
                type="button"
                onClick={() => setMergeSourceId(null)}
                className="px-3 py-1.5 rounded-xl text-xs font-medium text-muted-foreground hover:text-foreground"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={handleMerge}
                className="px-4 py-2 rounded-xl bg-primary text-primary-foreground text-xs font-bold hover:bg-primary/90 transition shadow-sm"
              >
                Confirm Merge
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
