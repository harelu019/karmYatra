import { createRoot } from "react-dom/client";
import App from "./App";
import { cleanupDevServiceWorkers } from "./lib/devPwaCleanup";
import "./index.css";

// Force immediate page reload if a new service worker version is activated in production,
// ensuring the user runs the latest build instead of stale cached assets.
if ("serviceWorker" in navigator && !import.meta.env.DEV) {
  navigator.serviceWorker.addEventListener("controllerchange", () => {
    window.location.reload();
  });
}

async function bootstrap() {
  await cleanupDevServiceWorkers();
  createRoot(document.getElementById("root")!).render(<App />);
}

bootstrap();
