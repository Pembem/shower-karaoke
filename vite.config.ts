import { defineConfig } from 'vitest/config';

export default defineConfig({
  // Relative base so the build works from any static host sub-path (e.g. GitHub Pages /repo/).
  base: './',
  build: {
    // iPad Pro 9.7" tops out at iPadOS 16 → Safari 16.x.
    target: 'safari16',
    cssTarget: 'safari16',
    assetsInlineLimit: 0,
    rollupOptions: {
      // callback.html = the Spotify redirect target (GitHub Pages serves /callback from it).
      input: { main: 'index.html', callback: 'callback.html' },
    },
  },
  test: {
    include: ['tests/**/*.test.ts'],
  },
});
