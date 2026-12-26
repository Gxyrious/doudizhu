import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'

const target = 'http://127.0.0.1:3088'
export default defineConfig({
  plugins: [react()],
  server: {
    proxy: {
      '/socket.io': { target, ws: true },
      '/api': target,
      '/health': target,
    },
  },
  build: {
    outDir: 'dist/web',
    rollupOptions: {
      output: {
        manualChunks: { react: ['react', 'react-dom/client'], i18n: ['i18next', 'react-i18next'] },
      },
    },
  },
})
