import path from "path";
import tailwindcss from "@tailwindcss/vite";
import react from "@vitejs/plugin-react";
import { defineConfig } from "vite";
import { VitePWA } from "vite-plugin-pwa";

export default defineConfig({
  plugins: [
    react(),
    tailwindcss(),
    VitePWA({
      registerType: "autoUpdate",
      injectRegister: null,
      includeAssets: [
        "app-icon.png",
        "favicon.svg",
        "pwa-192x192.svg",
        "pwa-512x512.svg",
        "pwa-512x512-maskable.svg",
        "push-sw.js",
      ],
      manifest: {
        name: "UniStudy AI — Studio Universitario",
        short_name: "UniStudy",
        description:
          "PWA universitaria multi-esame per preparare scritto e orale (18–30L) con ripetizione spaziata, lezioni guidate e Tutor AI.",
        theme_color: "#090B10",
        background_color: "#090B10",
        display: "standalone",
        display_override: ["window-controls-overlay", "standalone"],
        orientation: "portrait",
        scope: "/",
        start_url: "/",
        lang: "it",
        categories: ["education", "productivity"],
        icons: [
          {
            src: "app-icon.png",
            sizes: "512x512",
            type: "image/png",
          },
          {
            src: "app-icon.png",
            sizes: "512x512",
            type: "image/png",
            purpose: "any maskable",
          },
          {
            src: "pwa-192x192.svg",
            sizes: "192x192",
            type: "image/svg+xml",
          },
          {
            src: "pwa-512x512.svg",
            sizes: "512x512",
            type: "image/svg+xml",
          },
          {
            src: "pwa-512x512-maskable.svg",
            sizes: "512x512",
            type: "image/svg+xml",
            purpose: "maskable",
          },
        ],
        shortcuts: [
          {
            name: "Carica Appunti",
            short_name: "Carica",
            description: "Carica un PDF, LaTeX, Markdown o testo",
            url: "/?screen=upload",
            icons: [{ src: "app-icon.png", sizes: "512x512" }],
          },
          {
            name: "Piano di Studio",
            short_name: "Piano",
            description: "Vedi obiettivo giornaliero e timer Avvio Rapido",
            url: "/?screen=planner",
            icons: [{ src: "app-icon.png", sizes: "512x512" }],
          },
          {
            name: "Progressi",
            short_name: "Progressi",
            description: "Controlla statistiche e padronanza dei concetti",
            url: "/?screen=progress",
            icons: [{ src: "app-icon.png", sizes: "512x512" }],
          },
        ],
        screenshots: [],
        prefer_related_applications: false,
      },
      workbox: {
        importScripts: ["/push-sw.js"],
        skipWaiting: true,
        clientsClaim: true,
        cleanupOutdatedCaches: true,
        navigateFallback: null,
        maximumFileSizeToCacheInBytes: 5 * 1024 * 1024,
        globPatterns: ["**/*.{js,css,svg,png,ico,woff2,ttf}"],
        runtimeCaching: [
          {
            urlPattern: ({ request }) => request.mode === "navigate",
            handler: "NetworkFirst",
            options: {
              cacheName: "html-navigation-cache",
              networkTimeoutSeconds: 4,
              cacheableResponse: {
                statuses: [0, 200],
              },
            },
          },
          {
            urlPattern: /^https:\/\/fonts\.googleapis\.com\/.*/i,
            handler: "CacheFirst",
            options: {
              cacheName: "google-fonts-cache",
              expiration: {
                maxEntries: 10,
                maxAgeSeconds: 60 * 60 * 24 * 365,
              },
              cacheableResponse: {
                statuses: [0, 200],
              },
            },
          },
          {
            urlPattern: /^https:\/\/fonts\.gstatic\.com\/.*/i,
            handler: "CacheFirst",
            options: {
              cacheName: "gstatic-fonts-cache",
              expiration: {
                maxEntries: 10,
                maxAgeSeconds: 60 * 60 * 24 * 365,
              },
              cacheableResponse: {
                statuses: [0, 200],
              },
            },
          },
        ],
      },
    }),
  ],
  resolve: {
    alias: {
      "@": path.resolve(__dirname, "./src"),
    },
  },
});
