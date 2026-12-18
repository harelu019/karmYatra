import { createRoot } from "react-dom/client";
import App from "./App";
import "./index.css";
import "./styles/surfaces.css";
import "./styles/ui-system.css";
import { registerAppShell } from "@/lib/pwa/registerAppShell";
import { reportStartupStep } from "@/lib/loadingCoordinator";
import { installDeploymentRecovery } from "@/lib/deploymentRecovery";
import { installOfflineShellRegistration } from "@/lib/offlineShellRegistration";
import { isLinuxWebKitRuntime } from "@/lib/platform/runtime";

if (isLinuxWebKitRuntime()) {
  document.documentElement.dataset.engine = 'webkitgtk';
}

window.dispatchEvent(new Event('karmyatra:runtime-ready'));
reportStartupStep('runtime', 'complete', 'Application code is running');

// A Vercel deployment can replace content-hashed chunks while an older tab is
// still open. Offer a restart onto one build if a lazy import fails. The handler
// is disabled in Tauri, whose assets are app-local.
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
  installOfflineShellRegistration(() => registerAppShell((restart) => {
    void import('sonner').then(({ toast }) => {
      toast.warning('An update is ready. Save your work before restarting.', {
        id: 'app-update', duration: Infinity,
        action: { label: 'Restart to update', onClick: () => {
          void restart().catch(error => toast.error(error instanceof Error ? error.message : 'Unable to restart the app.'));
        } },
      });
    });
  }));
}

createRoot(document.getElementById("root")!).render(<App />);
