import react from '@vitejs/plugin-react';
import { defineConfig } from 'vitest/config';

// GitHub Pages serves the app from https://<user>.github.io/<repo>/,
// so production assets (including the PDF.js worker) need the repo base path.
const PAGES_BASE = '/pdf-insight/';

export default defineConfig(({ command }) => ({
  base: command === 'build' ? (process.env.VITE_BASE ?? PAGES_BASE) : '/',
  plugins: [react()],
  build: {
    target: 'es2022',
    sourcemap: false,
  },
  test: {
    environment: 'jsdom',
    setupFiles: ['./src/test/setup.ts'],
    include: ['src/**/*.test.{ts,tsx}', 'worker/test/**/*.test.ts'],
    restoreMocks: true,
  },
}));
