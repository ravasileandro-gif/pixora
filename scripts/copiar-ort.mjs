// Copia el runtime WASM de onnxruntime-web a public/ort/ para servirlo localmente (funciona sin conexión).
import { copyFileSync, mkdirSync } from 'node:fs'
const src = 'node_modules/onnxruntime-web/dist/', dst = 'public/ort/'
mkdirSync(dst, { recursive: true })
for (const f of ['ort-wasm-simd-threaded.wasm', 'ort-wasm-simd-threaded.mjs']) copyFileSync(src + f, dst + f)
console.log('onnxruntime-web copiado a public/ort/')
