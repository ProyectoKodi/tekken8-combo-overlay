# Auditoría F4.16 — Corrección del contrato de autoarranque y desinstalación

> **Nota R1.1 (2026-12-28):** el hash `3A904EED…` (NSIS) citado abajo es histórico, tal como se registró en esta fase. El NSIS actual de la candidata 4.0.0 (build 2026-12-26, F7.4.1) es `D59E6C86AE7B3D5E284C776A6E4A1E21E2DCC3BF9B1FF97A969FBE846AB787CD`. Ver `RELEASE_CANDIDATE_4.0.0.md`.

**Proyecto:** Tekken 8 Combo Overlay Pro 4.0.0
**Fecha:** 2026-12-13
**Workspace:** `D:\Tekken8ComboOverlay-4.0.0`
**Rama:** `feat/banner-jugador` — HEAD `146c447` (sin commits nuevos)
**Fase previa:** F4.15-C — VALIDADAS CON LIMITACIONES
**Alcance:** corrección del nombre de la entrada de autoarranque entre la aplicación y el desinstalador NSIS.
**Dictamen:** `COMPLETADA CON LIMITACIONES`

---

## 1. Diagnóstico original

### 1.1 Contrato de la aplicación

`src-tauri\src\commands.rs`:

```rust
const AUTORUN_KEY: &str = r"Software\Microsoft\Windows\CurrentVersion\Run";   // línea 481
const AUTORUN_VALUE: &str = "Tekken8ComboOverlayPro";                         // línea 482
```

| Comando | Comportamiento | Línea |
|---|---|---|
| `set_auto_launch(true)` | `RegSetValueExW` de `"<ruta exe>"` en `HKCU\…\Run\Tekken8ComboOverlayPro` | 494 |
| `set_auto_launch(false)` | `RegDeleteValueW` de ese mismo valor | 498 |
| `get_auto_launch()` | `RegQueryValueExW` de ese mismo valor | 506 |

La aplicación usa un único nombre y lo lee y escribe de forma simétrica.

### 1.2 Contrato del desinstalador

`src-tauri\target\release\nsis\x64\installer.nsi` (generado), `Section Uninstall`:

```
862:  ${If} $UpdateMode <> 1
863:    DeleteRegValue HKCU "Software\Microsoft\Windows\CurrentVersion\Run" "${PRODUCTNAME}"
864:  ${EndIf}
```

`PRODUCTNAME` es `"Tekken 8 Combo Overlay"` (línea 36 del script generado).

**Discrepancia:** la aplicación escribe `Tekken8ComboOverlayPro`; el desinstalador borra `Tekken 8 Combo Overlay`. Si el usuario activa el autoarranque, tras desinstalar queda un valor huérfano apuntando a un EXE que ya no existe.

### 1.3 Origen real del script NSIS

`installer.nsi` dentro de `target\release\nsis\x64` **no es la fuente editable**: se regenera en cada empaquetado a partir de una plantilla Handlebars embebida en el CLI de Tauri (2.12.6).

Mecanismo oficial de personalización, verificado en esta fase:

- Esquema de configuración de `node_modules\@tauri-apps\cli\config.schema.json`: `bundle > windows > nsis > installerHooks` es «A path to a `.nsh` file that contains special NSIS macros to be hooked into the main installer.nsi script», con hooks `NSIS_HOOK_PREINSTALL`, `NSIS_HOOK_POSTINSTALL`, `NSIS_HOOK_PREUNINSTALL`, `NSIS_HOOK_POSTUNINSTALL`.
- Plantilla embebida en `cli.win32-x64-msvc.node`: el hook se inserta con `!include "{{installer_hooks}}"` inmediatamente después de los `!include` internos y **antes** de los `!define PRODUCTNAME`, `VERSION`, etc.
- `crates\tauri-bundler\src\bundle\windows\nsis\mod.rs` (código oficial): la ruta se resuelve con `dunce::canonicalize` y se registra en el template como `installer_hooks`. El CLI ejecuta `set_current_dir(dirs.tauri)` antes de empaquetar, por lo que una ruta relativa se resuelve contra `src-tauri\`.
- La plantilla invoca el hook dentro de `Section Uninstall` (líneas 884-886 del script generado), tras eliminar archivos, claves y accesos directos.

Antes de esta fase no existía ningún `.nsh` de hooks ni carpeta `src-tauri\nsis`; no había ningún punto de extensión configurado.

---

## 2. Archivos modificados

| Archivo | Tipo | Bytes | SHA-256 |
|---|---|---|---|
| `src-tauri\nsis\hooks.nsh` | **nuevo** | 1530 | `61267545F44B0A71D835C8212E1F5ED29BEE3D249F458C97385E0CFD8BDD432E` |
| `src-tauri\tauri.conf.json` | modificado (bloque `nsis`) | 1165 | `CA039A27D72F10BAD8C67D59D3B6380676BAD40BC85185BA0A73E8FC81CB5BCE` |
| `src-tauri\src\commands.rs` | modificado (**solo test**, líneas 1407-1434) | 51722 | `C3E0D79A889B84CBABBBBD4909426AD354D5B1783DDD03952930FB1DDF758637` |

No se modificó ningún otro archivo. Sin cambios en `package.json`, `package-lock.json`, `Cargo.toml`, `Cargo.lock`, código funcional, datos de usuario ni proyecto original.

---

## 3. Cambio exacto realizado

### 3.1 Hook NSIS nuevo

`src-tauri\nsis\hooks.nsh` (extracto normativo):

```nsis
!define TEKKEN_AUTORUN_KEY "Software\Microsoft\Windows\CurrentVersion\Run"
!define TEKKEN_AUTORUN_VALUE "Tekken8ComboOverlayPro"

!macro NSIS_HOOK_POSTUNINSTALL
  ; Igual que la plantilla base: en una actualización se conserva el autoarranque.
  ${If} $UpdateMode <> 1
    DeleteRegValue HKCU "${TEKKEN_AUTORUN_KEY}" "${TEKKEN_AUTORUN_VALUE}"
  ${EndIf}
!macroend
```

- Se ejecuta con el resto de la limpieza del desinstalador, y **no** durante una actualización.
- Una única llamada `DeleteRegValue`: no se toca ninguna otra entrada de `HKCU\…\Run`.

### 3.2 Cableado en la configuración

`src-tauri\tauri.conf.json`:

```json
"windows": {
  "webviewInstallMode": { "type": "embedBootstrapper" },
  "nsis": {
    "installerHooks": "nsis/hooks.nsh"
  }
}
```

Ruta relativa al directorio de `tauri.conf.json` (`src-tauri\`), que es el directorio de trabajo que el CLI fija antes de empaquetar.

### 3.3 Por qué se mantiene el nombre de la aplicación

`AUTORUN_VALUE` no se cambia. Cambiarlo a `"Tekken 8 Combo Overlay"` habría alineado el nombre con la plantilla, pero:

- los usuarios que ya tuvieran el autoarranque activo conservarían el valor antiguo (`Tekken8ComboOverlayPro`) apuntando a un EXE eliminado: el problema seguiría existiendo, solo con otro nombre;
- el desinstalador nuevo borraría un valor que nadie escribe;
- y no hay razón técnica demostrable para renombrar una entrada ya en uso.

### 3.4 Fuente única y control de deriva

No se comparte la constante con Rust en tiempo de compilación: generar el `.nsh` desde Rust añadiría un paso de build y complejidad desproporcionada. En su lugar, el test `f416_hook_nsis_elimina_el_valor_de_autoarranque_de_la_app` (`commands.rs:1409`) lee el `.nsh` con `include_str!` y falla si:

- el `!define` del nombre no coincide con `AUTORUN_VALUE`;
- el `!define` de la clave no coincide con `AUTORUN_KEY`;
- hay más de un `DeleteRegValue` (es decir, si alguien añade borrados ajenos);
- se elimina el `NSIS_HOOK_POSTUNINSTALL` o la guarda de `$UpdateMode`;
- `tauri.conf.json` deja de declarar el hook.

Así la duplicación textual queda cubierta por una comprobación automática, sin código generado.

---

## 4. Comparación del nombre registrado y eliminado

| Elemento | Clave | Nombre del valor | ¿Coincide? |
|---|---|---|---|
| La aplicación escribe (`set_auto_launch`) | `HKCU\Software\Microsoft\Windows\CurrentVersion\Run` | `Tekken8ComboOverlayPro` | — |
| La aplicación lee (`get_auto_launch`) | ídem | `Tekken8ComboOverlayPro` | Sí |
| Hook NSIS elimina (`NSIS_HOOK_POSTUNINSTALL`) | ídem | `Tekken8ComboOverlayPro` | **Sí, exacto** |
| Plantilla base de Tauri (sin cambios) | ídem | `Tekken 8 Combo Overlay` | No aplica: valor distinto, no lo escribe la app |

La plantilla base sigue intentando borrar `Tekken 8 Combo Overlay`. Esa línea es preexistente, no se ha tocado y, si el valor no existe, no hace nada. No puede eliminar entradas de otras aplicaciones porque el nombre es el de este producto.

---

## 5. Pruebas ejecutadas y resultados reales

### 5.1 Sintaxis y expansión del hook en NSIS 3.13

Se compiló un `.nsi` mínimo en `%TEMP%\opencode\f416\f416-stub.nsi` que incluye `LogicLib.nsh`, declara `Var UpdateMode`, incluye el hook real por ruta absoluta y lo inserta dos veces (con `$UpdateMode = 0` y `$UpdateMode = 1`).

```nsis
makensis -INPUTCHARSET UTF8 -V3 f416-stub.nsi
```

| Resultado | Valor |
|---|---|
| Código de salida | **0** |
| Salida | `f416-hook-check.exe`, 38.896 B |
| Sección de desinstalación | 9 instrucciones, 27 cadenas |
| Avisos | 1: `6020: Uninstaller script code found but WriteUninstaller never used` — propio del stub, que no genera desinstalador |

Sin errores de compilación, sin variables desconocidas, sin macros inexistentes. El hook es sintácticamente válido y se expande como se espera.

### 5.2 Configuración

`node -e "require('./src-tauri/tauri.conf.json')"` → JSON válido; `bundle.windows.nsis` = `{"installerHooks":"nsis/hooks.nsh"}`.

### 5.3 Pruebas automatizadas

```bash
cd src-tauri && cargo test --lib
```

| Métrica | Resultado |
|---|---|
| Total | **155 pruebas** |
| Correctas | **155** |
| Fallidas | **0** |
| Ignoradas | **0** |
| Duración | 0,81 s |

Prueba nueva ejecutada de forma aislada (`cargo test --lib f416`):

```
test commands::contract_tests::f416_hook_nsis_elimina_el_valor_de_autoarranque_de_la_app ... ok
test result: ok. 1 passed; 0 failed
```

### 5.4 Pruebas no ejecutadas y por qué

| Prueba | Motivo |
|---|---|
| `npm run typecheck` | No se modificó ningún archivo TypeScript/TSX |
| `cargo check --all-targets` | `cargo test --lib` ya compila la crate completa, incluidos los `--all-targets` de la lib; no hay cambios en binarios ni pruebas de integración |
| `tauri build` / reconstrucción NSIS | Prohibido expresamente en esta fase |
| Instalador / desinstalador reales | Prohibido expresamente en esta fase |

---

## 6. Limitaciones pendientes

1. **El instalador distribuible sigue siendo el anterior.** `Tekken 8 Combo Overlay_4.0.0_x64-setup.exe` se generó el 13/12/2026 09:08:02 y su SHA-256 sigue siendo `3A904EED4921FD78E9B4711902C88D040728919EE230446E8320FBE851220C3B`; su `installer.nsi` generado **no** contiene el hook (no se ha reconstruido). La corrección se aplicará en el próximo empaquetado autorizado.

2. **La eliminación real no está probada.** La validación es estática y de compilación: demuestra que el desinstalador compilado contendrá la instrucción correcta, no que el Registro quede limpio tras una desinstalación real. Esa comprobación requiere reconstruir el instalador y repetir el ciclo de F4.15-C.

3. **Casilla «delete app data»** sigue sin ejercitarse (F4.15).

4. **La plantilla base mantiene** su borrado de `Run\Tekken 8 Combo Overlay`; es inocuo y se deja intacto por alcance.

5. **MSI** no se ha regenerado ni validado.

Ninguna de estas limitaciones invalida la corrección del contrato: el nombre que escribirá y leerá la aplicación y el que eliminará el desinstalador próximos es exactamente el mismo.

---

## 7. Confirmación de no intervención

| Comprobación | Estado |
|---|---|
| Instalador ejecutado | **No** — SHA-256 y `mtime` (09:08:02) idénticos a F4.13 |
| Desinstalador ejecutado | **No** |
| `tauri build` / reconstrucción NSIS | **No** — `installer.nsi` conserva `mtime` 09:07:50 y no incluye el hook |
| Registro modificado | **No** — no se escribió ninguna clave; `HKCU\…\Run` tiene 13 valores y **0** de Tekken; la clave de desinstalación de prueba no existe desde F4.15-C |
| Autoarranque real activado/desactivado | **No** |
| `%APPDATA%`, perfiles WebView2, datos de usuario | **No** tocados |
| Proyecto original `D:\Tekken8ComboOverlay` | **No** tocado |
| Dependencias / lockfiles | **No** modificados |
| Git | Sin commits, sin staging, rama `feat/banner-jugador`, HEAD `146c447` |
| Procesos de la aplicación | 0 |
| Archivos creados fuera del proyecto | Solo `%TEMP%\opencode\f416\` (stub de compilación y su EXE de prueba) |

---

## 8. Integridad de este informe

- Tamaño total del archivo: `11832` bytes.
- SHA-256 del cuerpo normativo (secciones 1-7, previo a esta sección): `EC9874790B7D2D14672439DBE658DA49A92850155C8CBC8AD9F2D1AEA794292C`.
- SHA-256 del archivo completo entregado: `99c547a44c8bd1573f9650c8b33133415ec715a049b60ab6868722d879a68143`.

**Dictamen: `COMPLETADA CON LIMITACIONES`**

La discrepancia está corregida en la fuente real del empaquetado: el desinstalador borrará exactamente `Run\Tekken8ComboOverlayPro`, el mismo valor que escribe y lee la aplicación, sin afectar a otras entradas y respetando el modo actualización. La limitación es que el instalador ya generado no incorpora el hook hasta el próximo empaquetado, y que la desinstalación real deberá verificarse entonces.
