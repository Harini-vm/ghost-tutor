/// <reference types="vitest/config" />
import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import { VitePWA } from 'vite-plugin-pwa';

export default defineConfig({
  base: './',
  plugins: [
    react(),
    VitePWA({
      // A new deploy installs and takes over open tabs right away (skipWaiting + clientsClaim), and old caches are removed.
      registerType: 'autoUpdate',
      // The WebLLM runtime chunk is larger than Workbox's 2 MiB default; precache it so the app works offline.
      // The demo disc notes (public/demo/*.md) are precached too, so "Load demo disc" works offline.
      workbox: {
        skipWaiting: true,
        clientsClaim: true,
        cleanupOutdatedCaches: true,
        maximumFileSizeToCacheInBytes: 10 * 1024 * 1024,
        globPatterns: ['**/*.{js,css,html,ico,png,svg,md}'],
      },
      manifest: {
        name: 'Ghost Tutor',
        short_name: 'Ghost Tutor',
        description: 'An offline, private AI tutor that runs in your browser.',
        theme_color: '#0E0B16',
        background_color: '#0E0B16',
        display: 'standalone',
      },
    }),
  ],
  worker: { format: 'es' },
  test: {
    environment: 'jsdom',
    include: ['tests/**/*.test.{ts,tsx}'],
  },
});
