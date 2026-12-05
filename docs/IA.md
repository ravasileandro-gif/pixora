# Manejar Pixora con una IA (MCP)

La app de escritorio trae un servidor **MCP** (Model Context Protocol) para que un asistente de IA use Pixora como
herramienta: abrir y exportar archivos, trabajar con capas, filtros, ajustes, selecciones, quitar fondo, texto y
acciones grabadas, y **ver** el resultado. Todo lo que hace la IA queda en el historial y se deshace con Ctrl+Z.

## Activarlo

1. Abrí Pixora (escritorio) › **Archivo › Conectar con una IA…**
2. Marcá **Permitir que una IA maneje Pixora** (opcional: **Activarlo al abrir Pixora**).
3. Copiá la configuración para tu asistente (el diálogo ya trae la dirección y el token).

### Claude Code

```powershell
claude mcp add --transport http pixora http://127.0.0.1:47800/mcp --header "Authorization: Bearer TU_TOKEN"
```

### Claude Desktop, Cursor y otros clientes que usan configuración JSON

```json
{
  "mcpServers": {
    "pixora": {
      "command": "npx",
      "args": ["-y", "mcp-remote", "http://127.0.0.1:47800/mcp", "--header", "Authorization: Bearer TU_TOKEN"]
    }
  }
}
```

`mcp-remote` es un puente de la comunidad (npm) que convierte el servidor HTTP en uno local para esos clientes;
npx lo descarga la primera vez. Cualquier cliente con transporte HTTP (Streamable HTTP) puede conectarse directo.

## Herramientas

| Herramienta | Qué hace |
|---|---|
| `estado_documento` | Tamaño, capas (id, nombre, tipo, visibilidad, opacidad, modo), selección, historial y lo disponible (filtros con sus parámetros, ajustes, modos, acciones). Conviene empezar por acá. |
| `ver_imagen` | La imagen compuesta como PNG (reducida a `lado_maximo`, por defecto 1024). |
| `nuevo_documento` | `ancho`, `alto`, `fondo` (`white`/`transparent`). |
| `abrir_imagen` | `ruta` absoluta: PNG, JPG, WebP, PSD, RAW o `.pixora`. |
| `exportar` | `ruta` absoluta, `formato` (`png`, `jpeg`, `webp`, `psd`), `calidad`. |
| `guardar_proyecto` | `ruta` absoluta del `.pixora`. |
| `capa_nueva`, `capa_seleccionar`, `capa_duplicar`, `capa_eliminar` | Manejo de capas (por `id`). |
| `capa_propiedades` | `opacidad` (0–100), `modo` de fusión, `visible`, `nombre`. |
| `seleccionar` | `tipo`: `todo`, `nada`, `invertir`, `sujeto`, `rectangulo`/`elipse` (con `x`, `y`, `ancho`, `alto`). |
| `rellenar` | `color` `#rrggbb` (respeta la selección). |
| `aplicar_filtro` | `gaussianBlur`, `motionBlur`, `sharpen`, `noise`, `pixelate` con `parametros`. |
| `capa_ajuste` | `brightnessContrast`, `levels`, `curves`, `hueSaturation`, `colorBalance` con `parametros`. |
| `quitar_fondo` | Máscara con el sujeto de la capa activa (no destructivo). |
| `tamano_imagen` | `ancho` (y `alto`; sin alto mantiene la proporción). |
| `recortar` | `x`, `y`, `ancho`, `alto`. |
| `texto` | `texto`, `x`, `y`, `tamano`, `color`, `fuente`, `negrita`. |
| `deshacer`, `rehacer` | `pasos`. |
| `ejecutar_accion` | `nombre` de una acción grabada en el panel Acciones. |

## Seguridad

- **Apagado por defecto.** Se activa a mano (o al abrir, si lo marcás).
- Escucha **solo en este equipo** (127.0.0.1), con un **token** propio de tu instalación (se puede regenerar).
- Rechaza pedidos que vienen de un navegador (cabecera `Origin`) y con `Host` ajeno: una página web no puede usarlo.
- La IA puede leer y escribir **los archivos que le indiques**: activalo solo con asistentes en los que confíes.
- Configuración y token: `%APPDATA%\Pixora\mcp.json`.

Probado por `e2e-desktop/escritorio.spec.ts` (cliente MCP real contra la app de código y la empaquetada).
