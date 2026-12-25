import react from '@vitejs/plugin-react'
import tailwindcss from '@tailwindcss/vite'
import { defineConfig } from 'vite'
import { VitePWA } from 'vite-plugin-pwa'

// https://vite.dev/config/
export default defineConfig({
  // The commit this build came from (Vercel sets it), shown in Settings so
  // "which version am I running?" has a one-look answer.
  define: {
    __BUILD__: JSON.stringify((process.env.VERCEL_GIT_COMMIT_SHA ?? 'dev').slice(0, 7)),
  },
  plugins: [
    react(),
    tailwindcss(),
    VitePWA({
      registerType: 'autoUpdate',
      includeAssets: ['favicon.svg', 'icons/apple-touch-icon.png'],
      manifest: {
        name: 'Coach’s Notebook',
        short_name: 'Coach’s Notebook',
        description: 'Plan chess lessons, present them at the board and teach them live, one-to-one or in a group.',
        start_url: '/',
        display: 'standalone',
        orientation: 'any',
        background_color: '#f4f3ef',
        theme_color: '#f4f3ef',
        icons: [
          { src: 'icons/icon-192.png', sizes: '192x192', type: 'image/png' },
          { src: 'icons/icon-512.png', sizes: '512x512', type: 'image/png' },
          { src: 'icons/icon-512-maskable.png', sizes: '512x512', type: 'image/png', purpose: 'maskable' },
        ],
      },
      workbox: {
        globPatterns: ['**/*.{js,css,html,svg,png,jpg,jpeg,webp,ico,woff2}'],
        // Every theme's pictures together are bigger than the app; a device
        // keeps the ones it shows (below) and never downloads the rest.
        globIgnores: ['skins/**'],
        // The display fonts come from Google; keep a copy so the skins look
        // the same with no connection.
        runtimeCaching: [
          {
            urlPattern: /^https:\/\/fonts\.googleapis\.com\//,
            handler: 'StaleWhileRevalidate',
            options: { cacheName: 'google-fonts-css', expiration: { maxEntries: 8, maxAgeSeconds: 60 * 60 * 24 * 365 } },
          },
          {
            urlPattern: /^https:\/\/fonts\.gstatic\.com\//,
            handler: 'CacheFirst',
            options: {
              cacheName: 'google-fonts-files',
              expiration: { maxEntries: 40, maxAgeSeconds: 60 * 60 * 24 * 365 },
              cacheableResponse: { statuses: [0, 200] },
            },
          },
          {
            // A theme's wall, board and artwork: kept from the first time it's
            // on, and checked for a newer one (a re-import) each time after.
            urlPattern: ({ url, sameOrigin }) => sameOrigin && url.pathname.startsWith('/skins/'),
            handler: 'StaleWhileRevalidate',
            options: { cacheName: 'theme-art', expiration: { maxEntries: 60 }, cacheableResponse: { statuses: [200] } },
          },
          {
            // Move sounds, each theme's own included: kept once heard, and
            // checked for a newer one (a re-import) each time after. Apart
            // from the engine, so a run through the themes can't push it out.
            urlPattern: ({ url, sameOrigin }) => sameOrigin && url.pathname.startsWith('/sounds/'),
            handler: 'StaleWhileRevalidate',
            options: { cacheName: 'sounds', expiration: { maxEntries: 200 }, cacheableResponse: { statuses: [200] } },
          },
          {
            // The analysis board's engine (Stockfish's WASM and its 40 MB
            // network): fetched the first time the board opens, then kept, so
            // it works with no connection after that. The files never change
            // under the same name.
            urlPattern: ({ url }) => url.pathname.startsWith('/stockfish/'),
            handler: 'CacheFirst',
            options: {
              cacheName: 'analysis-engine',
              expiration: { maxEntries: 30 },
              cacheableResponse: { statuses: [0, 200] },
            },
          },
        ],
        navigateFallback: 'index.html',
        // Supabase calls are cached by the query layer (localStorage persister),
        // so the service worker only needs to own the app shell.
        // /api is the agent connector (a Vercel function), never the app shell.
        navigateFallbackDenylist: [/^\/rest\//, /^\/auth\//, /^\/api\//],
      },
    }),
  ],
})
