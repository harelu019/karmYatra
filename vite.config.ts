import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";
import tailwindcss from "@tailwindcss/vite";
import path from "path";
import { VitePWA } from "vite-plugin-pwa";

export default defineConfig({
  plugins: [
    react(),
    tailwindcss(),
    VitePWA({
      registerType: "autoUpdate",
      manifest: false,

      // Disable SW in dev — prevents it intercepting navigations and causing pauses
      devOptions: {
        enabled: false,
      },

      includeAssets: [
        "manifest.json",
        "favicon.svg",
        "icon-192.png",
        "icon-512.png",
        "icon-maskable-192.png",
        "icon-maskable-512.png",
        "opengraph.jpg",
        "robots.txt",
      ],

      workbox: {
        globPatterns: ["**/*.{js,css,html,ico,png,svg,webp,jpg,woff,woff2}"],
        navigateFallback: "/index.html",
        // Firestore's realtime Listen/Write channel (and any other Google API call) must
        // never be resolved by the SPA fallback either — matching this makes the fallback
        // rewrite of a failed navigation swallow API requests too.
        navigateFallbackDenylist: [/^\/(?:__)/, /\.[a-zA-Z0-9]+$/],
        skipWaiting: true,
        clientsClaim: true,

        runtimeCaching: [
          {
            urlPattern: /^https:\/\/fonts\.(googleapis|gstatic)\.com\/.*/i,
            handler: "CacheFirst",
            options: {
              cacheName: "google-fonts",
              expiration: {
                maxEntries: 20,
                maxAgeSeconds: 60 * 60 * 24 * 365,
              },
              cacheableResponse: { statuses: [0, 200] },
            },
          },
          // IMPORTANT: firestore.googleapis.com is deliberately NOT registered here.
          // Firestore's `Listen`/`Write` channels are long-lived, chunked streaming
          // requests (used by onSnapshot). Workbox's Cache API can't store a streaming
          // response — `Cache.put()` throws a NetworkError on it — and intercepting the
          // fetch at all aborts/destabilizes the WebChannel connection, which was
          // causing the realtime listener to drop and reconnect with stale data (e.g.
          // habit toggles appearing to "revert"). Firestore already manages its own
          // offline cache/persistence, so the service worker must stay out of its way
          // entirely — no runtimeCaching entry means Workbox never touches these
          // requests and they go straight to the network.
          {
            urlPattern: /^https:\/\/identitytoolkit\.googleapis\.com\/.*/i,
            handler: "NetworkOnly",
          },
        ],
      },
    }),
  ],

  resolve: {
    alias: {
      "@": path.resolve(__dirname, "src"),
    },
    dedupe: ["react", "react-dom"],
  },

  server: {
    port: 5173,
    host: "localhost",
    strictPort: true,
  },

  build: {
    outDir: "dist",
    emptyOutDir: true,
    // Split heavy vendors so each page only loads what it needs
    rollupOptions: {
      output: {
        manualChunks: {
          "vendor-react":    ["react", "react-dom"],
          "vendor-firebase": ["firebase/app", "firebase/auth", "firebase/firestore"],
          "vendor-motion":   ["framer-motion"],
          "vendor-ui":       ["lucide-react", "sonner"],
        },
      },
    },
  },
});
