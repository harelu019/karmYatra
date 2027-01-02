// Allow checkbox fill, tick draw, confetti, and left-to-right strike sweep to complete calmly before moving to Completed.
export const COMPLETION_SETTLE_MS = 1600;

type Pending = { timer: ReturnType<typeof setTimeout> | null; saving: boolean; completing: boolean };

/** Owns the cancellation window independently of rendering or storage. */
export class CompletionQueue {
  private pending = new Map<string, Pending>();
  constructor(private changed: () => void, private failed: (error: unknown) => void) {}
  ids() { return new Set([...this.pending].flatMap(([id, entry]) => entry.completing ? [id] : [])); }
  reopeningIds() { return new Set([...this.pending].flatMap(([id, entry]) => !entry.completing ? [id] : [])); }
  isSaving(id: string) { return this.pending.get(id)?.saving ?? false; }
  toggle(id: string, completed: boolean, commit: () => void | Promise<void>): boolean {
    const current = this.pending.get(id);
    if (current) {
      if (!current.saving) {
        if (current.timer !== null) clearTimeout(current.timer);
        this.pending.delete(id); this.changed();
      }
      return false;
    }
    const entry: Pending = { timer: null, saving: false, completing: !completed };
    this.pending.set(id, entry);
    const execute = async () => {
      entry.timer = null; entry.saving = true; this.changed();
      try { await commit(); } catch (error) { this.failed(error); }
      finally {
        // An old save must never clear a newer interaction after a scope change.
        if (this.pending.get(id) === entry) { this.pending.delete(id); this.changed(); }
      }
    };
    if (completed) void execute();
    else entry.timer = setTimeout(() => void execute(), COMPLETION_SETTLE_MS);
    this.changed();
    return !completed;
  }
  clear() {
    for (const entry of this.pending.values()) if (entry.timer !== null) clearTimeout(entry.timer);
    this.pending.clear();
  }
}
