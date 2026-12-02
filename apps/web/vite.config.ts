import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

// En Docker la API está en http://api:3000; fuera de Docker, en localhost
const api = process.env.API_PROXY_TARGET ?? 'http://localhost:3000';

export default defineConfig({
  plugins: [react()],
  server: {
    port: 5173,
    // En Docker sobre Windows los cambios de archivos no llegan como eventos: se usa sondeo
    watch: process.env.VITE_USE_POLLING === 'true' ? { usePolling: true, interval: 300 } : undefined,
    proxy: {
      '/api': api,
      '/socket.io': { target: api, ws: true },
    },
  },
});
