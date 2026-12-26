import { resolve } from 'node:path'
import react from '@vitejs/plugin-react'
import { defineConfig } from 'electron-vite'

const shared = resolve('src/shared')

export default defineConfig({
  main: { resolve: { alias: { '@shared': shared } } },
  // Sandbox açık preload yalnız CommonJS yükleyebilir.
  preload: {
    resolve: { alias: { '@shared': shared } },
    build: { rollupOptions: { output: { format: 'cjs', entryFileNames: '[name].cjs' } } }
  },
  renderer: {
    build: { minify: true },
    resolve: { alias: { '@shared': shared, '@': resolve('src/renderer/src') } },
    plugins: [react()]
  }
})
