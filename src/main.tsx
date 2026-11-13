import { createRoot } from "react-dom/client";
import App from "./App";
import "./index.css";
import "./styles/surfaces.css";
import "./styles/ui-system.css";
import { registerSW } from "virtual:pwa-register";
import { reportStartupStep } from "@/lib/loadingCoordinator";
import { installDeploymentRecovery } from "@/lib/deploymentRecovery";
import { installOfflineShellRegistration } from "@/lib/offlineShellRegistration";

reportStartupStep('runtime', 'complete', 'Application code is running');

// A Vercel deployment can replace content-hashed chunks while an older tab is
// still open. Recover the entire tab onto one build before a lazy import error
// reaches React. The handler is disabled in Tauri, whose assets are app-local.
installDeploymentRecovery();

if ('serviceWorker' in navigator) {
  navigator.serviceWorker.addEventListener('message', (event: MessageEvent) => {
    if (event.data?.type !== 'karmyatra:notification-open') return;
    window.dispatchEvent(new CustomEvent('karmyatra:notification-open', { detail: event.data }));
  });
}

// A native host owns its update lifecycle. Web updates require an explicit action
// so an arriving service worker never reloads a journal or rating form mid-edit.
if (import.meta.env.PROD && !("__TAURI_INTERNALS__" in window) && 'serviceWorker' in navigator) {
  installOfflineShellRegistration(() => new Promise<void>((resolve, reject) => {
    const updateSW = registerSW({
      immediate: true,
      onNeedRefresh() {
        void import('sonner').then(({ toast }) => {
          toast.warning('An update is ready. Save your work before restarting.', {
            id: 'app-update', duration: Infinity,
            action: { label: 'Restart to update', onClick: () => { void updateSW(true); } },
          });
        });
      },
      onRegisteredSW(_url, registration) {
        if (registration) resolve();
        else reject(new Error('Offline shell registration was not created'));
      },
      onRegisterError: reject,
    });
  }));
}

createRoot(document.getElementById("root")!).render(<App />);
