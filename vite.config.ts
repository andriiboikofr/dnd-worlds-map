import { defineConfig } from 'vitest/config'
import react from '@vitejs/plugin-react'
import { VitePWA } from 'vite-plugin-pwa'

export default defineConfig({
  base: './', // relative, so it works under any GitHub Pages sub-path
  define: { 'process.env.IS_PREACT': JSON.stringify('false') }, // Excalidraw reads this at runtime
  plugins: [
    react(),
    VitePWA({
      registerType: 'autoUpdate',
      manifest: false,
      workbox: {
        globPatterns: ['**/*.{js,css,html}'],
        maximumFileSizeToCacheInBytes: 8_000_000,
        runtimeCaching: [{ urlPattern: /\/fonts\//, handler: 'CacheFirst' }],
      },
    }),
  ],
})
