import react from '@vitejs/plugin-react';
import { defineConfig } from 'vite';

export default defineConfig({
  plugins: [react()],
  server: {
    // In dev, /api goes to the Express server so the client uses one origin (no CORS setup).
    // Must match the server's API_PORT (default 3001).
    proxy: { '/api': 'http://localhost:3001' },
  },
});
