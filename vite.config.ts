import solid from '@solidjs/vite-plugin'
import { defineConfig } from 'vite'

export default defineConfig({
  // Relative base so the build works at https://<user>.github.io/christmas-story/
  // (and anywhere else) without hardcoding the repo name.
  base: './',
  plugins: [solid()],
})
