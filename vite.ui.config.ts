import { resolve } from 'node:path'
import react from '@vitejs/plugin-react'
import { defineConfig } from 'vite'

// Arayüzü Electron olmadan, sahte API ile tarayıcıda açar.
export default defineConfig({
  root: 'src/renderer',
  resolve: { alias: { '@shared': resolve('src/shared'), '@': resolve('src/renderer/src') } },
  plugins: [react()],
  server: { port: 5199, strictPort: true, host: '127.0.0.1' }
})
