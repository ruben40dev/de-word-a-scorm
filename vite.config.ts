import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'
import tailwindcss from '@tailwindcss/vite'

export default defineConfig({
  base: './',
  plugins: [react(), tailwindcss()],
  build: {
    rolldownOptions: {
      output: {
        manualChunks(id) {
          if (id.includes('node_modules/motion')) return 'motion'
          if (id.includes('node_modules/lucide-react')) return 'icons'
          if (id.includes('node_modules/dompurify')) return 'sanitize'
          if (id.includes('node_modules/jszip')) return 'jszip'
          if (id.includes('node_modules/mammoth')) return 'mammoth'
        },
      },
    },
  },
})
