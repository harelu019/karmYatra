# Glass arrival startup

The launch screen is a persistent element outside React's root in `index.html`. It uses `src/styles/startup.css`, which is loaded before the application module. Theme detection, viewport reset and the font preload run at boot, so the runtime handoff does not introduce a second layout or background.

`src/lib/startupScreen.ts` updates the existing status, accessible progress value and fill from the startup coordinator. The initial state is indeterminate; the app supplies actual milestone progress once available. The controller preserves the same nodes through React mount, StrictMode effect replay and an interrupted exit.

`StartupProgressScreen` supplies progress updates and portals delayed recovery controls into the reserved slot. The root remains inert while the launch screen is visible. Ready state fades and slightly expands the screen; animation completion releases the workspace, with a timeout fallback. Reduced motion releases it without waiting for an animation event. There is no minimum display time or simulated progress.

Live checks are left to the user: cold/warm launch, saved light/dark/system themes, narrow windows, slow sign-in and device recovery, interrupted workspace switches, reduced motion, and the desktop focus overlay. The overlay window bypasses the startup screen.
