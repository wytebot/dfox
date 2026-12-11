import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

export default defineConfig({
  plugins: [react()],
  define: { __BUILD_ID__: JSON.stringify(new Date().toISOString().slice(0, 16).replace('T', ' ') + ' UTC') },
  server: { host: '0.0.0.0' },
  build: {
    target: ['es2019', 'chrome70', 'safari13'],
    cssTarget: 'chrome70',
    // Screens, Firebase, JSZip and the MP3 encoder are dynamic imports, so they are separate chunks that
    // load on demand. React is pinned to its own long-cacheable chunk so app updates do not re-download it.
    rollupOptions: {
      output: {
        manualChunks(id) {
          if (/node_modules\/(react|react-dom|scheduler)\//.test(id)) return 'react';
        },
      },
    },
    chunkSizeWarningLimit: 700,
    reportCompressedSize: false,
  },
});
