# Mode Switch Refinement, Flow State Work Mode & Audio Alert Engine

Remove mode-switch confirmation prompts, implement the open-ended **Flow State** work mode with count-up tracking, and build a unified audio alert engine featuring smooth background audio fade-out and customizable multi-chime bell notifications.

> [!IMPORTANT] Confirmed User Specifications
> - **Direct Mode Switching**: Zero modal prompts when switching between Pomodoro, Ultradian, and Flow State modes—mode changes execute immediately.
> - **Flow State Mode**: Open-ended count-UP focus timer (`00:00` -> `01:30:00`...) with optional periodic break reminders, continuous elapsed logging, and quality rating on finish.
> - **Audio Fade-out & Multi-Chime Bell Engine**: Background ambient noise smoothly fades out over the last 3–5 seconds before phase completion, followed by a customizable 3–4 repeat bell chime (Singing Bowl, School Bell, Zen Gong, Digital Chime).

---

### 1. Overview & Core Concept

This update elevates Lumina's focus timer experience:
1. **Instant Mode Switching**: Eliminates the confirmation dialog when switching focus modes (Pomodoro $\leftrightarrow$ Ultradian $\leftrightarrow$ Flow), allowing fluid mode changes.
2. **Flow State Work Mode**: Introduces a third core work mode alongside Pomodoro and Ultradian. Flow State allows endless, distraction-free concentration where time counts up continuously without a countdown limit. Users can optionally set periodic milestone alerts (e.g., chime every 45m or 60m).
3. **Smooth Audio Fade-out & Bell Engine**: Enhances `focusSound.ts` procedural Web Audio API engine to gently fade ambient audio down to 0 volume before triggering a multi-strike chime (3-4 pulses) using user-selectable chime presets.

---

### 2. Technical Architecture & Data Strategy

```
┌────────────────────────────────────────────────────────────────────────┐
│                        Focus & Audio System Flow                       │
├────────────────────────────────────────────────────────────────────────┤
│                                                                        │
│   ┌────────────────────────────────────────────────────────────────┐   │
│   │                        Focus Modes                             │   │
│   │   [Pomodoro (25m)]   [Ultradian (90m)]   [Flow State (Count UP)] │   │
│   └───────────────────────────────┬────────────────────────────────┘   │
│                                   │                                    │
│                                   ▼                                    │
│   ┌────────────────────────────────────────────────────────────────┐   │
│   │                    useFocusTimer Hook Engine                   │   │
│   │  - Count-up / Count-down timer state                           │   │
│   │  - Immediate mode switching without modals                      │   │
│   │  - Audio Fade-out Trigger (last 3-5s before completion)        │   │
│   └───────────────────────────────┬────────────────────────────────┘   │
│                                   │                                    │
│                                   ▼                                    │
│   ┌────────────────────────────────────────────────────────────────┐   │
│   │                 Web Audio Engine (focusSound.ts)               │   │
│   │  - Smooth GainNode Fade-out (1.0 -> 0.0)                       │   │
│   │  - Configurable Multi-Strike Chimes (Gong, School Bell, etc.)   │   │
│   └────────────────────────────────────────────────────────────────┘   │
│                                                                        │
└────────────────────────────────────────────────────────────────────────┘
```

#### Interactive Component Mapping
- **`FocusTimerView.tsx`**:
  - Direct `switchMode("pomodoro" | "ultradian" | "flow")` call on tab clicks without modal dialogs.
  - Mode selector tabs: **Pomodoro**, **Ultradian**, and **Flow State**.
  - Displays count-UP digital readout (`00:00`, `25:30`, `1:15:00`) when in Flow State mode.
- **`useFocusTimer.ts`**:
  - Handles `mode: "flow"`. Tracks `elapsedSeconds` incrementing continuously every second.
  - Checks optional periodic milestone alerts (e.g. chime every $N$ minutes).
- **`focusSound.ts`**:
  - Implements `fadeOutAndChime(chimeType: string)` with Web Audio API `linearRampToValueAtTime`.
  - Provides chime sounds: `singing_bowl`, `school_bell`, `zen_gong`, `digital_chime`.

---

### 3. Implementation Steps

#### Step 1: Remove Mode Switch Confirmation Prompts
- Modify `FocusTimerView.tsx` so clicking Pomodoro or Ultradian or pressing `M` executes `switchMode(newMode)` directly without setting `confirmSwitchMode`.
- Remove the `Switch Mode?` confirmation modal container.

#### Step 2: Implement Flow State Work Mode
- Extend `FocusMode` type in `src/types/focus.ts` to include `"flow"`.
- Update `useFocusTimer.ts` to handle Flow State mode:
  - When in Flow State, `remainingSeconds` displays elapsed count-UP time.
  - Pause/Resume and End Early function seamlessly, logging the exact elapsed duration into `addSession`.
  - Add optional periodic alert configuration (e.g., chime alert every 45m or 60m).

#### Step 3: Unified Audio Fade-Out & Configurable Chime Engine
- Upgrade `src/utils/focusSound.ts`:
  - Add `fadeAmbientSound(durationSeconds: number)` to ramp ambient sound volume down to 0 smoothly.
  - Implement multi-strike chime generator (`playChime(type, repeatCount = 3)`).
  - Add chime presets: `singing_bowl`, `school_bell`, `zen_gong`, `digital_chime`.
- Update `useSettings.ts` / `settingsRegistry.ts` to include `chimePreset` setting.

#### Step 4: UI Refinement & Verification
- Add Flow State tab pill in `FocusTimerView.tsx` with a stream/liquid icon.
- Run `compile_applet` and `lint_applet` to confirm zero compilation errors.
