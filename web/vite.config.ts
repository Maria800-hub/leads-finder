import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

// In development the API runs on port 4000
export default defineConfig({
  plugins: [react()],
  server: { port: 5173, proxy: { '/api': 'http://127.0.0.1:4000', '/unsubscribe': 'http://127.0.0.1:4000' } },
  build: { outDir: 'dist', sourcemap: false }
});
