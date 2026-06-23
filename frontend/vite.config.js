import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'
import path from 'path'
import { fileURLToPath } from 'url'

const __dirname = path.dirname(fileURLToPath(import.meta.url))

// https://vite.dev/config/
export default defineConfig({
  plugins: [react()],

  server: {
    proxy: {
      '/api': {
        target: 'http://127.0.0.1:8000',
        changeOrigin: true,
        rewrite: (path) => path.replace(/^\/api/, '')
      }
    }
  },

  // Stub Node.js built-ins that face-api.js references in its Node env shim.
  // These code paths are never executed in the browser — the stubs just silence
  // Vite's "externalized for browser compatibility" warning cleanly.
  resolve: {
    alias: {
      'fs':   path.resolve(__dirname, 'src/stubs/empty.js'),
      'path': path.resolve(__dirname, 'src/stubs/empty.js'),
    },
  },

  // Suppress chunk size warning — face-api.js weights loaded lazily from CDN
  build: {
    chunkSizeWarningLimit: 800,
  },
})


