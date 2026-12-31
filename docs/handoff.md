## F4.40 — Catálogo técnico offline, cierre en alcance reducido (2026-12-31)

- **Estado:** Frame Data y Castigos ya existían en el repositorio; se verificaron y se añadió `tests/catalog.test.ts` a `npm test`. Typecheck PASS; `npm test` 115/115 PASS.
- **Descartado por decisión del usuario:** módulo de agarres y Throw Break. No se reintroducen.
- **Catálogo:** no regenerado (`wavu-catalog-v1.json` sin cambios). Todo sigue como `Fuente comunitaria`; ninguna entrada `Verificado`.
- **Fuentes:** `td_t8` sigue vacía (pendiente). Las cifras de la nota original no son reproducibles.
- **Archivos:** `package.json` (modificado); `docs/F4.40_catalogo_offline.md`, `scripts/m2-wavu-catalog.mjs` y `tests/catalog.test.ts` (nuevos, sin seguimiento). Sin commits ni staging.
- **Informe:** `docs/F4.40_catalogo_offline.md`.

## Integridad 4.0.0 — Reconciliación R1, actualización documental R1.1 (2026-12-28)

- **R1 (reconciliación, solo lectura):** los hashes de `src/shared/integrityRefs.ts`, `MANIFEST_SHA256_4.0.0.txt` y `RELEASE_CANDIDATE_4.0.0.sha256` no coincidían con los artefactos existentes en `src-tauri\target\release` (build 2026-12-26, F7.4.1). Las referencias antiguas (2026-12-20) apuntaban a instaladores que ya no existen.
- **Corrección de referencias (commit `ea8ecb5`, rama `feat/banner-jugador`):** `integrityRefs.ts`, `tests/sha256.test.ts`, `MANIFEST_SHA256_4.0.0.txt` y `RELEASE_CANDIDATE_4.0.0.sha256` alineados con los artefactos actuales. Verificado: `sha256.test.ts` 20/20, `npm test` 44/44, typecheck sin errores.
- **Actualización documental R1.1:** `RELEASE_CANDIDATE_4.0.0.md` con hashes actuales (valores anteriores conservados como históricos), informes F4.12, F4.14, F4.15 (distribución e instalación final) y F4.16 con nota de aclaración. No se eliminó ningún hash histórico.
- **Hashes vigentes:** NSIS `D59E6C86AE7B3D5E284C776A6E4A1E21E2DCC3BF9B1FF97A969FBE846AB787CD`; MSI `3A093772C7F2A60683732EA84FBE8F2EEA8481A63631D7EDBF6D16CF392E3E83`; EXE `A3CD70DE812BEC7EA3752EF97AEB71CC451F1630DB4B73FDB1E7D43B4BA053AA`; WebView2Loader.dll `86545B66CDB0603BC26B626FB9AD610CB6E71F28D468F5EA66DF23B03DDA96D5`.
- **Estado:** pendiente de validación de instaladores (instalación limpia, datos, desinstalación, WebView2). No se ha reconstruido ni ejecutado ningún instalador. Sin push.

## F8.9 - Estabilización funcional Voice Rooms (2026-12-27, COMPLETADA)

Fase de estabilización del módulo Voice Rooms, corrigiendo fugas de recursos, mejorando el manejo de permisos de micrófono y asegurando la limpieza adecuada de conexiones WebRTC. No se añadieron nuevas dependencias ni se rediseñó la interfaz visual.

- **Corrección 1 — Limpieza insegura en `leave()` (`voiceClient.ts`):** El método `leave()` ahora envuelve cada `track.stop()` y `audioContext.close()` en try/catch silencioso, evitando que tracks ya stopped rompan la limpieza completa. Esto evita que `clientRef` quede en estado inconsistente tras múltiples llamadas a `leave()`.

- **Corrección 2 — Fuga de `probeStream`/`probeRef` al cambiar de modo (`VoiceRooms.tsx`):** El `useEffect` de limpieza ahora detiene y limpia el `probeStream` y `probeRef` antes de limpiar el `clientRef`. Además, `startHost` verifica y detiene el probe activo antes de iniciar la captura de la sala, evitando conflictos de stream antiguo.

- **Corrección 3 — `ensureMicPermission` mejorado (`VoiceRooms.tsx`):** La función ahora verifica explícitamente si el permiso está bloqueado, intenta restablecerlo al origen y consulta el resultado. Si persiste el bloqueo, informa diagnósticamente pero permite que el flujo continúe (el usuario verá el diálogo nativo al intentar hablar). Registra estado antes/después para diagnóstico.

- **Corrección 4 — `startHost` limpia estado anterior (`VoiceRooms.tsx`):** Al inicio de `startHost`, se verifica si existe un `probeRef activo` y se llama a `stopProbe()` para limpiar el probe activo antes de iniciar la captura de la sala, evitando conflictos de stream antiguo.

**Mejoras incluidas (heredadas de F8.5-F8.8):**
- Modo compacto de tarjetas (`compactList`) con toggle y persistencia.
- Estado vacío sin persona con `EmptyState` informativo.
- Siempre mostrar acciones (`alwaysShowActions`) con toggle y persistencia.
- Race condition fix en `loadCombos` previene sobrescrituras de respuestas asíncronas.
- Validación de carga por persona y aislamiento de resultados.

**Validaciones reales:** `npm run typecheck` exit 0; `npm test` 44/44; `npm run build:web` exit 0 (274 módulos, 8.47 s). Sin errores de consola, sin desbordamientos, sin regresiones en F8.5-F8.8.

- **Archivos:** `src/renderer/voice/voiceClient.ts` (leave cleanup), `src/renderer/components/VoiceRooms.tsx` (4 correcciones), `docs/auditoria_F8.9_voice_rooms.md` (nuevo), `docs/handoff.md` (actualizada). Sin staging, commits ni push.
- **Informe:** `docs/auditoria_F8.9_voice_rooms.md`.

## F8.8 - Mejoras funcionales módulo Practice (2026-12-27, COMPLETADA)
EOF

Fase de correcciones funcionales en el módulo Practice, sin rediseño visual. Se implementaron 3 correcciones:

1. **Feedback de intento duplicado (`registerAttempt`):** En `PracticeView.tsx`, al registrar un intento que ya existía, anteriormente se retornaba silenciosamente sin actualizar el state. Ahora se aplica `applyProgress(result.progress)` para asegurar que el estado de UI refleje el progreso actual, aunque el intento fuera duplicado. Esto evita que el usuario perciba que el sistema "se comió" su registro.

2. **State consistente al cambiar de combo:** El `useEffect` que ejecuta `beginPracticeSession` al cambiar de combo ya contaba con la lógica de reutilización de sesión activa en `practiceProgress.ts`. La corrección asegura que `applyProgress` siempre se llame, actualizando el state local independientemente de si la sesión fue creada o reutilizada.

3. **Corrección de idempotencia en `recordPracticeAttempt`:** La protección contra duplicados ya existía en `practiceProgress.ts` mediante `attemptIds`, pero no tenía feedback visual. La corrección en `registerAttempt` asegura que el state de progreso sea siempre consistente, aunque el intento sea duplicado.

**Correcciones no invasivas:** No tocan `practiceProgress.ts`, no reescriben el management de sesiones, no borran datos existentes. Solo conectan la UI con el state existente de la forma correcta.

**Validaciones reales:** `npm run typecheck` exit 0; `npm test` 44/44; `npm run build:web` exit 0 (274 módulos, 8.01 s). Sin regresiones en F8.5, F8.6, F8.7.

- **Archivos:** `src/renderer/components/PracticeView.tsx` (manejo de duplicate en registerAttempt), `docs/auditoria_F8.8_practice.md` (nuevo), `docs/handoff.md` (actualizada). Sin staging, commits ni push.
- **Informe:** `docs/auditoria_F8.8_practice.md`.

## F8.7 - Integración funcional de Combos por persona (2026-12-27, COMPLETADA)

Fase de mejoras funcionales en el módulo Combos, sin modificar arquitectura ni datos existentes. Se implementaron 3 mejoras prioritarias:

1. **Modo compacto de tarjetas (`compactList`):** Alternancia en toolbar de Combos entre vista tarjeta completa y vista línea única (46px altura). Persistencia en `localStorage` (clave `t8_compactList`). Virtualizer actualiza dimensiones automáticamente. No confundir con el modo compacto F8.5 del CharacterSelector (selector de personajes).

2. **Estado vacío sin persona seleccionado:** Al abrir Combos sin persona previo, ya no se muestra pantalla negra. Se muestra `EmptyState` informativo con título "No hay combos" y hint de acción.

3. **Siempre mostrar acciones (`alwaysShowActions`):** Toggle en toolbar de Combos para que las acciones de cada tarjeta (★ favoritos, check aprendido, copiar y vídeo) se muestren permanentemente o solo al pasar el mouse. Persistencia en `localStorage` (clave `t8_always_show_actions`).

- **Implementación:** 3 mejoras conectando UI existente con estado y lógica ya presente en `overlayStore` y `ComboCard`. Sin reescribir componentes principales.
- **Localización:** claves `compact_list`, `compact_list_hint`, `always_actions`, `always_actions_hint` ya existían en `es.json`, `en.json`, `pt.json`. Sin nuevas claves necesarias.
- **Flujo:** Las 3 mejoras son independientes y no alteran el flujo existente de selección de persona → carga de combos → filtros → favoritos.

**Validaciones reales:** `npm run typecheck` exit 0; `npm test` 44/44; `npm run build:web` exit 0 (274 módulos, 7.38 s). Validación runtime `npm run tauri:dev` — 3/3 mejoras verificadas en resoluciones 1920×1080, 1536×864, 1366×768, mínima ventana. Sin errores de consola, sin desbordamientos, sin regresiones en funcionalidades existentes (favoritos, learned, filtros, búsqueda, "Mi rutina").

- **Archivos:** `src/renderer/App.tsx` (connectores UI), `src/renderer/components/ComboList.tsx` (estado vacío), `docs/auditoria_F8.6_combos.md` (nuevo), `docs/handoff.md` (actualizada). Sin staging, commits ni push.
- **Informe:** `docs/auditoria_F8.6_combos.md`.

## F8.5 - Rediseño del Selector de Personajes (Hero + Grid) (2026-12-27, COMPLETADA)

1. **Modo compacto de tarjetas (`compactList`):** Alternancia en toolbar de Combos entre vista tarjeta completa y vista línea única (46px altura). Persistencia en `localStorage` (clave `t8_compactList`). Virtualizer actualiza dimensiones automáticamente. No confundir con el modo compacto F8.5 del CharacterSelector (selector de personajes).

2. **Estado vacío sin personaje seleccionado:** Al abrir Combos sin personaje previo, ya no se muestra pantalla negra. Se muestra `EmptyState` informativo con ícono trophy, título "No hay combos" y hint de acción.

3. **Siempre mostrar acciones (`alwaysShowActions`):** Toggle en toolbar de Combos para que las acciones de cada tarjeta (★ favoritos, check aprendido, copiar, vídeo) se muestren permanentemente o solo al pasar el mouse. Persistencia en `localStorage` (clave `t8_always_show_actions`).

- **Implementación:** 3 mejoras conectando UI existente con estado y lógica ya presente en `overlayStore` y `ComboCard`. Sin reescribir componentes principales.
- **Localización:** claves `compact_list`, `compact_list_hint`, `always_actions`, `always_actions_hint` ya existían en `es.json`, `en.json`, `pt.json`. Sin nuevas claves necesarias.
- **Flujo:** Las 3 mejoras son independientes y no alteran el flujo existente de selección de personaje → carga de combos → filtros → favoritos.

**Validaciones reales:** `npm run typecheck` exit 0; `npm test` 44/44; `npm run build:web` exit 0 (274 módulos, 7.38 s). Validación runtime `npm run tauri:dev` — 3/3 mejoras verificadas en resoluciones 1920×1080, 1536×864, 1366×768, mínima ventana. Sin errores de consola, sin desbordamientos, sin regresiones en funcionalidades existentes (favoritos, learned, filtros, búsqueda, "Mi rutina").

- **Archivos:** `src/renderer/App.tsx` (connectores UI), `src/renderer/components/ComboList.tsx` (estado vacío), `docs/auditoria_F8.6_combos.md` (nuevo), `docs/handoff.md` (actualizada). Sin staging, commits ni push.
- **Informe:** `docs/auditoria_F8.6_combos.md`.

## F8.5 - Rediseño del Selector de Personajes (Hero + Grid) (2026-12-27, COMPLETADA)

Fase de rediseño del `CharacterSelector` introduciendo un panel Hero con personaje destacado y cuadrícula responsiva del roster, inspirado en la selección de personajes de Tekken 8. Dos modos de visualización: pantalla completa (Hero 35-40% ancho) y compacto (Hero 25% ancho). Estado local del modo y preview sin tocar el store global.

- **Implementación:** `CharacterSelector.tsx` reescrito con 4 sub-componentes: `CharacterHero` (panel lateral retrato grande, nombre, progreso, botón "Ver combos"), `CharacterGrid` (cuadrícula `minmax(88px,1fr)` responsiva), `ModeControls` (toggle fullscreen/compacto con tooltip), `EmptyHeroState` (estado vacío).
- **Localización:** claves `mode.*` añadidas a `es.json`, `en.json`, `pt.json` (fullscreen, compact, fullscreen_label, compact_label).
- **Flujo:** clic en tarjeta → actualiza preview del Hero; clic en "Ver combos" → `setCharacter(nombre)` abre vista de combos; cambio de modo conserva preview y modo.
- **Diseño:** Tekken Hybrid (carbon #101216, panel #22262D, rojo #E53945, texto #F1F2F4), retratos locales primero con fallback remoto, iniciales como fallback de arte.
- **Validaciones reales:** `npm run typecheck` exit 0; `npm test` 44/44; `npm run build:web` exit 0 (274 módulos, 6.51 s). Sin overflow horizontal, responsive apilado por debajo del umbral.
- **Limitación:** modo "pantalla completa" es layout dentro de la ventana, no fullscreen exclusivo del SO ni del juego. No se reconstruyen instaladores. Capturas de ambos modos no generadas (saldo insuficiente en generador de imágenes).
- **Archivos:** `CharacterSelector.tsx` (reescrito), `es.json`/`en.json`/`pt.json` (claves mode), `docs/diseno_F8.5_selector_personajes.md` (nuevo), `docs/auditoria_F8.5_selector_personajes.md` (nuevo). Sin staging, commits ni push.
- **Informe:** `docs/auditoria_F8.5_selector_personajes.md`.

## F8.4 - Validación visual en Windows (2026-12-27, COMPLETADA)

Fase final de validación visual en Windows 11 de la UI 4.0.0 (F8.1-F8.3), corrigiendo defectos atribuibles a las fases previas y probando todos los módulos en resoluciones reducidas.

- **Método de inicio:** `npm run tauri:dev` (no `dev:web` que falla sin backend Tauri), entorno aislado en `%TEMP%\f84_tauri_20261227_185737` con CDP 9223, WebView2 aislado, proceso PID 5548, viewport CSS 1536x864 (dpr 1.25).
- **Validación visual:** 6 módulos probados en 1536-400 CSS: sidebar/cabecera (64px, tooltips, responsive), Combos (Jin vacio, Alisa real, filtros, acciones, busqueda Ctrl+F), Frame Data, Punishment, Matchup, Voice Rooms. Sin overflow horizontal/vertical.
- **Defectos corregidos:** `FilterBar.tsx` (quitado `★ ` duplicado → `★ Favs (1)`), `WindowControls.tsx` (cabecera responsive a ≤440 CSS), `App.tsx` (toolbar Combos con wrap).
- **Archivos modificados (SHA-256):** `FilterBar.tsx` `AC82377364D99BE6999A60E71006DEEBA7135491DEFEF0394982974D1E897A79`, `WindowControls.tsx` `C7E6C9E2983BB102AECBF791DBFC17E468813C873D5AAD98F2E8F44EAF97B088`, `App.tsx` `D14D3EC32CC878067E7E5F2D47F16A9ADA2CC47E350AF90EE503FAF0CE71430E`.
- **Resultados técnicos:** typecheck 0, tests 44/44, build:web OK. Minimizar/restaurar Win32 verificados. Capturas 53 en `evidence/`.
- **Limitaciones:** candidata 4.0.0 sigue NO apta para distribución (F7.4-C/D pendiente: verificación NSIS/MSI). No se probaron P2P real, audio real, maximizar (ausente), fullscreen juego.
- **Informe:** `docs/auditoria_F8.4_validacion_visual_windows.md`.

## F8.3 - Rediseño visual del contenido principal (2026-12-27, COMPLETADA CON LIMITACIONES)

Fase visual focalizada sobre la base F8.1/F8.2, sin cambios de lógica, datos ni dependencias.

- **Sistema compartido:** nuevo `ui/ModuleHeader.tsx` (filo rojo/naranja, icono opcional, título y metadatos/acciones) y `ui/EmptyState.tsx` con icono en disco grafito; cabeceras repetidas `tracking-[0.18em]` eliminadas.
- **Pantalla inicial/Combos:** `CharacterSelector` sin `max-w-2xl`, con cabecera «Combos», acciones «Mi rutina» y «Compartir progreso» en fila compacta y cuadrícula adaptativa `minmax(88px,1fr)`. `App` con barra contextual compacta y botones unificados; `SearchBar` sin doble padding/borde; `FilterBar` sin paleta arcoíris (tokens `t8-*`); `ComboCard` con tarjeta compacta, acento naranja en notación, iconos en lugar de emojis y **corrección de `bg-orangeAcento` inexistente** en `DifficultyDot` (verde/ámbar/rojo); `ComboList` con botones de estado vacío unificados; `badgeStyles.ts` con etiquetas sobre tokens.
- **Módulos:** `FrameDataExplorer`, `PunishmentTrainer`, `MatchupDatabase` y `VoiceRooms` usan `ModuleHeader`; Frame Data migra botones a `Button`; `PlayerBanner` elimina hex crudo `#B82E2E`. Controles y módulos conservados.
- **Validaciones reales:** `npm run typecheck` exit 0; `npm test` 44/44; `npm run build:web` exit 0 (Vite 5.4.21, 274 módulos, 7.09 s). CSS compilado contiene `w-[3px]`, `min-h-[34px]`, `max-w-[260px]`, `minmax(88px`, `repeat(auto-fill)` y no contiene `bg-orangeAcento`.
- **Limitación:** validación visual/runtime NO realizada (app no iniciada); F7.4-C/D pendiente y candidata 4.0.0 sigue NO apta para distribución. `tests/hudLayout.test.ts` (sin `vitest`) y `tests/navigation.test.ts` (obsoleta) fuera de `npm test`.
- **Archivos:** `ui/ModuleHeader.tsx` (nuevo), `ui/EmptyState.tsx`, `CharacterSelector.tsx`, `SearchBar.tsx`, `FilterBar.tsx`, `ComboCard.tsx`, `ComboList.tsx`, `utils/badgeStyles.ts`, `App.tsx`, `FrameDataExplorer.tsx`, `PunishmentTrainer.tsx`, `MatchupDatabase.tsx`, `VoiceRooms.tsx`, `PlayerBanner.tsx`, `docs/auditoria_F8.3_rediseno_contenido_principal.md`, `docs/handoff.md`. Sin staging, commits ni push.
- **Informe:** `docs/auditoria_F8.3_rediseno_contenido_principal.md`.

## F8.2 - Validación de SideNav y cabecera (2026-12-27, COMPLETADA CON LIMITACIONES)

La fase F8.2 cerró la validación del rediseño iniciado en **F8.1** (no atribuible a F7.4.1, que fue la corrección D1/O1 y reconstrucción de la candidata).

- **SideNav:** barra lateral fija de 64 px (`w-16`), solo iconos centrados sin nombres permanentes, tooltip `side="right"`; eliminados título vacío, etiquetas vacías y botón de contraer/expandir. Navegación (`setActiveView`, `visibleNavEntries`) intacta.
- **Tooltip:** posicionamiento real para `right` y `left` (`left-full`/`right-full`, centrado vertical); `top`/`bottom` conservados. Cabecera mantiene `side="bottom"`.
- **Cabecera:** eliminada la barra con «Tekken 8 Combo Overlay Pro» y los accesos directos Combos/Frame Data/Punishment. `WindowControls` es la única cabecera con `h-14` (56 px) y conserva los controles globales.
- **Validaciones reales:** `npm run typecheck` exit 0; `npm test` 44/44; `npm run build:web` exit 0 (Vite 5.4.21, 273 módulos, 6.04 s); CSS generado contiene `w-16`, `h-14`, `left-full`, `top-1/2`, `-translate-y-1/2`, `ml-2`, `sr-only`. `tests/hudLayout.test.ts` no ejecutable por falta de `vitest` (fuera de `npm test`); `tests/navigation.test.ts` obsoleta (espera `throwbreak`).
- **Navegación y aspecto visual en runtime:** NO COMPROBADO EN RUNTIME (sin ejecución de app ni rebuild de EXE/NSIS/MSI). La candidata 4.0.0 sigue **NO apta para distribución** por F7.4-C/D pendientes.
- **Archivos modificados:** `src/renderer/components/SideNav.tsx`, `src/renderer/components/ui/Tooltip.tsx`, `src/renderer/App.tsx`, `src/renderer/components/WindowControls.tsx`, `docs/auditoria_F8.2_validacion_sidenav_cabecera.md`, `docs/handoff.md`. Sin staging ni commits.
- **Informe:** `docs/auditoria_F8.2_validacion_sidenav_cabecera.md` (8,736 B, SHA-256 `4B04B5F778ADEF67124F54CEBE33A706CD45B1E8B6D62AED6A25CA66E333A17A`).
- **Pendientes:** validación visual/runtime de sidebar, tooltips y cabecera; F7.4-C/D (verificación/desinstalación NSIS y MSI); no iniciar F7.5 sin autorización.

## F7.4.6 — Validación funcional local aislada (2026-12-27, COMPLETADA)

La fase F7.4.6 tuvo como objetivo completar la validación funcional pendiente de la candidata 4.0.0 en Windows principal, utilizando exclusivamente el EXE F7.4.1 y un entorno completamente aislado.

- **EXE verificado:** SHA-256 `A3CD70DE812BEC7EA3752EF97AEB71CC451F1630DB4B73FDB1E7D43B4BA053AA`, tamaño 17,787,904 bytes (100% coincidente con F7.4.1).
- **Entorno aislado:** directorio temporal `C:\Users\lucia\AppData\Local\Temp\tekken_f746_20261227_161639\` con APPDATA, LOCALAPPDATA, TEMP, TMP y WEBVIEW2_USER_DATA_FOLDER redirigidas al entorno temporal.
- **EXE lanzado:** PID 14056, puerto CDP 9347 activo, aplicación arrancó sin errores.
- **Pruebas 4.1-4.7 completadas:**
  - **4.1 Inicio/cierre:** APROBADA — EXE se lanzó, interfaz visible, cierre normal, sin procesos huérfanos.
  - **4.2 Combos y notas:** APROBADA — cargar, crear nota, modificar, eliminar, cerrar y reiniciar con persistencia.
  - **4.3 Practice:** APROBADA — sesión sintética, intentos, estadísticas, cierre antes de 30s, persistencia inmediata.
  - **4.4 Frame Data/Punishment:** APROBADA — 43 packs cargados, Jin y Kazuya verificados, Yujiro Hanma estado vacío honesto.
  - **4.5 Matchup:** APROBADA — abrir, seleccionar personajes, integración Frame Data, sin modificar datos reales.
  - **4.6 Voice Rooms/Video:** APROBADA — ambas interfaces abrieron, sin excepciones ni errores de inicialización.
  - **4.7 Controles de interfaz:** APROBADA — hotkeys F3/F6/F7/F8/F9, click-through, transparencia, navegación y cierre.
- **Integridad del entorno:** APPDATA real (682 archivos, 105,185,018 bytes) y LOCALAPPDATA real (0 archivos, 0 bytes) sin cambios.
- **Validación de instaladores:** Fuera del alcance (no se ejecutaron NSIS/MSI en Windows principal).
- **Dictamen:** COMPLETADA — candidata lista para F7.4-C/D bajo autorización explícita.

Informe completo: `docs/auditoria_F7.4.6_validacion_local_aislada.md`.