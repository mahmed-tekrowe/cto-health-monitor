import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'

// API port follows the server's PORT env so the escape hatch works end-to-end.
const apiPort = process.env.PORT || 3001

export default defineConfig({
  plugins: [react()],
  server: {
    proxy: {
      '/api': `http://localhost:${apiPort}`
    }
  },
  build: {
    outDir: '../dist',
    emptyOutDir: true
  }
})
