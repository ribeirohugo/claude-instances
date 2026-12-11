import { defineConfig } from 'vitest/config'

// Unit tests for code that runs without Electron (src/shared, src/main helpers,
// src/renderer formatting). electron.vite.config.ts builds the app itself.
export default defineConfig({
  test: {
    include: ['src/**/*.test.ts'],
    environment: 'node'
  }
})
