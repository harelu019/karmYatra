# LUMINA APP - IMPLEMENTATION PROMPT
## Complete Feature Development Instruction

**Use this prompt with the IMPLEMENTATION_REPORT.md and your source code folder**

---

## CONTEXT

This is a React + Firebase + IndexedDB PWA for JEE exam preparation (Lumina). The app has an existing architecture with goals tracking, journaling, analysis, and badges. You're extending it with 7 new features for offline support, data persistence, and a new "promises" system.

**Tech Stack:**
- React 18+ with TypeScript
- Firebase (Firestore + Auth)
- TailwindCSS + shadcn/ui components
- Framer Motion for animations
- Wouter for routing
- IndexedDB for local caching

---

## YOUR TASK

Implement ALL 7 features described in the IMPLEMENTATION_REPORT.md, maintaining:
- ✅ Mobile-first responsive design
- ✅ Current visual aesthetics (dark theme, violet accents)
- ✅ Framer Motion animations
- ✅ TypeScript strict mode
- ✅ Error handling & offline fallbacks

---

## FEATURE IMPLEMENTATION REQUIREMENTS

### 1. UNIVERSAL DATA PERSISTENCE
**File:** `src/lib/localCache.ts`

**What to do:**
- Extend `CacheKey` type to include: `'promises' | 'analysisReports' | 'checkIns'`
- Update `clear()` function to clear all new cache keys
- Add `clearAllCache()` function for manual cleanup
- Implement storage quota check (warn if >5MB per user)
- Add `getCacheSize(uid: string): number` function

**Requirements:**
- Must handle JSON serialization/deserialization
- Should work offline (no network calls)
- Include `savedAt` timestamp in every cache entry
- No breaking changes to existing `set/get` functions

---

### 2. AUTO-SAVE JOURNAL DRAFTS
**Files:** `src/hooks/useDraftJournal.ts` (NEW) + `src/pages/home.tsx` (MODIFY)

**Create new hook `useDraftJournal(uid: string)`:**
```typescript
interface UseDraftJournalReturn {
  draft: string;
  setDraft: (text: string) => void;
  savingState: 'idle' | 'saving' | 'saved';
  clearDraft: () => void;
  hasDraft: boolean;
}
```

**Behavior:**
- Listen to textarea changes
- Start 3-second debounce timer on first keystroke
- Show checkmark icon (✓) when saved (visible for 2 seconds)
- Save to `localStorage` key: `lumina:{uid}:journal-draft`
- Auto-load draft when component mounts
- Clear draft only after successful submission to Firebase

**Show in UI:**
```
┌─ Journal Entry ─────────────────────┐
│ [Textarea with placeholder]         │
│ Your thoughts for today...          │
│                                     │
│ {savingState === 'saving' && (      │
│   <span>💾 Saving...</span>         │
│ )}                                  │
│ {savingState === 'saved' && (       │
│   <span className="animate-pulse">  │
│     ✓ Saved                         │
│   </span>                           │
│ )}                                  │
│                                     │
│ [Cancel] [Add Journal]              │
└─────────────────────────────────────┘
```

---

### 3. AI ANALYSIS REPORTS (SAVED & CACHED)
**Files:** `src/hooks/useAnalysisReports.ts` (NEW) + `src/pages/analysis.tsx` (MODIFY) + `src/components/AnalysisReports.tsx` (NEW)

**Create hook `useAnalysisReports(uid: string)`:**
```typescript
interface SavedAnalysisReport {
  id: string;
  userId: string;
  title: string;
  content: string;
  timestamp: string;
  type: 'weekly' | 'monthly' | 'custom';
}

interface UseAnalysisReportsReturn {
  reports: SavedAnalysisReport[];
  loading: boolean;
  error: string | null;
  saveReport: (report: Omit<SavedAnalysisReport, 'id' | 'userId'>) => Promise<void>;
  deleteReport: (reportId: string) => Promise<void>;
  generateAndSave: (type: 'weekly' | 'monthly') => Promise<SavedAnalysisReport>;
}
```

**Firestore Collection:** `users/{uid}/analysisReports`

**Cache behavior:**
- Cache all reports in localStorage
- Load from cache first, sync with Firebase in background
- Max 10 recent reports in cache

**UI in analysis.tsx:**
```
┌─ ANALYSIS SECTION ──────────────────────────┐
│                                             │
│  [Generate New Report] [View History]       │
│  (existing controls)                        │
│                                             │
│  ┌─ SAVED REPORTS ─────────────────────────┐│
│  │                                         ││
│  │ 📊 Weekly Summary — Jun 23, 2026       ││
│  │    "You're on track with 7/8 goals..." ││
│  │    [View Full] [Delete]                ││
│  │                                         ││
│  │ 📊 Monthly Review — Jun 01, 2026       ││
│  │    "Great progress this month..."       ││
│  │    [View Full] [Delete]                ││
│  │                                         ││
│  └─────────────────────────────────────────┘│
│                                             │
└─────────────────────────────────────────────┘
```

**Requirements:**
- Save generated reports to Firebase + localStorage
- Show "Offline" indicator if report generated without internet
- Clicking [View Full] shows full report in modal
- Delete removes from Firebase + cache
- List shows most recent first
- Handle cache miss gracefully

---

### 4. ENHANCED LOADING UX (LUMINA SPLASH + SPINNER)
**File:** `src/App.tsx` (MODIFY the `LuminaSplash` component)

**Current splash:**
```jsx
<div className="min-h-screen flex flex-col items-center justify-center gap-4 bg-background">
  <div className="w-10 h-10 rounded-[13px] bg-primary flex items-center justify-center shadow-lg shadow-primary/30 animate-pulse">
    {/* Lumina logo SVG */}
  </div>
  <p className="text-xs font-semibold uppercase tracking-[0.18em] text-muted-foreground">Lumina</p>
</div>
```

**Enhanced version:**
```jsx
<div className="min-h-screen flex flex-col items-center justify-center gap-4 bg-background">
  <motion.div
    animate={{ scale: [1, 1.05, 1] }}
    transition={{ duration: 2, repeat: Infinity }}
    className="w-10 h-10 rounded-[13px] bg-primary flex items-center justify-center shadow-lg shadow-primary/30"
  >
    {/* Lumina logo SVG */}
  </motion.div>
  <p className="text-xs font-semibold uppercase tracking-[0.18em] text-muted-foreground">Lumina</p>
  
  {/* NEW: Loading spinner below */}
  <div className="mt-6 flex flex-col items-center gap-2">
    <div className="relative w-8 h-8">
      <motion.div
        animate={{ rotate: 360 }}
        transition={{ duration: 2, repeat: Infinity, ease: "linear" }}
        className="w-full h-full border-2 border-primary/30 border-t-primary rounded-full"
      />
    </div>
    <p className="text-xs text-muted-foreground animate-pulse">Checking authentication...</p>
  </div>
</div>
```

**Requirements:**
- Show on EVERY page load (not just first time)
- Keep existing Lumina branding
- Add rotating spinner + "Checking authentication..." text
- Fade out when app is ready
- Use Framer Motion for smooth animations
- Spinner should be violet color (primary)

---

### 5. PROMISES SYSTEM (NEW FEATURE)
**Files:**
- `src/types/promises.ts` (NEW)
- `src/hooks/usePromises.ts` (NEW)
- `src/components/PromiseEditModal.tsx` (NEW)
- `src/pages/promises.tsx` (NEW)
- `src/components/PromiseStack.tsx` (NEW, similar to GoalStack)

**Type definition (promises.ts):**
```typescript
export interface Promise {
  id: string;
  userId: string;
  title: string;
  description?: string;
  type: 'committed' | 'stretch';
  status: 'active' | 'completed' | 'archived';
  health: 'on-track' | 'medium' | 'at-risk' | 'off-track' | 'completed';
  deadline?: string;
  order: number;
  completedAt?: string;
  archivedAt?: string;
  createdAt: string;
  updatedAt: string;
}

export type NewPromise = Omit<Promise, 'id' | 'userId' | 'createdAt' | 'updatedAt' | 'order'>;
```

**Hook `usePromises(uid: string)`:**
Similar to `useGoals` with methods:
- `addPromise(promise: NewPromise)`
- `updatePromise(id: string, updates: Partial<Promise>)`
- `deletePromise(id: string)`
- `archivePromise(id: string)`
- `restorePromise(id: string)`
- `getActivePromises()`
- `getArchivedPromises()`

**Features:**
- No hierarchies like goals (flat list)
- Same health tracking as goals
- Support check-ins (reuse `useCheckIns` hook with `promiseId` field)
- Cache in localStorage
- Mobile-first UI (similar to goals pyramid but flat list)

**UI:**
```
┌─ PROMISES (Pinned Section) ─────────────┐
│                                         │
│  🔐 [Unlock with PIN]                   │
│     PIN: [••••] [Enter]                 │
│                                         │
│  (After PIN verified)                   │
│                                         │
│  ┌─ ACTIVE PROMISES ───────────────────┐│
│  │                                     ││
│  │ • Read 2 books this year            ││
│  │   🟢 On-Track • Deadline: Dec 31    ││
│  │   [Edit] [Check-In] [Archive]       ││
│  │                                     ││
│  │ • Daily meditation                  ││
│  │   🔴 At-Risk • No deadline          ││
│  │   [Edit] [Check-In] [Archive]       ││
│  │                                     ││
│  └─────────────────────────────────────┘│
│                                         │
│  [+ Add Promise]                        │
│  [View Archive]                         │
│                                         │
└─────────────────────────────────────────┘
```

---

### 6. PIN PROTECTION SYSTEM
**Files:**
- `src/components/PINModal.tsx` (NEW)
- `src/utils/pinHash.ts` (NEW)
- `src/context/AuthContext.tsx` (MODIFY)

**PIN Storage in Firebase:**
```
users/{uid}/userSettings
  ├── pinHash: string (hashed PIN)
  ├── pinAttempts: number (failed attempts)
  ├── pinLockedUntil: string? (ISO timestamp)
```

**Hook to manage PIN:**
```typescript
interface UsePINReturn {
  hasPIN: boolean;
  verifyPIN: (pin: string) => Promise<boolean>;
  setPIN: (newPIN: string) => Promise<void>;
  resetPIN: () => Promise<void>; // Deletes all promises
  attempts: number;
  isLocked: boolean;
}
```

**Flows:**

**A. Setup PIN (Settings page):**
```
User clicks "Set PIN for Promises"
  ↓
Modal: "Create a PIN"
Input: [••••] (4-6 digits)
Confirm: [••••]
  ↓
Click [Save]
  ↓
Hash PIN client-side
Send to Firebase
  ↓
✓ "PIN saved successfully"
```

**B. Access Promises (Every time):**
```
User navigates to Promises page
  ↓
Check `userSettings.pinHash` in Firebase
  ↓
If exists:
  ↓ → Show PIN modal
  ↓ → Input: [••••]
  ↓ → Click [Enter]
  ↓ → Verify against hash
  ↓ → If correct (3 sec): Show promises
  ↓ → If wrong: Red error "Incorrect PIN"
  ↓ → After 3 wrong: Lock for 30 seconds
  ↓
If no PIN:
  ↓ → Show empty state "Set PIN in settings"
```

**C. Forgot PIN:**
```
After 3 wrong attempts:
  ↓
Show "Forgot PIN?" button
  ↓
Click → Modal: "Reset PIN?"
  ↓
Warning: "This will DELETE all your promises permanently. Are you sure?"
  ↓
Checkbox: "Yes, delete everything"
  ↓
[Cancel] [Reset PIN]
  ↓
After confirm:
  ↓ → Delete all promises from Firestore
  ↓ → Delete PIN from userSettings
  ↓ → Clear PIN from cache
  ↓ → Redirect to settings
  ↓ → "PIN reset. Set a new one to get started."
```

**PIN Hashing (pinHash.ts):**
```typescript
// Use bcryptjs or simple SHA-256 (NO plain text!)
export function hashPIN(pin: string): string {
  // Hash implementation
}

export function verifyPIN(pin: string, hash: string): boolean {
  // Verification implementation
}
```

**Requirements:**
- Never log PIN to console
- Always hash before storing in Firebase
- Client-side validation + server-side rules
- Lock after 3 wrong attempts (30 sec)
- Show masked input (••••)
- No hints about PIN length
- Store hash in Firebase (not localStorage plain text)

---

### 7. SMART GOAL EDITING (Preserve Optional Fields)
**File:** `src/hooks/useGoals.ts` (MODIFY)

**Current problem:**
```typescript
// When editing and leaving optional field empty:
const payload = {
  title: "New title",
  description: undefined,  // ← Sends undefined
  deadline: undefined,     // ← Sends undefined
  updatedAt: new Date().toISOString(),
};
await updateDoc(goalRef, payload); // → Overwrites old values with deleteField()
```

**Solution:**
```typescript
const updateGoal = async (goalId: string, updates: GoalUpdate): Promise<void> => {
  if (!uid) throw new Error('User not authenticated');
  const goalRef = doc(db, 'users', uid, 'goals', goalId);
  
  const payload: Record<string, unknown> = {
    updatedAt: new Date().toISOString(),
  };

  // Only include fields that were EXPLICITLY provided
  if (updates.title !== undefined) payload.title = updates.title;
  if (updates.description !== undefined) {
    if (updates.description === '') {
      payload.description = deleteField();
    } else {
      payload.description = updates.description;
    }
  }
  if (updates.deadline !== undefined) {
    if (updates.deadline === '' || updates.deadline === null) {
      payload.deadline = deleteField();
    } else {
      payload.deadline = updates.deadline;
    }
  }
  if (updates.health !== undefined) payload.health = updates.health;
  if (updates.status !== undefined) payload.status = updates.status;
  if (updates.type !== undefined) payload.type = updates.type;
  if (updates.horizon !== undefined) payload.horizon = updates.horizon;
  if (updates.why !== undefined) payload.why = updates.why;
  if (updates.metrics !== undefined) payload.metrics = updates.metrics;

  await updateDoc(goalRef, payload);
};
```

**In GoalEditModal:**
- Track which fields the user actually modified
- Only send those fields in the update payload
- Leave undefined fields alone = preserve old values
- Allow explicit clearing (empty string = delete field)

**Requirements:**
- Don't break existing goal creation
- Preserve all old values not explicitly changed
- Allow clearing fields (empty string becomes deleteField())
- Test with all field combinations

---

## IMPLEMENTATION GUIDELINES

### Code Style:
- Use TypeScript strict mode
- Arrow functions for callbacks
- Const for all variables
- Proper error handling with try-catch
- Console logs only for debugging (remove in production)

### Mobile-First:
- All modals slide from bottom on mobile, center on desktop
- Touch targets min 44x44px
- Responsive spacing (use Tailwind sm:, md: breakpoints)
- Test on mobile viewport first

### Animations:
- Use Framer Motion (already imported)
- Keep animations <300ms for UI feedback
- Stagger for lists (0.1s delay)
- Smooth transitions for state changes

### Error Handling:
- Show toast notifications for errors
- Fall back to localStorage if Firebase fails
- Provide meaningful error messages to user
- Log technical errors for debugging

### Testing:
- Test offline first (use DevTools Network tab to simulate offline)
- Test all CRUD operations
- Test cache invalidation
- Test PIN flows
- Test mobile responsiveness

---

## WHAT NOT TO CHANGE

❌ Don't modify existing goal types/interfaces beyond what's needed
❌ Don't remove any existing UI components
❌ Don't change the overall app layout/structure
❌ Don't modify the Firebase auth configuration
❌ Don't add new dependencies without asking
❌ Don't break existing features (badges, trophies, etc.)

---

## DELIVERABLES

After implementation, provide:

1. ✅ **Updated source code** with all features working
2. ✅ **Testing checklist** (all items checked)
3. ✅ **Performance metrics** (load time, cache size, etc.)
4. ✅ **Quick start guide** for new features
5. ✅ **Known issues** (if any) with workarounds

---

## QUESTIONS DURING IMPLEMENTATION?

If anything is unclear:
- Refer to IMPLEMENTATION_REPORT.md for architecture details
- Check existing similar features (e.g., useGoals → usePromises)
- Test offline first in browser DevTools
- Use type safety to catch errors early

---

**Good luck! Building this will be awesome for Lumina. 🚀**

