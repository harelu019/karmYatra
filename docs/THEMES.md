# Extending themes

`src/lib/themes.ts` owns persisted palette ids, labels, light/dark families, settings choices and the next-themes list/class mapping. Current choices remain System Default, Light Mode and Dark Mode. Never rename an existing persisted id without a migration.

To add a palette:

1. Add its stable id, label and `light` or `dark` family to `THEME_REGISTRY`. Types, settings validation/options and provider registration derive from it.
2. Define its complete semantic token overrides in `src/styles/palettes.css` using `html[data-theme="your-id"]`. The provider maps its class to the family so existing `.dark` selectors and Tailwind `dark:` utilities continue to work. The settings provider exposes the resolved palette id through `data-theme`; `system` resolves to the baseline light/dark palette.
3. Keep baseline `light` and `dark` entries. Both quick theme actions switch to the baseline opposite family and persist the choice through settings. System remains a separate preference that follows OS changes.
4. Vite injects the registry-derived family map into the early HTML bootstrap in both dev and production. Palette identity, family classes and native color scheme restore before React paints; no bootstrap edits are needed for new ids. The checked-in HTML retains a baseline light/dark fallback. Native color scheme is maintained by the settings provider because next-themes only recognizes baseline ids for this property.
5. Run `tests/themeRegistry.test.ts` and the app's typecheck, then inspect both families, System Default, refresh persistence and the theme quick actions.

Toast appearance resolves through the same family helper. Palette-specific colors belong in semantic CSS tokens rather than additional conditional branches in components.


The same palette stylesheet loads before the startup screen and supplies the application and its portals. Define compatible foreground/background pairs for text, primary actions, cards, popups, the sidebar and destructive actions. Check keyboard focus against both the control and its surroundings. Chart series also supply page tints. Raised and inset shadows derive from the card surface automatically. A palette can override `--neu-shadow-light`, `--neu-shadow-dark` and `--overlay-marker-color` on its root selector. Glass and resource preferences stay independent of palette identity.
