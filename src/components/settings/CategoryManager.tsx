import React, { useMemo, useState } from "react";
import {
  AlertTriangle,
  Archive,
  Check,
  Edit2,
  GitMerge,
  Plus,
  RotateCcw,
  Tag,
  Trash2,
} from "lucide-react";
import { useCategories } from "../../hooks/useCategories";
import { useSettings } from "@/context/SettingsContext";
import { Category } from "../../types/categories";
import { CATEGORY_COLOR_PALETTE, CATEGORY_ICON_MAP, getCategoryIconComponent } from "@/utils/categoryAppearance";
import { Input } from "@/components/ui/input";
import { Button } from "@/components/ui/button";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Switch } from "@/components/ui/switch";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { toast } from "@/lib/toast";

export function CategoryManager() {
  const {
    allCategories,
    addCategory,
    editCategory,
    archiveCategory,
    unarchiveCategory,
    mergeCategories,
    deleteCategory,
  } = useCategories();
  const { settings, updateSetting } = useSettings();

  const [viewMode, setViewMode] = useState<"active" | "archived">("active");

  // Create / Edit dialog state
  const [editorOpen, setEditorOpen] = useState(false);
  const [editingCat, setEditingCat] = useState<Category | null>(null);
  const [draftName, setDraftName] = useState("");
  const [draftColor, setDraftColor] = useState<string>(CATEGORY_COLOR_PALETTE[0]);
  const [draftIcon, setDraftIcon] = useState<string>("Bookmark");
  const [draftIsSubject, setDraftIsSubject] = useState<boolean>(true);
  const [savingEditor, setSavingEditor] = useState(false);

  // Merge dialog state
  const [mergeSource, setMergeSource] = useState<Category | null>(null);
  const [mergeTargetId, setMergeTargetId] = useState<string>("");
  const [deleteSourceAfterMerge, setDeleteSourceAfterMerge] = useState(false);
  const [merging, setMerging] = useState(false);

  // Delete dialog state (active or archived category)
  const [deleteTarget, setDeleteTarget] = useState<Category | null>(null);
  const [deleteReassignId, setDeleteReassignId] = useState<string>("__none__");
  const [deleting, setDeleting] = useState(false);

  const activeCategories = useMemo(
    () => allCategories.filter((c) => !c.archivedAt),
    [allCategories],
  );
  const archivedCategories = useMemo(
    () => allCategories.filter((c) => Boolean(c.archivedAt)),
    [allCategories],
  );

  const syncDefaultSubjectIfRemoved = (removedId: string, replacementId?: string | null) => {
    if (settings.defaultSubject === removedId) {
      void updateSetting("defaultSubject", replacementId || "other");
    }
  };

  const openCreateDialog = () => {
    setEditingCat(null);
    setDraftName("");
    setDraftColor(CATEGORY_COLOR_PALETTE[0]);
    setDraftIcon("Bookmark");
    setDraftIsSubject(true);
    setEditorOpen(true);
  };

  const openEditDialog = (cat: Category) => {
    setEditingCat(cat);
    setDraftName(cat.name);
    setDraftColor(cat.color || CATEGORY_COLOR_PALETTE[0]);
    setDraftIcon(cat.icon || "Bookmark");
    setDraftIsSubject(Boolean(cat.isSubject));
    setEditorOpen(true);
  };

  const handleSaveEditor = async (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = draftName.trim();
    if (!trimmed) {
      toast.error("Please enter a category name");
      return;
    }
    const duplicate = activeCategories.find(
      (cat) => cat.id !== editingCat?.id && cat.name.trim().toLowerCase() === trimmed.toLowerCase(),
    );
    if (duplicate) {
      toast.error(`An active category named "${duplicate.name}" already exists`);
      return;
    }

    setSavingEditor(true);
    try {
      if (editingCat) {
        await editCategory(editingCat.id, {
          name: trimmed,
          color: draftColor,
          icon: draftIcon,
          isSubject: draftIsSubject,
        });
        toast.success(`Updated "${trimmed}"`);
      } else {
        await addCategory({
          name: trimmed,
          color: draftColor,
          icon: draftIcon,
          isSubject: draftIsSubject,
        });
        toast.success(`Category "${trimmed}" created`);
        setViewMode("active");
      }
      setEditorOpen(false);
    } catch (err: unknown) {
      toast.error(err instanceof Error ? err.message : "Failed to save category");
    } finally {
      setSavingEditor(false);
    }
  };

  const openMergeDialog = (cat: Category) => {
    const firstValidTarget = activeCategories.find((c) => c.id !== cat.id)?.id ?? "";
    setMergeSource(cat);
    setMergeTargetId(firstValidTarget);
    setDeleteSourceAfterMerge(false);
  };

  const handleConfirmMerge = async () => {
    if (!mergeSource || !mergeTargetId) return;
    setMerging(true);
    try {
      if (deleteSourceAfterMerge) {
        await deleteCategory(mergeSource.id, { targetCategoryId: mergeTargetId });
      } else {
        await mergeCategories(mergeSource.id, mergeTargetId);
      }
      syncDefaultSubjectIfRemoved(mergeSource.id, mergeTargetId);
      const targetName = activeCategories.find((c) => c.id === mergeTargetId)?.name ?? "target category";
      toast.success(
        deleteSourceAfterMerge
          ? `Moved items from "${mergeSource.name}" to "${targetName}" and deleted "${mergeSource.name}"`
          : `Merged "${mergeSource.name}" into "${targetName}"`,
      );
      setMergeSource(null);
      setMergeTargetId("");
    } catch (err: unknown) {
      toast.error(err instanceof Error ? err.message : "Failed to merge categories");
    } finally {
      setMerging(false);
    }
  };

  const openDeleteDialog = (cat: Category) => {
    setDeleteTarget(cat);
    setDeleteReassignId("__none__");
  };

  const handleConfirmDelete = async () => {
    if (!deleteTarget) return;
    const replacementId = deleteReassignId !== "__none__" ? deleteReassignId : null;
    setDeleting(true);
    try {
      await deleteCategory(deleteTarget.id, { targetCategoryId: replacementId });
      syncDefaultSubjectIfRemoved(deleteTarget.id, replacementId);
      toast.success(`Permanently deleted "${deleteTarget.name}"`);
      setDeleteTarget(null);
      setDeleteReassignId("__none__");
    } catch (err: unknown) {
      toast.error(err instanceof Error ? err.message : "Failed to delete category");
    } finally {
      setDeleting(false);
    }
  };

  const handleArchiveFromDeleteDialog = async () => {
    if (!deleteTarget) return;
    setDeleting(true);
    try {
      await archiveCategory(deleteTarget.id);
      syncDefaultSubjectIfRemoved(deleteTarget.id, null);
      toast.success(`Archived "${deleteTarget.name}"`);
      setDeleteTarget(null);
    } catch (err: unknown) {
      toast.error(err instanceof Error ? err.message : "Failed to archive category");
    } finally {
      setDeleting(false);
    }
  };

  const displayed = viewMode === "active" ? activeCategories : archivedCategories;

  return (
    <div className="space-y-4">
      {/* Header & Controls */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="min-w-0">
          <h4 className="flex items-center gap-2 text-sm font-semibold text-foreground">
            <Tag className="h-4 w-4 text-primary" />
            <span>Categories Ecosystem</span>
          </h4>
          <p className="mt-0.5 text-xs text-muted-foreground">
            Shared across tasks, focus sessions, habits, and analytics.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <div className="inline-flex items-center rounded-xl border border-border/60 bg-muted/30 p-0.5 text-xs">
            <button
              type="button"
              onClick={() => setViewMode("active")}
              className={`rounded-lg px-2.5 py-1 font-medium transition-colors whitespace-nowrap ${
                viewMode === "active"
                  ? "bg-card text-foreground shadow-sm"
                  : "text-muted-foreground hover:text-foreground"
              }`}
            >
              Active ({activeCategories.length})
            </button>
            <button
              type="button"
              onClick={() => setViewMode("archived")}
              className={`rounded-lg px-2.5 py-1 font-medium transition-colors whitespace-nowrap ${
                viewMode === "archived"
                  ? "bg-card text-foreground shadow-sm"
                  : "text-muted-foreground hover:text-foreground"
              }`}
            >
              Archived ({archivedCategories.length})
            </button>
          </div>

          <Button
            type="button"
            size="sm"
            onClick={openCreateDialog}
            className="h-8 gap-1.5 rounded-xl px-3 text-xs font-semibold"
          >
            <Plus className="h-3.5 w-3.5" />
            <span>New Category</span>
          </Button>
        </div>
      </div>

      {/* Category Rows */}
      {displayed.length === 0 ? (
        <div className="rounded-2xl border border-dashed border-border/70 px-4 py-8 text-center">
          <p className="text-xs text-muted-foreground">
            {viewMode === "active"
              ? "No active categories yet. Create one to organize tasks and focus logs."
              : "No archived categories."}
          </p>
          {viewMode === "active" && (
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={openCreateDialog}
              className="mt-3 h-8 text-xs"
            >
              Create First Category
            </Button>
          )}
        </div>
      ) : (
        <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
          {displayed.map((cat) => {
            const IconComp = getCategoryIconComponent(cat.icon);
            const isArchived = Boolean(cat.archivedAt);
            const isDefaultSubject = settings.defaultSubject === cat.id;

            return (
              <div
                key={cat.id}
                className={`app-row flex items-center justify-between gap-3 rounded-2xl border border-border/50 px-3 py-2.5 text-xs transition-colors ${
                  isArchived ? "opacity-75" : "hover:border-border"
                }`}
              >
                <div className="flex min-w-0 flex-1 items-center gap-2.5">
                  <span
                    className="flex h-8 w-8 shrink-0 items-center justify-center rounded-xl text-white shadow-sm"
                    style={{ backgroundColor: cat.color || "#8b5cf6" }}
                  >
                    <IconComp className="h-4 w-4" />
                  </span>
                  <div className="min-w-0">
                    <p className="truncate font-semibold text-foreground">{cat.name}</p>
                    <p className="truncate text-[11px] text-muted-foreground">
                      {[
                        cat.isSubject ? "Focus subject" : "Task label",
                        isDefaultSubject ? "Default focus" : null,
                        isArchived ? "Archived" : null,
                      ]
                        .filter(Boolean)
                        .join(" · ")}
                    </p>
                  </div>
                </div>

                <div className="flex shrink-0 items-center gap-1">
                  {!isArchived ? (
                    <>
                      <button
                        type="button"
                        onClick={() => openEditDialog(cat)}
                        className="rounded-lg p-1.5 text-muted-foreground transition-colors hover:bg-muted hover:text-foreground"
                        title={`Edit ${cat.name}`}
                        aria-label={`Edit ${cat.name}`}
                      >
                        <Edit2 className="h-3.5 w-3.5" />
                      </button>

                      {activeCategories.length > 1 && (
                        <button
                          type="button"
                          onClick={() => openMergeDialog(cat)}
                          className="rounded-lg p-1.5 text-muted-foreground transition-colors hover:bg-muted hover:text-foreground"
                          title={`Merge ${cat.name}`}
                          aria-label={`Merge ${cat.name}`}
                        >
                          <GitMerge className="h-3.5 w-3.5" />
                        </button>
                      )}

                      <button
                        type="button"
                        onClick={() => {
                          void archiveCategory(cat.id)
                            .then(() => {
                              syncDefaultSubjectIfRemoved(cat.id, null);
                              toast.success(`Archived "${cat.name}"`);
                            })
                            .catch((err) => toast.error(err?.message || "Failed to archive category"));
                        }}
                        className="rounded-lg p-1.5 text-muted-foreground transition-colors hover:bg-muted hover:text-foreground"
                        title={`Archive ${cat.name}`}
                        aria-label={`Archive ${cat.name}`}
                      >
                        <Archive className="h-3.5 w-3.5" />
                      </button>
                    </>
                  ) : (
                    <button
                      type="button"
                      onClick={() => {
                        void unarchiveCategory(cat.id)
                          .then(() => toast.success(`Restored "${cat.name}"`))
                          .catch((err) => toast.error(err?.message || "Failed to restore category"));
                      }}
                      className="inline-flex items-center gap-1 rounded-lg px-2 py-1 text-[11px] font-semibold text-primary transition-colors hover:bg-primary/10"
                    >
                      <RotateCcw className="h-3 w-3" />
                      <span>Restore</span>
                    </button>
                  )}

                  <button
                    type="button"
                    onClick={() => openDeleteDialog(cat)}
                    className="rounded-lg p-1.5 text-muted-foreground transition-colors hover:bg-destructive/10 hover:text-destructive"
                    title={`Delete ${cat.name}`}
                    aria-label={`Delete ${cat.name}`}
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                  </button>
                </div>
              </div>
            );
          })}
        </div>
      )}

      {/* Create / Edit Category Dialog */}
      <Dialog open={editorOpen} onOpenChange={setEditorOpen}>
        <DialogContent className="app-popup-surface max-w-md rounded-3xl border border-border/80 bg-card p-6 shadow-2xl">
          <DialogHeader>
            <DialogTitle className="text-base font-semibold">
              {editingCat ? `Edit "${editingCat.name}"` : "New Category"}
            </DialogTitle>
            <DialogDescription className="text-xs">
              Configure the display color, icon, and whether it appears as a Focus subject.
            </DialogDescription>
          </DialogHeader>

          <form onSubmit={handleSaveEditor} className="space-y-4">
            <div className="space-y-1.5">
              <label htmlFor="cat-editor-name" className="text-xs font-semibold text-foreground">
                Name
              </label>
              <Input
                id="cat-editor-name"
                type="text"
                value={draftName}
                onChange={(e) => setDraftName(e.target.value)}
                placeholder="e.g. Deep Work, Mathematics, Client"
                autoFocus
                className="h-9 text-xs"
              />
            </div>

            <div className="space-y-2">
              <div className="flex items-center justify-between">
                <span className="text-xs font-semibold text-foreground">Color</span>
                <label className="inline-flex cursor-pointer items-center gap-1.5 text-[11px] text-muted-foreground hover:text-foreground">
                  <span>Custom</span>
                  <input
                    type="color"
                    value={draftColor}
                    onChange={(e) => setDraftColor(e.target.value)}
                    aria-label="Custom category color"
                    className="h-5 w-7 cursor-pointer rounded border border-border bg-transparent p-0"
                  />
                </label>
              </div>
              <div className="flex flex-wrap gap-2">
                {CATEGORY_COLOR_PALETTE.map((c) => {
                  const selected = draftColor.toLowerCase() === c.toLowerCase();
                  return (
                    <button
                      key={c}
                      type="button"
                      onClick={() => setDraftColor(c)}
                      aria-label={`Select color ${c}`}
                      style={{ backgroundColor: c }}
                      className={`flex h-7 w-7 items-center justify-center rounded-xl transition-transform ${
                        selected
                          ? "scale-110 ring-2 ring-foreground ring-offset-2 ring-offset-background"
                          : "opacity-85 hover:scale-105 hover:opacity-100"
                      }`}
                    >
                      {selected && <Check className="h-3.5 w-3.5 text-white" />}
                    </button>
                  );
                })}
              </div>
            </div>

            <div className="space-y-1.5">
              <span className="text-xs font-semibold text-foreground block">Icon</span>
              <div className="grid grid-cols-8 gap-1.5">
                {Object.keys(CATEGORY_ICON_MAP).map((iconKey) => {
                  const IconOption = CATEGORY_ICON_MAP[iconKey];
                  const selected = draftIcon === iconKey;
                  return (
                    <button
                      key={iconKey}
                      type="button"
                      onClick={() => setDraftIcon(iconKey)}
                      aria-label={`Select icon ${iconKey}`}
                      title={iconKey}
                      className={`flex items-center justify-center rounded-xl border p-2 transition-colors ${
                        selected
                          ? "border-primary bg-primary/15 text-primary"
                          : "border-border/60 bg-muted/20 text-muted-foreground hover:bg-muted/50 hover:text-foreground"
                      }`}
                    >
                      <IconOption className="h-4 w-4" />
                    </button>
                  );
                })}
              </div>
            </div>

            <div className="flex items-center justify-between gap-3 rounded-2xl border border-border/60 bg-muted/20 p-3">
              <div className="space-y-0.5 text-xs">
                <p className="font-semibold text-foreground">Track as Focus Subject</p>
                <p className="text-[11px] text-muted-foreground">
                  Include in Focus timer pickers and subject breakdown charts.
                </p>
              </div>
              <Switch
                checked={draftIsSubject}
                onCheckedChange={setDraftIsSubject}
                aria-label="Track as Focus Subject"
              />
            </div>

            <DialogFooter className="gap-2 pt-2">
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={() => setEditorOpen(false)}
                disabled={savingEditor}
              >
                Cancel
              </Button>
              <Button type="submit" size="sm" disabled={!draftName.trim() || savingEditor}>
                {savingEditor ? "Saving…" : editingCat ? "Save Changes" : "Create Category"}
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>

      {/* Merge Category Dialog */}
      <Dialog
        open={Boolean(mergeSource)}
        onOpenChange={(open) => {
          if (!open && !merging) {
            setMergeSource(null);
            setMergeTargetId("");
          }
        }}
      >
        <DialogContent className="app-popup-surface max-w-md rounded-3xl border border-border/80 bg-card p-6 shadow-2xl">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2 text-base font-semibold">
              <GitMerge className="h-4 w-4 text-primary" />
              <span>Merge &ldquo;{mergeSource?.name}&rdquo;</span>
            </DialogTitle>
            <DialogDescription className="text-xs leading-relaxed">
              Move all tasks, focus sessions, and habits using this category into another active category.
            </DialogDescription>
          </DialogHeader>

          {mergeSource && (
            <div className="space-y-4">
              <div className="space-y-1.5">
                <label className="block text-xs font-semibold text-foreground">
                  Destination Category
                </label>
                <Select value={mergeTargetId} onValueChange={setMergeTargetId}>
                  <SelectTrigger className="app-control h-9 w-full text-xs" aria-label="Destination Category">
                    <SelectValue placeholder="Choose destination category" />
                  </SelectTrigger>
                  <SelectContent>
                    {activeCategories
                      .filter((c) => c.id !== mergeSource.id && Boolean(c.id))
                      .map((c) => (
                        <SelectItem key={c.id} value={c.id}>
                          {c.name}
                        </SelectItem>
                      ))}
                  </SelectContent>
                </Select>
              </div>

              <div className="flex items-center justify-between gap-3 rounded-2xl border border-border/60 bg-muted/20 p-3">
                <div className="space-y-0.5 text-xs">
                  <p className="font-semibold text-foreground">Permanently delete source category</p>
                  <p className="text-[11px] text-muted-foreground">
                    Leave off to archive &ldquo;{mergeSource.name}&rdquo; safely instead.
                  </p>
                </div>
                <Switch
                  checked={deleteSourceAfterMerge}
                  onCheckedChange={setDeleteSourceAfterMerge}
                  aria-label="Permanently delete source category"
                />
              </div>
            </div>
          )}

          <DialogFooter className="gap-2 pt-2">
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={() => setMergeSource(null)}
              disabled={merging}
            >
              Cancel
            </Button>
            <Button
              type="button"
              size="sm"
              onClick={handleConfirmMerge}
              disabled={!mergeTargetId || merging}
            >
              {merging ? "Merging…" : deleteSourceAfterMerge ? "Merge & Delete" : "Merge & Archive"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Delete Category Dialog */}
      <Dialog
        open={Boolean(deleteTarget)}
        onOpenChange={(open) => {
          if (!open && !deleting) {
            setDeleteTarget(null);
            setDeleteReassignId("__none__");
          }
        }}
      >
        <DialogContent className="app-popup-surface max-w-md rounded-3xl border border-border/80 bg-card p-6 shadow-2xl">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2 text-base font-semibold text-destructive">
              <AlertTriangle className="h-4 w-4" />
              <span>Delete &ldquo;{deleteTarget?.name}&rdquo;?</span>
            </DialogTitle>
            <DialogDescription className="text-xs leading-relaxed">
              This permanently removes the category. Choose what happens to existing tasks, focus sessions, and habits assigned to it.
            </DialogDescription>
          </DialogHeader>

          {deleteTarget && (
            <div className="space-y-3">
              <div className="space-y-1.5">
                <label className="block text-xs font-semibold text-foreground">
                  Reassign linked records to
                </label>
                <Select value={deleteReassignId} onValueChange={setDeleteReassignId}>
                  <SelectTrigger className="app-control h-9 w-full text-xs" aria-label="Reassign linked records to">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="__none__">Uncategorized (clear category)</SelectItem>
                    {activeCategories
                      .filter((c) => c.id !== deleteTarget.id && Boolean(c.id))
                      .map((c) => (
                        <SelectItem key={c.id} value={c.id}>
                          {c.name}
                        </SelectItem>
                      ))}
                  </SelectContent>
                </Select>
              </div>
            </div>
          )}

          <DialogFooter className="flex-wrap justify-between gap-2 pt-2">
            {deleteTarget && !deleteTarget.archivedAt ? (
              <Button
                type="button"
                variant="ghost"
                size="sm"
                onClick={handleArchiveFromDeleteDialog}
                disabled={deleting}
                className="mr-auto text-xs text-muted-foreground"
              >
                <Archive className="mr-1.5 h-3.5 w-3.5" />
                Archive instead
              </Button>
            ) : (
              <span />
            )}
            <div className="flex items-center gap-2">
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={() => setDeleteTarget(null)}
                disabled={deleting}
              >
                Cancel
              </Button>
              <Button
                type="button"
                variant="destructive"
                size="sm"
                onClick={handleConfirmDelete}
                disabled={deleting}
              >
                {deleting ? "Deleting…" : "Delete Permanently"}
              </Button>
            </div>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
