<div align="center">
  <img src="../media/logo-white.svg" alt="Crucible" width="371" />
  <p>
    <img src="https://img.shields.io/badge/node-18%2B-52525b?style=flat-square&labelColor=27272a" alt="Node 18+" />
    <img src="https://img.shields.io/badge/dependencias-0-52525b?style=flat-square&labelColor=27272a" alt="Sin dependencias" />
    <img src="https://img.shields.io/badge/ejecuci%C3%B3n-local-52525b?style=flat-square&labelColor=27272a" alt="Ejecución local" />
    <img src="https://img.shields.io/badge/prompts-15-52525b?style=flat-square&labelColor=27272a" alt="15 prompts" />
  </p>
  <p><sub>
    <a href="../../README.md" lang="pt-BR">Português</a> · <a href="README.en.md" lang="en">English</a> · <strong lang="es">Español</strong>
  </sub></p>
  <h2>El mismo prompt, varios modelos, lado a lado.</h2>
  <p>Benchmark local y sin dependencias para Claude Code, Antigravity (<code>agy</code>), Codex CLI, OpenCode y cualquier CLI de agente — con vista previa en vivo, línea de tiempo, tokens, costo y cuota.</p>
  <h3><a href="#empezar"><ins>Empezar</ins></a> &nbsp;·&nbsp; <a href="#recursos"><ins>Recursos</ins></a> &nbsp;·&nbsp; <a href="#agentes-soportados"><ins>Agentes soportados</ins></a> &nbsp;·&nbsp; <a href="#compartir-resultados"><ins>Compartir →</ins></a></h3>
</div>

<p align="center">
  <img src="../media/overview.png" alt="Comparación lado a lado de tres instancias en Crucible con vista previa en vivo, métricas, nota y cuota" width="960" /><br />
  <sub>Tres instancias, el mismo prompt · tema oscuro</sub>
</p>

## Recursos

<table>
<tr>
<td width="50%" valign="middle">

### Comparar lado a lado

Escribe el prompt una vez, elige herramienta, modelo, esfuerzo y modo, y alterna entre tarjetas con vista previa en vivo, tabla ordenable y comparación lado a lado.

</td>
<td width="50%">
  <img src="../media/feature-compare.gif" alt="Alternando entre tarjetas, tabla ordenable por costo y comparación lado a lado" width="100%" />
</td>
</tr>
<tr>
<td width="50%" valign="middle">

### Evaluar a ciegas

Las tarjetas pasan a mostrarse como "Modelo A / B / C" en orden aleatorio y ocultan nombres y métricas hasta que desactives el modo ciego.

</td>
<td width="50%">
  <img src="../media/feature-blind.gif" alt="Activando evaluación a ciegas para mezclar las tarjetas como Modelo A, B y C" width="100%" />
</td>
</tr>
<tr>
<td width="50%" valign="middle">

### Vista previa responsiva y checklist

Inspecciona el resultado en Desktop, Tablet y Mobile, alterna entre salidas (página, reporte de pruebas, tabla, imagen, video) y evalúa con la lista de verificación oculta.

</td>
<td width="50%">
  <img src="../media/feature-preview.gif" alt="Vista previa responsiva Desktop, Tablet y Mobile y modal de checklist" width="100%" />
</td>
</tr>
<tr>
<td width="50%" valign="middle">

### Línea de tiempo y diff de código

Revisa cada llamada de herramienta por categoría y duración, tiempo pensando vs. ejecutando, primer archivo escrito y diff archivo por archivo entre dos instancias.

</td>
<td width="50%">
  <img src="../media/feature-timeline-diff.gif" alt="Modal de línea de tiempo de herramientas y diff archivo por archivo entre instancias" width="100%" />
</td>
</tr>
<tr>
<td width="50%" valign="middle">

### Biblioteca de prompts, turnos y suites

Elige entre 15 prompts con verificación automática, envía hasta 5 turnos adicionales en la misma sesión o arma una suite completa secuencial.

</td>
<td width="50%">
  <img src="../media/feature-builder.gif" alt="Selector de biblioteca de prompts, turnos adicionales y constructor de suites" width="100%" />
</td>
</tr>
<tr>
<td width="50%" valign="middle">

### Marcador consolidado de suites

Ejecuta varios prompts con las mismas configuraciones y revisa el ranking unificado por pruebas aprobadas, checklist, nota, costo y tiempo total.

</td>
<td width="50%">
  <img src="../media/feature-suite.png" alt="Vista de suite con marcador consolidado por configuración y matriz por prompt" width="100%" />
</td>
</tr>
<tr>
<td width="50%" valign="middle">

### Historial, ranking y frontera de Pareto

Analiza ejecuciones por herramienta, prompt y período con ranking agregado y gráfico costo × calidad destacando la frontera de Pareto.

</td>
<td width="50%">
  <img src="../media/feature-history.png" alt="Historial con gráfico costo por calidad destacando la frontera de Pareto" width="100%" />
</td>
</tr>
<tr>
<td width="50%" valign="middle">

### Compartir por enlace o ZIP

Publica un paquete ciego o identificado en tu propia cuenta de Cloudflare Pages con vencimiento, revocación inmediata y votación — o exporta un ZIP para abrir sin conexión.

</td>
<td width="50%">
  <img src="../media/feature-share.png" alt="Diálogo para compartir con paquete ciego, enlace de Cloudflare y votación" width="100%" />
</td>
</tr>
</table>

**También incluido:**

- **Estimación antes de ejecutar**: calcula el costo estimado y el porcentaje de la ventana de 5 horas de Claude antes de iniciar.
- **Repeticiones y reanudación**: "Ejecutar de nuevo" crea una nueva repetición conservando las anteriores; las instancias interrumpidas se reanudan en un clic.
- **Neutralidad verificable**: mismas reglas (`CLAUDE.md`, `AGENTS.md`, `GEMINI.md`), permisos, tiempo límite y verificación de fugas de contexto en Claude.
- **Local y sin dependencias**: solo Node.js 18+ — sin `npm install`, sin base externa y sin cuenta obligatoria.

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

Requiere [Node 18+](https://nodejs.org) y los CLIs que quieras comparar, ya instalados y con sesión iniciada (`claude`, `agy`, `codex`, `opencode`).

```sh
git clone https://github.com/KillanovX/crucible.git
cd crucible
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
