import { defineConfig, loadEnv } from "vite";
import react from "@vitejs/plugin-react";
import { VitePWA } from "vite-plugin-pwa";
import { PWA_WORKBOX } from "./pwaWorkbox";
import { seoMetaPlugin } from "./seoMeta";
import path from "path";
export default defineConfig(function (_a) {
    var mode = _a.mode;
    return ({
        cacheDir: "/tmp/vite-cache",
        plugins: [
            react(),
            // google-site-verification / yandex-verification <meta>, only when their env is set.
            seoMetaPlugin(loadEnv(mode, process.cwd(), "VITE_")),
            VitePWA({
                // Not "autoUpdate": that reloads the open page itself once a new worker takes over (pwaWorkbox.ts).
                registerType: "prompt",
                includeAssets: ["favicon.ico", "apple-touch-icon.png", "masked-icon.svg"],
                manifest: {
                    name: "andoza.ai",
                    short_name: "andoza.ai",
                    description: "Kvartira ta'mirlash",
                    theme_color: "#2F55D4",
                    background_color: "#F6F4EF",
                    display: "standalone",
                    start_url: "/",
                    icons: [
                        {
                            src: "/icons/icon-192x192.png",
                            sizes: "192x192",
                            type: "image/png",
                        },
                        {
                            src: "/icons/icon-512x512.png",
                            sizes: "512x512",
                            type: "image/png",
                        },
                        {
                            src: "/icons/icon-maskable-512x512.png",
                            sizes: "512x512",
                            type: "image/png",
                            purpose: "maskable",
                        },
                    ],
                },
                workbox: PWA_WORKBOX,
            }),
        ],
        resolve: {
            alias: {
                "@": path.resolve(__dirname, "./src"),
            },
        },
        build: {
            rollupOptions: {
                output: {
                    // Split the heavy Three.js / React-Three ecosystem into dedicated
                    // vendor chunks. These are only pulled in by the lazy-loaded studio
                    // pages, so they stay out of the initial bundle and are cached/shared
                    // across every 3D page (ThreeDPage, Placement, Walkthrough, Isometric).
                    manualChunks: function (id) {
                        if (!id.includes("node_modules"))
                            return;
                        // Loaded only when VITE_POSTHOG_KEY is set (lib/analytics); kept out of the SW precache.
                        if (/[\\/]node_modules[\\/](posthog-js|@posthog)[\\/]/.test(id)) {
                            return "posthog-vendor";
                        }
                        if (/[\\/]node_modules[\\/](three|three-stdlib)[\\/]/.test(id)) {
                            return "three-vendor";
                        }
                        if (id.includes("@react-three") ||
                            /[\\/]node_modules[\\/](postprocessing|maath)[\\/]/.test(id)) {
                            return "react-three-vendor";
                        }
                    },
                },
            },
        },
        server: {
            // Inotify events don't cross the Windows→Docker bind mount, so Vite's
            // module cache goes stale without polling (edits silently never served).
            watch: {
                usePolling: true,
                interval: 800,
            },
            proxy: {
                // Overridable so local dev can point at the production backend
                // (VITE_API_PROXY_TARGET=https://andozaai.uz) instead of the
                // local docker backend. Proxying server-side keeps every request
                // same-origin from the browser's point of view (still localhost:5173)
                // — required because the backend's auth cookies are SameSite=Lax and
                // would never be attached to a direct cross-origin fetch() from
                // localhost to the prod domain, only to genuinely same-origin ones.
                "^/(api|media)/": {
                    target: process.env.VITE_API_PROXY_TARGET || "http://localhost:8000",
                    changeOrigin: true,
                    secure: true,
                },
            },
        },
    });
});
