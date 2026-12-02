/// <reference types="vitest/config" />
import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import { VitePWA } from 'vite-plugin-pwa';

export default defineConfig({
  base: './',
  plugins: [
    react(),
    VitePWA({
      registerType: 'autoUpdate',
      // The WebLLM runtime chunk is larger than Workbox's 2 MiB default; precache it so the app works offline.
      workbox: { maximumFileSizeToCacheInBytes: 10 * 1024 * 1024 },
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
