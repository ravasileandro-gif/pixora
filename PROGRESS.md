# Progreso

## Fase 0 — Diseño ✅ (2026-12-05)

- `ARCHITECTURE.md`: decisiones, modelo de datos, tiles, historial, render, memoria, riesgos y mediciones.
- Prototipo descartable en `prototipo/` (abrir `/prototipo/index.html`; parámetros `?size=&layers=&gpuMiB=`).
- Mediciones reales (Intel UHD, Edge headless, 20 capas llenas de 4000²): pincel p50 7 ms (una corrida con la
  máquina ocupada: p50 21 / p95 35 ms), deshacer 6–145 ms, zoom/paneo p50 7 ms. Detalle en ARCHITECTURE.md.
- Captura: `docs/capturas/fase-0-prototipo.png`.

Dependencias (licencia, última publicación al 2026-12-05):

| Paquete | Licencia | Por qué |
|---|---|---|
| react, react-dom 19 | MIT | UI (requisito) |
| vite 8, @vitejs/plugin-react | MIT | build (requisito) |
| typescript 6.0 | Apache-2.0 | requisito; la 7 todavía no la soporta typescript-eslint |
| tailwindcss 4, @tailwindcss/vite | MIT | estilos (requisito) |
| vitest 5 | MIT | tests de lógica (requisito) |
| @playwright/test 1.65 | Apache-2.0 | flujos y píxeles (requisito) |
| eslint 10, typescript-eslint, eslint-plugin-react-hooks, globals | MIT | lint |

Verificado: `npm run lint`, `npm run typecheck`, `npm test` (sin tests todavía), `npm run build`.
