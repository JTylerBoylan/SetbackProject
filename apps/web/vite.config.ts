import tailwindcss from '@tailwindcss/vite';
import react from '@vitejs/plugin-react';
import { defineConfig } from 'vite';

export default defineConfig({
  plugins: [react(), tailwindcss()],
  server: {
    port: 5173,
    // In development the game server runs separately on :3000.
    proxy: { '/socket.io': { target: 'http://localhost:3000', ws: true } },
  },
});
