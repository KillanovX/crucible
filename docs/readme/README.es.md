<div align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="../media/logo-white.svg" />
    <source media="(prefers-color-scheme: light)" srcset="../media/logo-dark.svg" />
    <img src="../media/logo-white.svg" alt="Crucible" width="371" />
  </picture>
  <p>
    <a href="https://github.com/KillanovX/crucible/releases/latest"><img src="https://img.shields.io/github/v/release/KillanovX/crucible?style=flat-square&label=Windows%20App&color=52525b&labelColor=27272a" alt="Windows App Release" /></a>
    <img src="https://img.shields.io/badge/almacenamiento-SQLite%20local-52525b?style=flat-square&labelColor=27272a" alt="SQLite local" />
    <img src="https://img.shields.io/badge/node-22%2B-52525b?style=flat-square&labelColor=27272a" alt="Node 22+" />
    <img src="https://img.shields.io/badge/prompts-15-52525b?style=flat-square&labelColor=27272a" alt="15 prompts" />
  </p>
  <p><sub>
    <a href="../../README.md" lang="pt-BR">Português</a> · <a href="README.en.md" lang="en">English</a> · <strong lang="es">Español</strong>
  </sub></p>
  <h2>El mismo prompt, varios modelos, lado a lado.</h2>
  <p>Aplicación de escritorio local (Windows) y servidor Web/CLI para comparar Claude Code, Antigravity (<code>agy</code>), Codex CLI, OpenCode y cualquier CLI de agente — con onboarding guiado, SQLite local, carpetas, vista previa en vivo, línea de tiempo, tokens, costo y cuota continua.</p>
  <h3><a href="#empezar"><ins>Descargar / Empezar</ins></a> &nbsp;·&nbsp; <a href="#recursos"><ins>Recursos</ins></a> &nbsp;·&nbsp; <a href="#app-de-escritorio-y-persistencia"><ins>App Desktop</ins></a> &nbsp;·&nbsp; <a href="#agentes-soportados"><ins>Agentes</ins></a> &nbsp;·&nbsp; <a href="#compartir-resultados"><ins>Compartir →</ins></a></h3>
</div>

<p align="center">
  <img src="../media/overview.png" alt="Comparación lado a lado de tres instancias en Crucible con iconos de harness, carpetas en la barra lateral, vista previa en vivo, métricas, cuota y dock flotante" width="960" /><br />
  <sub>Tres instancias, el mismo prompt · carpetas laterales, iconos de harness, anillos de cuota y tema oscuro predeterminado</sub>
</p>

## Recursos

<table>
<tr>
<td width="50%" valign="middle">

### Bienvenida y onboarding guiado

En la primera apertura, Crucible te recibe en modo oscuro con **ChromeArcs WebGL** y un asistente en 3 pasos: detecta los CLIs en tu `PATH`, muestra tu carpeta SQLite (con importación heredada) y prepara tu primer benchmark sin gastar cuota.

</td>
<td width="50%">
  <img src="../media/feature-onboarding.gif" alt="Onboarding de Crucible con fondo ChromeArcs WebGL y asistente en 3 pasos para detectar CLIs, revisar SQLite y elegir el primer benchmark" width="100%" />
</td>
</tr>
<tr>
<td width="50%" valign="middle">

### Nuevo benchmark en pestañas y botón metálico

Formulario rediseñado en tres pestañas (**Prompt e instancias**, **Estandarización** y **Neutralidad**), iconos de cada harness, biblioteca con 15 prompts verificables, hasta 5 turnos adicionales, creación de suites y botón metálico WebGL2 **Ejecutar benchmark**.

</td>
<td width="50%">
  <img src="../media/feature-builder.gif" alt="Pantalla Nuevo benchmark rediseñada con pestañas, iconos de harness, turnos adicionales y constructor de suites" width="100%" />
</td>
</tr>
<tr>
<td width="50%" valign="middle">

### Ejecución en vivo, carpetas y cuota continua

Mientras los modelos trabajan, las tarjetas activas muestran la animación WebGL **GlyphBackground**, las carpetas organizan benchmarks y suites en la barra lateral (arrastrar y soltar o contraer con estado `Ejecutando`), y los anillos de cuota se actualizan en segundo plano con detalle al pasar el cursor.

</td>
<td width="50%">
  <img src="../media/feature-live-run.gif" alt="Ejecución en vivo con animación WebGL GlyphBackground en tarjetas activas, carpetas laterales y popover de cuota continua" width="100%" />
</td>
</tr>
<tr>
<td width="50%" valign="middle">

### Comparar lado a lado

Alterna entre tarjetas con vista previa en vivo, tabla ordenable por costo, tiempo o pruebas, y comparación lado a lado con prompt y configuración — además del dock flotante para limpiar archivos de workspace conservando las métricas.

</td>
<td width="50%">
  <img src="../media/feature-compare.gif" alt="Alternando entre tarjetas con iconos, tabla ordenable por costo y comparación lado a lado" width="100%" />
</td>
</tr>
<tr>
<td width="50%" valign="middle">

### Evaluar a ciegas

Un clic convierte las instancias en **Modelo A / B / C** en orden aleatorio y oculta iconos de harness, nombres de herramienta/modelo y métricas en tarjetas, tabla, comparativa y diff hasta que decidas revelarlos.

</td>
<td width="50%">
  <img src="../media/feature-blind.gif" alt="Activando evaluación a ciegas para mezclar las tarjetas como Modelo A, B y C ocultando iconos y nombres" width="100%" />
</td>
</tr>
<tr>
<td width="50%" valign="middle">

### Vista previa responsiva y checklist

Inspecciona el resultado en **Desktop**, **Tablet** y **Mobile** dentro de la app, alterna entre salidas (página, reporte de pruebas, tabla, JSON, imagen, video) y puntúa cada criterio de la lista de verificación oculta junto a la vista previa.

</td>
<td width="50%">
  <img src="../media/feature-preview.gif" alt="Vista previa responsiva Desktop, Tablet y Mobile y modal de checklist dividido" width="100%" />
</td>
</tr>
<tr>
<td width="50%" valign="middle">

### Línea de tiempo y diff de código

Revisa cada llamada de herramienta por categoría y duración, tiempo pensando vs. ejecutando, primer archivo escrito y diff archivo por archivo entre dos instancias.

</td>
<td width="50%">
  <img src="../media/feature-timeline-diff.gif" alt="Modal de línea de tiempo de herramientas y diff archivo por archivo entre instancias con iconos de harness" width="100%" />
</td>
</tr>
<tr>
<td width="50%" valign="middle">

### Marcador consolidado de suites

Ejecuta varios prompts con las mismas configuraciones y revisa el ranking unificado por pruebas aprobadas, checklist, nota, costo y tiempo total junto a la matriz por prompt.

</td>
<td width="50%">
  <img src="../media/feature-suite.png" alt="Vista de suite con marcador consolidado por configuración y matriz por prompt" width="100%" />
</td>
</tr>
<tr>
<td width="50%" valign="middle">

### Historial, ranking y frontera de Pareto

Analiza ejecuciones por herramienta, prompt, tipo y período con ranking agregado y gráfico costo × calidad destacando la frontera de Pareto.

</td>
<td width="50%">
  <img src="../media/feature-history.png" alt="Historial con gráfico costo por calidad destacando la frontera de Pareto y ranking" width="100%" />
</td>
</tr>
<tr>
<td width="50%" valign="middle">

### App de escritorio, SQLite, respaldo y auto-update

Configura tema Oscuro/Claro/Sistema, controles de rendimiento de vistas previas, sincronización de precios cada 24h, gestión de disco **SQLite** (cambiar carpeta, respaldo `.db`/`.zip`, restauración e importación heredada) y **actualizaciones automáticas** con bloqueo durante benchmarks activos.

</td>
<td width="50%">
  <img src="../media/feature-desktop-settings.gif" alt="Configuración de Crucible Desktop mostrando temas, rendimiento de vistas previas, almacenamiento SQLite, actualizaciones automáticas y banner lateral" width="100%" />
</td>
</tr>
<tr>
<td width="50%" valign="middle">

### Compartir por enlace o ZIP

Publica un paquete ciego o identificado en tu propia cuenta de Cloudflare Pages (token cifrado con DPAPI en Windows) con vencimiento, revocación inmediata y votación — o exporta un ZIP para abrir sin conexión.

</td>
<td width="50%">
  <img src="../media/feature-share.png" alt="Diálogo para compartir con paquete ciego, enlace de Cloudflare, vencimiento, votación y paquetes generados" width="100%" />
</td>
</tr>
</table>

**También incluido:**

- **Estimación antes de ejecutar**: calcula el costo estimado y el porcentaje de la ventana de 5 horas de Claude antes de iniciar.
- **Limpieza de disco sin perder historial**: elimina workspaces y logs pesados desde el dock conservando el 100% de las métricas, costos, notas y datos de Pareto.
- **Repeticiones y reanudación**: "Ejecutar de nuevo" crea una nueva repetición conservando las anteriores; las instancias interrumpidas se reanudan en un clic.
- **Neutralidad verificable**: mismas reglas (`CLAUDE.md`, `AGENTS.md`, `GEMINI.md`), permisos, tiempo límite, origen aislado de vistas previas (**CR-01**) y verificación de fugas de contexto en Claude.

---

## Agentes soportados

Funciona con **cualquier CLI de agente** configurado en [`providers.json`](../../providers.json).

<p>
  <a href="#modos"><kbd><img src="../media/icons/claude.svg" alt="Claude Code" width="16" valign="middle" /> Claude Code</kbd></a> &nbsp;
  <a href="#modos"><kbd><img src="../media/icons/antigravity.svg" alt="Antigravity (agy)" width="16" valign="middle" /> Antigravity (agy)</kbd></a> &nbsp;
  <a href="#modos"><kbd><img src="../media/icons/codex.svg" alt="Codex CLI" width="16" valign="middle" /> Codex CLI</kbd></a> &nbsp;
  <a href="../providers.md"><kbd><img src="../media/icons/opencode.svg" alt="OpenCode" width="16" valign="middle" /> OpenCode</kbd></a> &nbsp;
  <a href="../providers.md"><kbd>+ cualquier CLI vía providers.json</kbd></a>
</p>

> <sub>Consulta [docs/providers.md](../providers.md) (en portugués) para agregar herramientas.</sub>

---

## Empezar

Requisito previo: tener instalados y con sesión iniciada los CLIs de agente que quieras comparar (`claude`, `agy`, `codex`, `opencode`). No necesitas pegar ninguna API key en Crucible.

### Opción 1 · App de escritorio para Windows (recomendada)

Descarga el instalador NSIS más reciente (`Crucible-Setup-*.exe`) desde **[GitHub Releases](https://github.com/KillanovX/crucible/releases/latest)**.

- Actualizaciones automáticas continuas desde `main`, con protección contra reinicio durante benchmarks activos.
- Resolución automática del `PATH` de Windows incluso al abrir desde el Menú Inicio.
- Base de datos **SQLite** persistente en `%LOCALAPPDATA%\Crucible` que sobrevive a las actualizaciones.
- Se minimiza a la bandeja del sistema (System Tray) cuando hay ejecuciones activas y envía notificaciones nativas al finalizar.

### Opción 2 · Ejecutar desde el código fuente (Desktop dev o Web/CLI)

Requiere **[Node 22+](https://nodejs.org)** (usa `node:sqlite` nativo).

```sh
git clone https://github.com/KillanovX/crucible.git
cd crucible
```

- **Modo Desktop (Electron en desarrollo):**
  ```sh
  npm install
  npm run dev
  ```
- **Modo Web / CLI (sin dependencias externas de runtime):**
  ```sh
  node server.js
  ```
  En Windows también puedes hacer doble clic en `start.cmd` (o ejecutar `npm run web`). Abre `http://localhost:4317`, completa el onboarding o ve directo a **Nuevo benchmark**.

> [!WARNING]
> Los benchmarks de Claude Code gastan la misma cuota de 5 horas de tu suscripción. No cierres el servidor con un benchmark en curso: las instancias activas se interrumpen y quedan marcadas para reanudación en SQLite.

---

## App de escritorio y persistencia

- **SQLite local (`crucible.db`, WAL mode)**: guarda benchmarks, instancias, métricas, costos, notas, suites, carpetas, enlaces compartidos, historial de cuotas, caché de precios y preferencias de interfaz en `%LOCALAPPDATA%\Crucible` (configurable en **Configuración → Almacenamiento y datos**).
- **Limpieza de workspaces**: libera espacio eliminando archivos y logs generados sin perder métricas, costos, notas ni el gráfico Pareto.
- **Respaldo, restauración e importación heredada**: exporta respaldos consistentes `.db` (`VACUUM INTO`) o `.zip` completos, restaura con snapshot previo automático o importa carpetas heredadas (`runs/`, `suites/`, `data/`) en modo solo lectura e idempotente.
- **System Tray, notificaciones y DPAPI**: las ejecuciones continúan en segundo plano al cerrar la ventana; el token de Cloudflare se cifra en reposo con DPAPI de Windows (`safeStorage`).
- **Auto-update**: busca nuevas versiones en GitHub Releases, muestra un banner discreto en la barra lateral y permite "Instalar al finalizar" si hay un benchmark en marcha.

---

## Modos

| Modo | Claude Code | agy / Codex |
|---|---|---|
| Solo el modelo | `--setting-sources project --strict-mcp-config --disable-slash-commands` | parcial (no hay flags para desactivar el contexto global) |
| Con skills | igual, más las skills elegidas copiadas a `.claude/skills` | copiadas a `.agents/skills` |
| Libre | tu entorno normal | tu entorno normal |

Solo en Claude la app puede **verificar** qué se cargó (plugins, skills, MCP).

---

## Compartir resultados

- **Enlace** (Cloudflare Pages): página de solo lectura, de 1 a 90 días o sin vencimiento, revocación inmediata y votación opcional en Cloudflare KV.
- **Zip**: se abre sin conexión, sin vencimiento ni revocación.

Configuración del enlace (una vez): crea un token de API con **Account → Cloudflare Pages: Edit** y **Workers KV Storage: Edit**, y conéctalo en **Configuración → Enlaces públicos en Cloudflare** (o ejecuta `node cloudflare-publish.js token <token>`, `account <id>` y `setup`).

---

## Más

Los detalles completos (estructura de datos, formato de prompts, `providers.json`, sincronización de precios, pruebas y problemas comunes) están en el [README en portugués](../../README.md). Las contribuciones son bienvenidas: consulta [CLAUDE.md](../../CLAUDE.md) y [design/DNA.md](../../design/DNA.md).
