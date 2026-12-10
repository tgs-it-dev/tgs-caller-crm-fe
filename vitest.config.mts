import { fileURLToPath } from 'node:url'
import { defineConfig } from 'vitest/config'

// Unit and component tests. Requests go to an absolute address, answered by
// MSW's Node server in the component test, so nothing reaches a real backend.
export default defineConfig({
  resolve: {
    alias: { '@': fileURLToPath(new URL('./', import.meta.url)) },
  },
  test: {
    environment: 'jsdom',
    include: ['tests/**/*.test.{ts,tsx}'],
    // jsdom's own origin, so MSW's relative handlers match the absolute requests.
    env: { NEXT_PUBLIC_API_URL: 'http://localhost:3000' },
  },
})
