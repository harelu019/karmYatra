import { createRoot } from "react-dom/client";
import App from "./App";
import "./index.css";
import { registerSW } from "virtual:pwa-register";

// A native host owns its update lifecycle. Web updates require an explicit action
// so an arriving service worker never reloads a journal or rating form mid-edit.
if (import.meta.env.PROD && !("__TAURI_INTERNALS__" in window) && 'serviceWorker' in navigator) {
  const updateSW = registerSW({
    onNeedRefresh() {
      void import('sonner').then(({ toast }) => {
        toast.info('An update is ready. Save your work before restarting.', {
          id: 'app-update', duration: Infinity,
          action: { label: 'Restart to update', onClick: () => { void updateSW(true); } },
        });
      });
    },
    onRegisterError(error) { console.warn('[Karmyatra] Offline shell registration failed', error); },
  });
}

createRoot(document.getElementById("root")!).render(<App />);
