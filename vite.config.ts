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
      // Auto-updates the SW in the background; users get fresh content on next visit
      registerType: "autoUpdate",

      // Use the existing public/manifest.json — don't let the plugin overwrite it
      manifest: false,

      // Extra static assets to include in the pre-cache (beyond JS/CSS build output)
      includeAssets: [
        "favicon.svg",
        "icon-192.png",
        "icon-512.png",
        "icon-maskable-192.png",
        "icon-maskable-512.png",
        "opengraph.jpg",
        "robots.txt",
      ],

      workbox: {
        // Pre-cache every build artifact Vite emits
        globPatterns: ["**/*.{js,css,html,ico,png,svg,webp,jpg,woff,woff2}"],

        // Fallback for client-side navigation (SPA)
        navigateFallback: "/index.html",

        // Take control immediately without waiting for old SW to die
        skipWaiting: true,
        clientsClaim: true,

        runtimeCaching: [
          // Google Fonts — cache-first, long TTL (they're immutable)
          {
            urlPattern: /^https:\/\/fonts\.(googleapis|gstatic)\.com\/.*/i,
            handler: "CacheFirst",
            options: {
              cacheName: "google-fonts",
              expiration: {
                maxEntries: 20,
                maxAgeSeconds: 60 * 60 * 24 * 365, // 1 year
              },
              cacheableResponse: { statuses: [0, 200] },
            },
          },
          // Firebase Firestore — network-first (data must be fresh)
          {
            urlPattern: /^https:\/\/firestore\.googleapis\.com\/.*/i,
            handler: "NetworkFirst",
            options: {
              cacheName: "firebase-firestore",
              networkTimeoutSeconds: 5,
              expiration: {
                maxEntries: 100,
                maxAgeSeconds: 60 * 60 * 24, // 1 day fallback
              },
              cacheableResponse: { statuses: [0, 200] },
            },
          },
          // Firebase Auth — network-first
          {
            urlPattern:
              /^https:\/\/identitytoolkit\.googleapis\.com\/.*/i,
            handler: "NetworkFirst",
            options: {
              cacheName: "firebase-auth",
              networkTimeoutSeconds: 5,
              cacheableResponse: { statuses: [0, 200] },
            },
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
    host: "0.0.0.0",
  },

  build: {
    outDir: "dist",
    emptyOutDir: true,
  },
});
