/// <reference types="vitest/config" />
import react from '@vitejs/plugin-react'
import { defineConfig } from 'vite'
import { offline } from './offline/plugin.ts'

// https://vite.dev/config/
export default defineConfig({
  plugins: [react(), offline()],
  test: {
    // tokens.test.ts reads the stylesheets as text.
    css: { include: [/src[\\/]styles[\\/]/] },
  },
  build: {
    rolldownOptions: {
      output: {
        // Keep third-party code in stable chunks so the app chunk stays
        // small and vendor code stays cached between releases.
        codeSplitting: {
          groups: [
            { name: 'vendor-react', test: /node_modules[\\/](react|react-dom|scheduler)[\\/]/ },
            { name: 'vendor-board', test: /node_modules[\\/](react-chessboard|@dnd-kit)[\\/]/ },
            { name: 'vendor-chess', test: /node_modules[\\/]chess\.js[\\/]/ },
            // App code shared by several screens: one chunk instead of a dozen
            // tiny ones, so first load needs fewer round trips.
            { name: 'app-shared', test: /[\\/]src[\\/]/, minShareCount: 2 },
          ],
        },
      },
    },
  },
})
