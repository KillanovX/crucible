<div align="center">
  <h1><sub><img src="../../public/logo.svg" alt="" width="36" height="36" /></sub> ModelMark</h1>
  <h3>El mismo prompt, varios modelos, lado a lado.</h3>
  <p>Benchmark local para Claude Code, Antigravity (<code>agy</code>) y Codex, con vista previa, tokens, costo y cuota.</p>
  <p><sub>
    <a href="../../README.md" lang="pt-BR">Português</a> · <a href="README.en.md" lang="en">English</a> · <strong lang="es">Español</strong>
  </sub></p>
</div>

<p align="center">
  <img src="../media/overview.png" alt="Comparación lado a lado de tres instancias con vista previa, métricas y nota" width="100%" />
</p>

## Qué puedes hacer

- **Comparar lado a lado**: escribe el prompt una vez, elige herramienta, modelo, esfuerzo y modo, y mira las vistas previas en vivo.
- **Medir tokens, costo y cuota**: costo exacto en Claude, estimado en agy y Codex.
- **Evaluación a ciegas**: las tarjetas aparecen como "Modelo A/B/C" en orden aleatorio hasta que lo desactives.
- **Compartir**: enlace con vencimiento y revocación inmediata, o un zip para abrir sin conexión.
- **Biblioteca de prompts**: prompts de web, backend, datos, imagen, video, SQL y más, con verificación automática y una lista de verificación que nunca se envía al modelo.
- **Suites**: varios prompts de la biblioteca a la vez, un benchmark tras otro, con un marcador combinado por configuración.
- **Conversaciones de varios turnos**: hasta 5 pedidos de ajuste enviados en la misma sesión a todas las instancias.
- **Repeticiones y reanudación**: "Ejecutar de nuevo" agrega una repetición y conserva la anterior; las instancias interrumpidas se pueden reanudar.
- **Línea de tiempo y diff de código**: cada llamada a herramienta con categoría y duración; diff archivo por archivo entre dos instancias.
- **Costo y calidad**: costo por prueba aprobada y gráfico costo × calidad con la frontera de Pareto; estimación de costo y cuota de 5 horas antes de ejecutar.
- **Votación en los enlaces**: quien abre el enlace elige el mejor resultado, incluso en el paquete ciego.
- **Más herramientas (experimental)**: OpenCode, Cursor CLI y Aider; consulta [docs/providers.md](../providers.md) (en portugués) para agregar otras.
- **Neutral por diseño**: mismas reglas, permisos y límite de tiempo para todas las instancias.
- **Local y sin dependencias**: solo Node, sin `npm install`, sin cuenta.

## Empezar

Requiere [Node 18+](https://nodejs.org) y los CLIs que quieras comparar, ya instalados y con sesión iniciada (`claude`, `agy`, `codex`).

```sh
git clone https://github.com/KillanovX/modelmark.git
cd modelmark
node server.js
```

En Windows también puedes hacer doble clic en `start.cmd`. Abre http://localhost:4317, elige un prompt de la biblioteca, marca las instancias y ejecuta.

> [!WARNING]
> Los benchmarks de Claude Code gastan la misma cuota de 5 horas de tu suscripción. No reinicies el servidor con un benchmark en curso: las instancias se interrumpen.

## Modos

| Modo | Claude Code | agy / Codex |
|---|---|---|
| Solo el modelo | `--setting-sources project --strict-mcp-config --disable-slash-commands` | parcial (no hay flags para desactivar el contexto global) |
| Con skills | igual, más las skills elegidas copiadas a `.claude/skills` | copiadas a `.agents/skills` |
| Libre | tu entorno normal | tu entorno normal |

Solo en Claude la app puede **verificar** qué se cargó (plugins, skills, MCP).

## Compartir resultados

- **Enlace** (Cloudflare Pages): página de solo lectura, de 1 a 90 días o sin vencimiento, revocación inmediata.
- **Zip**: se abre sin conexión, sin vencimiento ni revocación.

Configuración del enlace (una vez): crea un token de API con **Account → Cloudflare Pages: Edit** y **Workers KV Storage: Edit**, luego ejecuta `node cloudflare-publish.js token <token>`, `node cloudflare-publish.js account <id de cuenta>` y `node cloudflare-publish.js setup`. Los secretos quedan en `data/cloudflare.json`, que no se versiona.

## Más

Los detalles completos (estructura de aislamiento, formato de prompts, `providers.json`, precios, problemas comunes) están en el [README en portugués](../../README.md). Las contribuciones son bienvenidas: consulta [CLAUDE.md](../../CLAUDE.md).
