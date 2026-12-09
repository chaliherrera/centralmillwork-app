import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'
import path from 'path'

// En dev el proxy apunta al backend local (4000). API_PROXY permite levantar una
// segunda copia en otro puerto sin pisar la primera (ej. API_PROXY=http://localhost:4200).
const API_PROXY = process.env.API_PROXY ?? 'http://localhost:4000'

export default defineConfig({
  plugins: [react()],
  resolve: {
    alias: {
      '@': path.resolve(__dirname, './src'),
    },
  },
  server: {
    port: 3000,
    host: true,  // escucha en 0.0.0.0 — permite acceso desde iPad/celular vía IP local
    proxy: {
      '/api': {
        target: API_PROXY,
        changeOrigin: true,
      },
      // Uploads locales: el backend los sirve como estáticos en /uploads/<file>.
      // En prod Express sirve frontend + uploads en el mismo origin, pero en
      // dev Vite necesita este proxy para que los <a href="/uploads/...">
      // de imágenes y PDFs no caigan en el catch-all de la SPA.
      '/uploads': {
        target: API_PROXY,
        changeOrigin: true,
      },
    },
  },
})
