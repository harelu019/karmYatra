# Smooth Tab Transitions, Light Theme Fix & Curtain Sidebar Animation

Fix the light theme toggle issue, implement fluid slide and fade tab switching with view caching to minimize loading states, expand all sidebar sections by default (including Life and Mind), and enhance the sidebar collapse/expand animation into a continuous curtain-like motion.

> [!IMPORTANT] User Confirmed Preferences
> - **Tab Transition Style**: Subtle slide and fade with lazy view caching for instant, continuous navigation without recurring loading spinners.
> - **Sidebar Default State**: Expand all sidebar sections ("Life", "Mind", etc.) by default on initial application load.
> - **Light Theme Styling**: Warm cream tone canvas (`#FAF8F5`) with soft purple & violet accents, crisp typography, and tailored surface contrast.

---

### 1. Overview & Core Concept

This update focuses on making the **Lumina Reflection Journal** feel extremely responsive, fluid, and visually polished across desktop and mobile screens. Key improvements include:
1. **Theme Toggle Repair**: Restoring the Light Theme toggle functionality by syncing `document.documentElement` class state with `SettingsContext` and providing a warm cream background canvas with soft purple accents.
2. **Tab Transition Engine**: Implementing Framer Motion view transitions (`AnimatePresence` with subtle horizontal drift + opacity fade) combined with view caching so tab switches feel instantaneous and rarely trigger skeleton loading states.
3. **Curtain Sidebar Animation**: Upgrading the left sidebar expand/collapse motion to a curtain-like continuous curve (`cubic-bezier(0.16, 1, 0.3, 1)`) with hardware-accelerated transforms.
4. **Default Section Expansion**: Ensuring "Life", "Mind", and all navigation dropdown groups are expanded by default on application launch.

---

### 2. Technical Architecture & Component Structure

```
┌────────────────────────────────────────────────────────────────────────┐
│                          App Layout Architecture                       │
├────────────────────────────────────────────────────────────────────────┤
│                                                                        │
│   ┌─────────────────────────┐  ┌───────────────────────────────────┐   │
│   │       AppSidebar        │  │             MainLayout            │   │
│   │                         │  │                                   │   │
│   │  - Expanded Sections    │  │  - Theme Context Hook             │   │
│   │    (Life, Mind, etc.)   │  │  - Tab Transition Wrapper          │   │
│   │  - Curtain Collapse/    │  │    (Framer Motion Slide + Fade)  │   │
│   │    Expand Motion        │  │  - View Cache Engine              │   │
│   └─────────────────────────┘  └───────────────────────────────────┘   │
│                                                                        │
│                                ┌───────────────────────────────────┐   │
│                                │           Active Tab View         │   │
│                                │  (Home / Habits / Goals / Focus)  │   │
│                                └───────────────────────────────────┘   │
└────────────────────────────────────────────────────────────────────────┘
```

---

### 3. Implementation Steps

#### Step 1: Light Theme Fix & Warm Cream Palette
- Audit `src/context/SettingsContext.tsx`, `src/components/ThemeToggle.tsx`, and `index.css`.
- Ensure theme state (`light` / `dark` / `system`) updates the DOM class on `document.documentElement` (`light` class and removing `dark` class properly).
- Define warm cream light theme variables in `index.css`:
  - Canvas background: `#FAF8F5`
  - Card / surface background: `#FFFFFF` and `#FFFDF9`
  - Primary text: `#1C1917` (Stone 900)
  - Secondary text: `#57534E` (Stone 600)
  - Soft purple accent: `#7C3AED` (Violet 600) / `#8B5CF6` (Violet 500)
  - Hairline borders: `#E7E5E4` (Stone 200)

#### Step 2: Instant & Smooth Tab Switch Animations
- Wrap the main content view router in `src/App.tsx` or `src/components/layout/MainLayout.tsx` with Framer Motion `AnimatePresence`.
- Create a lightweight `TabTransition` component using slide & fade animations (`opacity: 0 -> 1`, `x: -8px -> 0px` with 150ms settling time).
- Add view state caching so already-mounted views maintain their local state without re-triggering full initial loading skeletons during frequent tab toggles.

#### Step 3: Continuous Curtain-like Sidebar Animation
- Refine the sidebar expand/collapse implementation in `src/components/layout/AppSidebar.tsx` and `src/components/ui/sidebar.tsx`.
- Apply continuous easing (`cubic-bezier(0.16, 1, 0.3, 1)`) for width and transform transitions so the sidebar opens and closes like a smooth curtain without jitter.
- Set default open states for sidebar collapsible section groups ("Life", "Mind", "Productivity", etc.) so they are expanded by default.

#### Step 4: Verification & Performance Audit
- Verify light theme switching in both local state and persistent storage across page reloads.
- Test tab switching speed to confirm zero visual glitches, no layout thrashing, and crisp 60fps performance.
- Run `compile_applet` and `lint_applet` to confirm zero build errors.
