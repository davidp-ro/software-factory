import tailwindcss from "@tailwindcss/vite";
import { minimal2023Preset } from "@vite-pwa/assets-generator/config";
import react from "@vitejs/plugin-react";
import { defineConfig } from "vite";
import { VitePWA } from "vite-plugin-pwa";

const ground = "#15171b";
const filled = { padding: 0.12, resizeOptions: { background: ground } };

export default defineConfig({
  plugins: [
    react(),
    tailwindcss(),
    VitePWA({
      registerType: "autoUpdate",
      pwaAssets: {
        image: "public/icon.svg",
        overrideManifestIcons: true,
        preset: {
          ...minimal2023Preset,
          maskable: { ...minimal2023Preset.maskable, ...filled },
          apple: { ...minimal2023Preset.apple, ...filled },
        },
      },
      manifest: {
        name: "Software Factory",
        short_name: "Factory",
        description: "Local Claude Code agents for Linear tickets and PR reviews",
        display: "standalone",
        start_url: "/overview",
        scope: "/",
        theme_color: ground,
        background_color: ground,
      },
      workbox: {
        globPatterns: ["**/*.{js,css,html,svg,png,ico,woff2}"],
        navigateFallback: "/index.html",
        navigateFallbackDenylist: [/^\/api\//],
        runtimeCaching: [],
      },
    }),
  ],
  server: {
    port: 5173,
    strictPort: true,
    proxy: {
      "/api": {
        target: "http://127.0.0.1:4318",
        changeOrigin: false,
        // SSE connections stay open indefinitely
        timeout: 0,
        proxyTimeout: 0,
      },
    },
  },
  // Served from localhost, so one bundle is fine
  build: { outDir: "dist", chunkSizeWarningLimit: 1000 },
});
