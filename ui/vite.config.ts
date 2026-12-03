import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

export default defineConfig({
  plugins: [react()],
  base: './',
  build: {
    outDir: '../public',
    emptyOutDir: true,
    sourcemap: false,
  },
  server: {
    port: 5188,
    proxy: {
      '/api': 'http://127.0.0.1:20210',
      '/health': 'http://127.0.0.1:20210',
    },
  },
});
