import { createRoot } from "react-dom/client";
import App from "./App";
import "./index.css";
import { registerSW } from "virtual:pwa-register";

// Register Service Worker with automatic updates across all environments
registerSW({
  immediate: true,
  onNeedRefresh() {
    window.location.reload();
  },
  onOfflineReady() {
    // App is ready for offline access
  },
});

createRoot(document.getElementById("root")!).render(<App />);
