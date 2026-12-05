import { defineConfig } from 'vite';

export default defineConfig({
  root: 'client',
  publicDir: 'public',
  build: {
    outDir: '../dist/client',
    emptyOutDir: true,
    // Old-but-common phone browsers: iOS Safari 14+, Chrome/Samsung Internet from ~2019.
    target: ['es2019', 'safari14', 'chrome80', 'firefox78'],
    chunkSizeWarningLimit: 1500,
  },
  server: {
    host: true,
    port: 5173,
    proxy: { '/socket.io': { target: 'http://localhost:3000', ws: true } },
  },
});
