import react from '@vitejs/plugin-react'
import { defineConfig } from 'vite'

// WEB_PORT and PORT are set by the e2e run (playwright.config.ts) so it never
// shares ports with a dev server you have running. Defaults: 5173 and 8787.
const webPort = process.env.WEB_PORT ? Number(process.env.WEB_PORT) : 5173
const apiPort = process.env.PORT ?? '8787'

// https://vite.dev/config/
export default defineConfig({
  plugins: [react()],
  server: {
    port: webPort,
    strictPort: Boolean(process.env.WEB_PORT),
    proxy: {
      '/api': `http://localhost:${apiPort}`,
    },
  },
})
