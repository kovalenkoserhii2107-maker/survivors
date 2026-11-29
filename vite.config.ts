import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'
import tailwindcss from '@tailwindcss/vite'
import { VitePWA } from 'vite-plugin-pwa'

// base: './' — относительные пути, чтобы сайт работал по адресу https://<логин>.github.io/<репозиторий>/
export default defineConfig({
  base: './',
  define: {
    __APP_VERSION__: JSON.stringify(process.env.npm_package_version ?? '0.0.0'),
    // номер сборки (коммит) и время — видно в «Ещё», чтобы понять, свежая ли версия на телефоне
    __BUILD_ID__: JSON.stringify((process.env.GITHUB_SHA ?? 'local').slice(0, 7)),
    __BUILD_TIME__: JSON.stringify(new Date().toISOString()),
  },
  plugins: [
    react(),
    tailwindcss(),
    VitePWA({
      // Новая версия ставится сразу после скачивания; когда перезапустить экран,
      // решает src/lib/updates.ts (частые проверки, перезапуск в безопасный момент)
      registerType: 'autoUpdate',
      injectRegister: false,
      includeAssets: ['favicon-32x32.png', 'apple-touch-icon-180x180.png', 'logo.svg'],
      manifest: {
        id: 'survivors',
        name: 'SURVIVORS',
        short_name: 'SURVIVORS',
        description: 'Семейный план выхода из долгов и бюджет',
        lang: 'ru',
        start_url: '.',
        scope: '.',
        display: 'standalone',
        orientation: 'portrait',
        background_color: '#f6f4ef',
        theme_color: '#f6f4ef',
        icons: [
          { src: 'pwa-64x64.png', sizes: '64x64', type: 'image/png' },
          { src: 'pwa-192x192.png', sizes: '192x192', type: 'image/png' },
          { src: 'pwa-512x512.png', sizes: '512x512', type: 'image/png' },
          { src: 'maskable-icon-512x512.png', sizes: '512x512', type: 'image/png', purpose: 'maskable' },
        ],
      },
      workbox: {
        // Кешируем весь интерфейс — приложение открывается без интернета
        globPatterns: ['**/*.{js,mjs,css,html,svg,png,webmanifest}'],
        maximumFileSizeToCacheInBytes: 5 * 1024 * 1024,
        cleanupOutdatedCaches: true,
        // Новая версия включается сразу после скачивания, а не «когда закроют все окна»:
        // на iPhone приложение с экрана «Домой» почти никогда не закрывается полностью, и обновление ждало днями
        skipWaiting: true,
        clientsClaim: true,
        runtimeCaching: [
          {
            // шрифт Manrope: один раз скачали — дальше работает и без интернета
            urlPattern: ({ url }) => url.origin === 'https://fonts.googleapis.com' || url.origin === 'https://fonts.gstatic.com',
            handler: 'CacheFirst',
            options: { cacheName: 'fonts', expiration: { maxEntries: 20, maxAgeSeconds: 365 * 24 * 3600 }, cacheableResponse: { statuses: [0, 200] } },
          },
          {
            // Акции: сначала сеть, без сети — последняя сохранённая версия
            urlPattern: ({ url }) => /\/data\/(promos|price-history)\.json$/.test(url.pathname),
            handler: 'NetworkFirst',
            options: { cacheName: 'promos-data', expiration: { maxEntries: 5 } },
          },
        ],
      },
    }),
  ],
  build: {
    chunkSizeWarningLimit: 1500,
    rolldownOptions: {
      output: {
        // Библиотеки меняются редко — в отдельных файлах с постоянным именем.
        // При обновлении телефон скачивает только код самого приложения, а не 1,3 МБ целиком.
        codeSplitting: {
          groups: [
            { name: 'firebase', test: /node_modules[\\/](firebase|@firebase|idb)[\\/]/ },
            { name: 'react', test: /node_modules[\\/](react|react-dom|react-router|react-router-dom|scheduler)[\\/]/ },
            { name: 'icons', test: /node_modules[\\/]lucide-react[\\/]/ },
          ],
        },
      },
    },
  },
})
