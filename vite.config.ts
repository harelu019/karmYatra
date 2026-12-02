import { injectThemeRegistry } from './src/lib/themeBootstrap';
import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";
import tailwindcss from "@tailwindcss/vite";
import path from "path";
import packageMetadata from "./package.json";
import { VitePWA } from "vite-plugin-pwa";

const tauriBuild = process.env.TAURI_BUILD === "1";

export default defineConfig({
  // Tauri serves bundled assets from its app-local protocol; the web build uses root paths.
  // Importing makes the version a tracked config dependency, so Vite reloads
  // the sidebar/About label when package.json changes during development.
  define: { __APP_VERSION__: JSON.stringify(packageMetadata.version) },
  base: tauriBuild ? "./" : "/",
  plugins: [
    { name: "theme-registry-bootstrap", transformIndexHtml: { order: "pre", handler: injectThemeRegistry } },
    react(),
    tailwindcss(),
    VitePWA({
      disable: tauriBuild,
      strategies: "injectManifest",
      srcDir: "src",
      filename: "sw.js",
      registerType: "prompt",
      // Registration is owned by registerAppShell so accepting in one tab never
      // reloads another tab's unfinished form.
      injectRegister: false,
      manifestFilename: "manifest.webmanifest",

      devOptions: {
        enabled: false,
        type: "module",
      },

      includeAssets: [
        "favicon.ico",
        "favicon.svg",
        "apple-touch-icon.png",
        "manifest.json",
        "icon-16.png",
        "icon-32.png",
        "icon-48.png",
        "icon-64.png",
        "icon-72.png",
        "icon-96.png",
        "icon-128.png",
        "icon-144.png",
        "icon-152.png",
        "icon-192.png",
        "icon-256.png",
        "icon-384.png",
        "icon-512.png",
        "icon-maskable-192.png",
        "icon-maskable-512.png",
        "opengraph.jpg",
        "robots.txt",
      ],

      manifest: {
        id: "/",
        name: "karmyatra.",
        short_name: "karmyatra.",
        description:
          "Your private daily reflection journal. Capture what held you back, what you're proud of, and how you'll grow tomorrow.",
        start_url: "/",
        scope: "/",
        display: "standalone",
        background_color: "#ffffff",
        theme_color: "#7c3aed",
        categories: ["lifestyle", "productivity"],
        icons: [
          {
            src: "/icon-512.png",
            sizes: "512x512",
            type: "image/png",
            purpose: "any",
          },
          {
            src: "/icon-192.png",
            sizes: "192x192",
            type: "image/png",
            purpose: "any",
          },
          {
            src: "/icon-256.png",
            sizes: "256x256",
            type: "image/png",
            purpose: "any",
          },
          {
            src: "/icon-384.png",
            sizes: "384x384",
            type: "image/png",
            purpose: "any",
          },
          {
            src: "/icon-144.png",
            sizes: "144x144",
            type: "image/png",
            purpose: "any",
          },
          {
            src: "/icon-128.png",
            sizes: "128x128",
            type: "image/png",
            purpose: "any",
          },
          {
            src: "/icon-96.png",
            sizes: "96x96",
            type: "image/png",
            purpose: "any",
          },
          {
            src: "/icon-72.png",
            sizes: "72x72",
            type: "image/png",
            purpose: "any",
          },
          {
            src: "/icon-64.png",
            sizes: "64x64",
            type: "image/png",
            purpose: "any",
          },
          {
            src: "/icon-48.png",
            sizes: "48x48",
            type: "image/png",
            purpose: "any",
          },
          {
            src: "/icon-32.png",
            sizes: "32x32",
            type: "image/png",
            purpose: "any",
          },
          {
            src: "/icon-16.png",
            sizes: "16x16",
            type: "image/png",
            purpose: "any",
          },
          {
            src: "/icon-maskable-512.png",
            sizes: "512x512",
            type: "image/png",
            purpose: "maskable",
          },
          {
            src: "/icon-maskable-192.png",
            sizes: "192x192",
            type: "image/png",
            purpose: "maskable",
          },
        ],
        shortcuts: [
          {
            name: "Today's Journal",
            short_name: "Today",
            description: "Open today's reflection journal",
            url: "/",
            icons: [{ src: "/icon-96.png", sizes: "96x96", type: "image/png" }],
          },
          {
            name: "Goals",
            short_name: "Goals",
            description: "View and manage your goals",
            url: "/goals",
            icons: [{ src: "/icon-96.png", sizes: "96x96", type: "image/png" }],
          },
          {
            name: "Habits Tracker",
            short_name: "Tracker",
            description: "Track your daily habits",
            url: "/habit-tracker",
            icons: [{ src: "/icon-96.png", sizes: "96x96", type: "image/png" }],
          },
        ],
      },

      injectManifest: {
        globPatterns: ["**/*.{js,css,html,ico,png,svg,webp,jpg,woff,woff2,wav}"],
        maximumFileSizeToCacheInBytes: 5 * 1024 * 1024,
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
    port: 3000,
    host: "0.0.0.0",
    allowedHosts: true,
    cors: true,
    headers: {
      "Access-Control-Allow-Origin": "*",
    },
  },

  build: {
    outDir: "dist",
    emptyOutDir: true,
    // Firestore is an always-used, independently cached vendor chunk. Its
    // minified size is ~620 kB (~165 kB gzip); splitting its tightly coupled
    // internals creates circular vendor chunks without reducing transferred
    // code. Keep the warning budget just above that measured production cost.
    chunkSizeWarningLimit: 650,
    rollupOptions: {
      output: {
        manualChunks(id) {
          if (id.includes("node_modules/react/") || id.includes("node_modules/react-dom/") || id.includes("node_modules/scheduler/") || id.includes("node_modules/wouter")) return "vendor-react";
          if (id.includes("node_modules/firebase/app") || id.includes("node_modules/@firebase/app") || id.includes("node_modules/@firebase/util") || id.includes("node_modules/@firebase/component") || id.includes("node_modules/@firebase/logger")) return "vendor-firebase-app";
          if (id.includes("node_modules/firebase/auth") || id.includes("node_modules/@firebase/auth")) return "vendor-firebase-auth";
          if (id.includes("node_modules/firebase/firestore") || id.includes("node_modules/@firebase/firestore")) return "vendor-firebase-firestore";
          if (id.includes("node_modules/framer-motion")) return "vendor-motion";
          if (id.includes("node_modules/lucide-react") || id.includes("node_modules/sonner")) return "vendor-ui";
          if (id.includes("node_modules/@radix-ui")) return "vendor-radix";
          if (id.includes("node_modules/date-fns") || id.includes("node_modules/react-day-picker")) return "vendor-dates";
          if (id.includes("node_modules/recharts") || id.includes("node_modules/victory-vendor") || id.includes("node_modules/d3-")) return "vendor-charts";
          if (id.includes("node_modules/@tanstack/react-query") || id.includes("node_modules/cmdk") || id.includes("node_modules/vaul") || id.includes("node_modules/zod")) return "vendor-misc";
        },
      },
    },
  },
});
