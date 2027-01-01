import path from 'node:path'
import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'
import tailwindcss from '@tailwindcss/vite'

const backend = {
  target: process.env.OMNI_BACKEND_URL ?? 'http://127.0.0.1:28080',
  changeOrigin: true,
}

// https://vite.dev/config/
export default defineConfig({
  plugins: [react(), tailwindcss()],
  resolve: {
    alias: {
      '@': path.resolve(import.meta.dirname, './src'),
    },
  },
  build: {
    // rust-embed reads `frontend/dist/`; this path is relative to vite.config.ts.
    outDir: 'dist',
    emptyOutDir: true,
  },
  server: {
    // Forward API requests, raw files and embedded documentation to Rust.
    proxy: {
      '/api': { ...backend },
      '/raw': { ...backend },
      '/docs': { ...backend },
    },
  },
})
