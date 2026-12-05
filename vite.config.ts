/// <reference types="vitest/config" />
import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'
import tailwindcss from '@tailwindcss/vite'

export default defineConfig({
  plugins: [react(), tailwindcss()],
  worker: { format: 'es' },
  // libraw-wasm crea su worker con una URL relativa al paquete: no se pre-empaqueta
  optimizeDeps: { exclude: ['libraw-wasm'], include: ['lcms-wasm', 'onnxruntime-web/wasm', 'ag-psd'] },
  test: { include: ['src/**/*.test.ts'], environment: 'node', passWithNoTests: true },
})
