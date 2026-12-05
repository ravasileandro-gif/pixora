# Componentes de terceros

Pixora (MIT) incluye o usa estos componentes. Sus licencias se respetan; los textos completos están en cada
paquete dentro de `node_modules/` y, en la app de escritorio, junto al ejecutable (`LICENSES.chromium.html` y
`LICENSE.electron.txt`).

| Componente | Licencia | Uso |
|---|---|---|
| React, React DOM | MIT | Interfaz |
| Vite, Tailwind CSS | MIT | Build y estilos |
| ag-psd | MIT | Leer y escribir PSD |
| LittleCMS (vía lcms-wasm) | MIT | Perfiles ICC, CMYK |
| LibRaw (vía libraw-wasm, ISC) | LGPL-2.1 o CDDL-1.0 | Revelado RAW. Se distribuye como módulo WebAssembly aparte, que se puede reemplazar por otra compilación de LibRaw. Código fuente: https://github.com/LibRaw/LibRaw y https://github.com/ybouane/LibRaw-Wasm |
| ONNX Runtime Web | MIT | Inferencia del modelo de segmentación |
| U²-Net / U²-Netp (`public/models/u2netp.onnx`) | Apache-2.0 | Selección de sujeto y quitar fondo. © Xuebin Qin et al., «U²-Net: Going Deeper with Nested U-Structure for Salient Object Detection», https://github.com/xuebinqin/U-2-Net. Archivo obtenido de https://github.com/danielgatis/rembg (MIT), sin modificaciones. |
| Electron | MIT | App de escritorio (incluye Chromium, con sus licencias) |
| Model Context Protocol SDK | MIT | Servidor MCP de la app de escritorio |
| Zod | MIT | Validación de argumentos del servidor MCP |
