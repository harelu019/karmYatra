import { createRoot } from "react-dom/client";
import App from "./App";
import { cleanupDevServiceWorkers } from "./lib/devPwaCleanup";
import "./index.css";

async function bootstrap() {
  await cleanupDevServiceWorkers();
  createRoot(document.getElementById("root")!).render(<App />);
}

bootstrap();
