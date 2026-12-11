# Contributing to karmyatra.

This guide is for people making their first change, including coding agents. The repository root `AGENTS.md` is the canonical source for architecture, decisions, and commands; read it before editing.

## Before you start

- Use Node.js 22 and npm. `npm ci` installs the exact dependency versions recorded by `package-lock.json`.
- Check `git status --short` and preserve all existing changes. Work only on files needed for your task.
- Do not commit `.env.local`, Firebase service account credentials, private keys, or user workspace data. `.env.example` contains public client configuration placeholders.
- The repository has no license yet. Do not add a license badge or claim reuse rights.

## Find the right layer

1. Find the route or component that renders the screen under `src/pages/` or `src/components/`.
2. Follow its hooks in `src/hooks/` for shared state and operations.
3. Follow persistence through `src/lib/dataStore.ts` and `src/lib/storage/`; account synchronization is handled in `src/lib/accountSync.ts`.
4. Check whether shared providers already expose the data before adding a new subscription.
5. For desktop-specific behavior, follow the Tauri command from the React platform adapter to `src-tauri/src/`; keep native service ownership in Rust.

Useful starting points:

| Area | Start here |
| --- | --- |
| Startup and routing | `src/main.tsx`, `src/App.tsx`, `src/WorkspaceApp.tsx` |
| Shared providers | `src/components/AppDataProviders.tsx` |
| Local and cloud storage | `src/lib/dataStore.ts`, `src/lib/storage/`, `src/lib/accountSync.ts` |
| Settings and motion | `src/context/SettingsContext.tsx`, `src/lib/settingsRegistry.ts` |
| Native desktop | `src-tauri/src/lib.rs`, `docs/TAURI_DESKTOP.md` |
| Architecture details | `docs/ARCHITECTURE.md` |

## Make and verify a change

- Keep domain rules out of large rendering components when a nearby hook or utility already owns that behavior.
- Preserve offline writes, account scoping, browser behavior, and Tauri behavior.
- Add concise comments where they explain *why* a lifecycle, compatibility rule, or edge case exists. Public helpers should document meaningful inputs, outputs, and side effects.
- Add a focused test named for the behavior. Frontend tests run with `npm test`; Rust tests run separately with `npm run test:native`.
- For UI changes, check narrow and wide layouts, keyboard access, reduced motion, and popup/focus behavior. Use `docs/RELEASE_VALIDATION.md` for checks that require real devices.
- Run the relevant checks from `AGENTS.md`. Do not report a check as passing unless it was run; call out platform checks that could not be run locally.

Before opening a pull request, review `git diff --check`, inspect the full diff for unrelated/generated files, and summarize the behavior change and verification results.
