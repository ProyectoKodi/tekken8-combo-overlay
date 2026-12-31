# Auditoría F4.12 — Validación con Tekken 8 y cierre del instalador NSIS

> **Nota R1.1 (2026-12-28):** los hashes `3A904EED…` (NSIS) y `758A1B64…` (EXE) citados abajo son históricos, tal como se registraron en esta fase. Los artefactos actuales de la candidata 4.0.0 (build 2026-12-26, F7.4.1) son NSIS `D59E6C86AE7B3D5E284C776A6E4A1E21E2DCC3BF9B1FF97A969FBE846AB787CD` y EXE `A3CD70DE812BEC7EA3752EF97AEB71CC451F1630DB4B73FDB1E7D43B4BA053AA`. Ver `RELEASE_CANDIDATE_4.0.0.md`.

**Proyecto:** Tekken 8 Combo Overlay Pro 4.0.0
**Fecha:** 2026-12-13
**Workspace:** `D:\Tekken8ComboOverlay-4.0.0`
**Rama:** `feat/banner-jugador` (último commit `146c447`, sin commits nuevos)
**Fase anterior:** F4.11.9 — COMPLETADA
**Dictamen:** `COMPLETADA CON LIMITACIONES`

---

## 1. Resumen ejecutivo

- **F4.12-A (Tekken 8):** cerrada. Se ejecutaron 20 comprobaciones en **modo ventana** y las mismas 20 en **pantalla completa sin bordes**: **40 PASS, 0 FAIL**.
- **F4.12-B (NSIS):** instalador reconstruido con el flujo existente del proyecto (`npm run tauri:build`), sin cambiar dependencias ni lockfiles: NSIS 8.286.694 B y MSI 9,57 MiB.
- **Instalación silenciosa:** **NO ejecutada**. El propio script NSIS generado escribe claves de desinstalación en el Registro (`WriteRegStr SHCTX "${UNINSTKEY}"…`, líneas 699-735) y borra el valor de autoarranque (`DeleteRegValue HKCU …\Run`, línea 863). Las restricciones de la fase prohíben modificar el Registro y ordenan detener esa parte y documentarla. En su lugar se validó el **payload en layout instalado** (EXE + `WebView2Loader.dll`), que arrancó, abrió Practice y Video, mantuvo el IPC y cerró limpio.
- No se modificó el proyecto original, ni APPDATA real, ni el Registro, ni la configuración de Tekken 8.

**El único punto no verificado es la ejecución del instalador** (registro de desinstalación), motivo del dictamen con limitaciones.

---

## 2. Estado inicial del workspace

| Elemento | Valor observado |
|---|---|
| Rama | `feat/banner-jugador` |
| Último commit | `146c447 chore: prepare 4.0.0 migration workspace` |
| Entradas en `git status --short` | 55 (modificados/untracked previos de la migración) |
| Instancias del overlay | 0 |
| Tekken 8 | Abierto por el usuario; proceso `Polaris-Win64-Shipping` (pid 16528), ventana `UnrealWindow` «TEKKENT8» (`0x14A0748`) |
| Instalaciones previas detectadas | 3.4.0 Electron en `%LOCALAPPDATA%\Programs\Tekken 8 Combo Overlay`; prueba 4.0.0 de F4.11.8 en `%TEMP%\t8co-nsis-test-F4118R3` |

El juego se ejecuta como `Polaris-Win64-Shipping` (Unreal), no como `TEKKEN 8.exe` (lanzador). La detección del arnés se ajustó a la clase `UnrealWindow`; no se modificó nada del juego.

---

## 3. Ejecutable validado

| Momento | Ruta | Bytes | SHA-256 |
|---|---|---|---|
| F4.12-A (validado en runtime) | `src-tauri\target\release\tekken8-combo-overlay-pro.exe` | 16.521.216 | `DDF9B8309A7A17A0B97358A89381C30D73B28D663621BFC813DBBB72F640BA76` |
| F4.12-B (tras reconstrucción) | mismo archivo | 16.521.216 | `758A1B64A33E7DE9A28E4B67F575810AFB05D05C47BA6A623511A2E448037D7F` |

**Explicación de la diferencia de huella:** no hubo cambios de código entre A y B. Tauri parchea el EXE con información de bundle (`Info Patching … with bundle type information: nsis/msi`). El binario que valida A es el compilado sin parche; el de B es la misma compilación con el parche del instalador. Para no dar por supuesto el comportamiento, se repitió el smoke completo de Practice/Video **sobre el binario definitivo parcheado** en layout instalado (sección 10): todo correcto.

---

## 4. F4.12-A — Modo ventana

Ventana del juego: `-3,-32 1926x1115`, estilo `0x14CB0000` (ventana maximizada con borde). Overlay: `750x750` en `585,165` (600×600 lógicos a escala 1,25).

Primer intento: 2 FAIL del **arnés**, no del producto (Windows no cedió el primer plano a `SetForegroundWindow` y el recorrido Z se cortaba a 40 ventanas). Corregido el arnés (truco de ALT + recorrido 400) y repetido: **20/20 PASS**.

| # | Comprobación | Resultado | Evidencia |
|---|---|---|---|
| 1 | Overlay: ventana principal creada | PASS | `hwnd=0x307C2 rect=585,165 750x750` |
| 2 | Juego en primer plano | PASS | `foreground=0x14A0748` |
| 3 | Overlay visible con el juego abierto | PASS | `ex=0x40118 topmost=True transparent=False` |
| 4 | Overlay por encima del juego (Z-order) | PASS | ventana del overlay precede al juego |
| 5 | Estilo TOPMOST activo | PASS | `WS_EX_TOPMOST` |
| 6 | El juego queda debajo fuera del overlay | PASS | `WindowFromPoint(60,1000)=0x14A0748` |
| 7 | Puntería inicial cae en el overlay | PASS | `WindowFromPoint(960,540)=0x307C2` |
| 8 | **F8** activa click-through | PASS | `WS_EX_TRANSPARENT` + `WS_EX_LAYERED` (`ex=0xC0138`) |
| 9 | **F8** deja pasar el clic al juego | PASS | raíz bajo el cursor `0x14A0748` (juego) |
| 10 | **F8** desactiva click-through | PASS | `ex=0x40118` sin `TRANSPARENT` |
| 11 | **F8** recupera la interacción | PASS | raíz `0x307C2` (overlay) |
| 12 | **F9** oculta el overlay | PASS | `visible=False` |
| 13 | **F9** vuelve a mostrar el overlay | PASS | `visible=True` |
| 14 | Practice: ventana y renderer cargados | PASS | target `index.html?mode=practice` |
| 15 | **F7** avanza el drill | PASS | index `0 → 1` |
| 16 | **F7** repetido avanza | PASS | index `1 → 2` |
| 17 | **F6** retrocede el drill | PASS | index `2 → 1` |
| 18 | IPC responde tras hotkeys y práctica | PASS | `getHotkeys()` devuelve 5 acciones |
| 19 | Cierre limpio del overlay | PASS | `exitCode=0` |
| 20 | Sin procesos huérfanos | PASS | 1 antes → 0 después |

Extra: Tekken 8 siguió en ejecución durante y después de la prueba (pid 16528).

---

## 5. F4.12-A — Pantalla completa sin bordes

Modo cambiado **por el usuario** en los ajustes del juego. Verificación del cambio por Win32: `rect=0,0 1920x1080`, `style=0x94000000` (`WS_POPUP`, sin borde), `ex=0x40000`.

Mismas 20 comprobaciones: **20/20 PASS**, con evidencia equivalente. Diferencias relevantes:

- Overlay `750x750` en `585,165`, `topmost=True`, visible sobre el juego a pantalla completa sin bordes.
- `WindowFromPoint(60,1000)` → juego (`0x14A0748`); `WindowFromPoint(960,540)` → overlay (`0x6F078C`).
- F8: `TRANSPARENT` activado (`ex=0xC0138`) y el clic pasa al juego; al desactivar, vuelve a la ventana.
- F9: oculta y muestra.
- F6/F7: `0 → 1 → 2 → 1`.
- `getHotkeys()` responde; cierre `exitCode=0`; 0 huérfanos; juego vivo.

**Capturas reales** (comprobadas visualmente, no inferidas):

- `evidencias_F4_12/sin-bordes-pantalla-sin-bordes.png` — menú principal de Tekken 8 a pantalla completa con el overlay compuesto encima.
- `evidencias_F4_12/sin-bordes-overlay-sin-bordes.png` — recorte del overlay.
- Resultados en bruto: `evidencias_F4_12/resultados-ventana.txt` y `resultados-sin-bordes.txt`.

**Pantalla completa exclusiva: NO VERIFICADA.** No se cambió el modo ni se afirma compatibilidad; el usuario solo autorizó/realizó el cambio a sin bordes.

---

## 6. Tabla global de pruebas

| Bloque | PASS | FAIL | NO VERIFICADO |
|---|---|---|---|
| A — Modo ventana | 20 | 0 | 0 |
| A — Pantalla completa sin bordes | 20 | 0 | 0 |
| A — Pantalla completa exclusiva | — | — | 1 (no solicitada) |
| B — Reconstrucción NSIS | 4 | 0 | 0 |
| B — Instalación silenciosa | — | — | 1 (prohibida por Registro) |
| B — Payload en layout instalado | 6 | 0 | 0 |
| **Total** | **50** | **0** | **2** |

Los 2 NO VERIFICADO están justificados: uno no fue autorizado y el otro lo prohíben explícitamente las restricciones de la fase.

---

## 7. Incidencias y correcciones

**Producto:** ninguna incidencia nueva. No se modificó código en F4.12.

**Arnés de pruebas (no es producto):**

1. El juego no se detectaba como `TEKKEN 8.exe` sino como `Polaris-Win64-Shipping` con clase `UnrealWindow` → detección corregida.
2. `SetForegroundWindow` era rechazado por Windows (primer plano retenido por la consola) → foco con pulsación ALT previa + verificación de `GetForegroundWindow`.
3. El recorrido Z se limitaba a 40 ventanas → ampliado a 400.

**Hallazgo documental:** las carpetas de instalación de F4.11.8 en `%TEMP%` (`t8co-nsis-test-F4118R3` y `-prev`) **no contienen `WebView2Loader.dll`**. Sus marcas de tiempo (EXE 20:10, desinstalador 20:14) son anteriores al instalador R3 (20:20), por lo que corresponden a intentos previos y no deben usarse como evidencia. En esta fase se verifica el recurso en el instalador recién construido.

---

## 8. Reconstrucción NSIS

Comando: `npm run tauri:build` (wrapper `scripts/tauri-build.mjs`; sin cambios).
Resultado: **2 bundles** generados, sin errores.

| Artefacto | Ruta | Tamaño |
|---|---|---|
| NSIS | `src-tauri\target\release\bundle\nsis\Tekken 8 Combo Overlay_4.0.0_x64-setup.exe` | 8.286.694 B (7,90 MiB) |
| MSI (fuera de alcance) | `...\bundle\msi\Tekken 8 Combo Overlay_4.0.0_x64-en-US.msi` | ~9,57 MiB |

Evidencia de contenido (script NSIS generado por esta reconstrucción, `target\release\nsis\x64\installer.nsi`):

- Línea 48: `!define MAINBINARYSRCPATH "…\target\release\tekken8-combo-overlay-pro.exe"`.
- Línea 683: `File "${MAINBINARYSRCPATH}"` → el ejecutable.
- Línea 687: `File /a "/oname=WebView2Loader.dll" "…\build\webview2-com-sys\b513c4a4d45a6fbc\out\x64\WebView2Loader.dll"` → el DLL se instala en la raíz de `$INSTDIR`.
- `makensis` terminó correctamente (`Running makensis to produce …`, sin advertencias de error).

No fue posible extraer el artefacto para comparar bytes internos: no hay 7-Zip ni otra herramienta de extracción NSIS en el sistema, y no se instalaron herramientas nuevas. La verificación es estructural (script generado + hashes de origen).

---

## 9. Instalador: ruta, tamaño y SHA-256

| Dato | Valor |
|---|---|
| Ruta | `D:\Tekken8ComboOverlay-4.0.0\src-tauri\target\release\bundle\nsis\Tekken 8 Combo Overlay_4.0.0_x64-setup.exe` |
| Tamaño | 8.286.694 B |
| SHA-256 | `3A904EED4921FD78E9B4711902C88D040728919EE230446E8320FBE851220C3B` |
| Fecha | 2026-12-13 09:08:02 |

---

## 10. Instalación aislada

### 10.1 Ejecución del instalador: NO VERIFICADO (por restricción)

`installer.nsi` escribe en el Registro al instalar:

- Línea 61: `UNINSTKEY "Software\Microsoft\Windows\CurrentVersion\Uninstall\${PRODUCTNAME}"`.
- Líneas 699-735: `WriteRegStr SHCTX "${UNINSTKEY}" …` (DisplayName, DisplayVersion, InstallLocation, UninstallString, Publisher, EstimatedSize…).
- Línea 863: `DeleteRegValue HKCU "Software\Microsoft\Windows\CurrentVersion\Run" "${PRODUCTNAME}"` (desinstalación).

Evidencia empírica: la prueba de F4.11.8 dejó `HKCU\…\Uninstall\Tekken 8 Combo Overlay` apuntando a `%TEMP%\t8co-nsis-test-F4118R3`. Por tanto, ejecutar el instalador modificaría el Registro, prohibido por las restricciones 7 y B3. **No se ejecutó** y no se improvisó una instalación alternativa que alterase el sistema.

Comprobación posterior: la clave de desinstalación sigue apuntando a la ruta antigua (sin cambios) y la instalación 3.4.0 Electron permanece intacta.

### 10.2 Payload en layout instalado (simulación honesta)

Se replicó el layout que produce el instalador (EXE + `WebView2Loader.dll` en la misma carpeta) en `%TEMP%\t8-f412-instalacion-simulada-091024`, con datos aislados (`APPDATA` y perfil WebView2 en `%TEMP%`).

| Prueba | Resultado | Evidencia |
|---|---|---|
| La aplicación inicia | PASS | ventana principal + CDP en ~1 s |
| Sin errores de inicialización de WebView2 | PASS | `stderr` solo con los dos logs esperados |
| Practice abre con renderer real | PASS | `index.html?mode=practice`, texto con `df+2`, bridge `object` |
| Video abre con reproductor | PASS | target `mode=video`, iframe `https://example.com/` |
| IPC estable tras ventanas secundarias | PASS | `getAutoLaunch()` responde |
| Cierre limpio | PASS | sin procesos tras cerrar |

Esto valida el **contenido** instalable, no el acto de instalar. Queda declarado como simulación.

---

## 11. Verificación de `WebView2Loader.dll`

| Comprobación | Resultado |
|---|---|
| Presente junto al EXE en build release | PASS — 160.880 B |
| SHA-256 coincide con el esperado | PASS — `86545B66CDB0603BC26B626FB9AD610CB6E71F28D468F5EA66DF23B03DDA96D5` |
| Incluido por el instalador | PASS — `installer.nsi:687`, destino `$INSTDIR\WebView2Loader.dll` |
| Origen del recurso | `target\release\build\webview2-com-sys\b513c4a4d45a6fbc\out\x64\WebView2Loader.dll`, hash idéntico |
| DLL instalada verificada tras instalar | **NO VERIFICADO** (instalador no ejecutado) |

---

## 12. Proyecto original

`D:\Tekken8ComboOverlay` sigue existiendo y no fue abierto, modificado ni ejecutado. Todo el trabajo se realizó en `D:\Tekken8ComboOverlay-4.0.0`.

---

## 13. Estado Git antes y después

| Momento | Entradas `git status --short` | Commits nuevos |
|---|---|---|
| Preflight F4.12 | 55 | 0 |
| Tras F4.12-A | 55 + `?? evidencias_F4_12/` | 0 |
| Tras informe | + `auditoria_F4_12_validacion_final.md` y `.sha256` | 0 |

No se hizo commit, staging, push, checkout, reset, clean ni cambio de rama. Las modificaciones rastreadas (55) son las preexistentes de la migración y no se tocaron en esta fase.

---

## 14. Limitaciones pendientes

1. **Instalación silenciosa NSIS no ejecutada** por escritura en Registro (restricción de la fase). El instalador está construido y su script empaqueta EXE y DLL, pero el resultado *tras instalar* no se ha observado.
2. **Pantalla completa exclusiva** no probada; no se afirma compatibilidad.
3. **Extracción byte a byte del instalador** no realizada (sin herramienta NSIS/7-Zip disponible y sin instalar dependencias).
4. **`WebView2Loader.dll` tras instalar** no verificada en destino (depende del punto 1).
5. Evidencia de F4.11.8 inconsistente en `%TEMP%` (carpetas sin el DLL, anteriores al instalador R3); no se reutilizó.

---

## 15. Dictamen final

**`COMPLETADA CON LIMITACIONES`**

- F4.12-A: completa en modo ventana y en pantalla completa sin bordes (40/40 PASS). Capturas reales solo del modo sin bordes; en modo ventana la evidencia es Win32 + CDP (las capturas se añadieron al arnés después de esa ejecución).
- F4.12-B: instalador reconstruido y verificado estructuralmente; payload validado en layout instalado.
- La instalación silenciosa quedó sin ejecutar por la prohibición expresa de modificar el Registro, documentada con evidencia del propio script NSIS.
