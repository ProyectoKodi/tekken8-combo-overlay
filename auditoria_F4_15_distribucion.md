# Auditoría F4.15 — Validación final de distribución 4.0.0

> **Nota R1.1 (2026-12-28):** los hashes `3A904EED…` (NSIS), `758A1B64…` (EXE) y `401E97C0…` (MSI) citados abajo son históricos, tal como se registraron en esta fase. Los artefactos actuales de la candidata 4.0.0 (build 2026-12-26, F7.4.1) son NSIS `D59E6C86AE7B3D5E284C776A6E4A1E21E2DCC3BF9B1FF97A969FBE846AB787CD`, EXE `A3CD70DE812BEC7EA3752EF97AEB71CC451F1630DB4B73FDB1E7D43B4BA053AA` y MSI `3A093772C7F2A60683732EA84FBE8F2EEA8481A63631D7EDBF6D16CF392E3E83`. Ver `RELEASE_CANDIDATE_4.0.0.md`.

**Proyecto:** Tekken 8 Combo Overlay 4.0.0
**Fecha:** 2026-12-13
**Workspace:** `D:\Tekken8ComboOverlay-4.0.0`
**Rama:** `feat/banner-jugador` — último commit `146c447` (sin commits nuevos)
**Fase anterior:** F4.14 — COMPLETADA
**Alcance:** comprobación de solo lectura. No se reconstruyó nada, no se ejecutó el instalador, no se escribió en el Registro.

**Dictamen:** `DISTRIBUCIÓN LISTA CON LIMITACIONES`

---

## 1. Preflight y versiones

| Archivo | Campo | Valor | Estado |
|---|---|---|---|
| `package.json` | `version` | `4.0.0` | Coherente |
| `package-lock.json` | `version` raíz | `4.0.0` | Coherente |
| `package-lock.json` | `packages[""].version` | `4.0.0` | Coherente |
| `package-lock.json` | `lockfileVersion` | `3` | Sin cambios |
| `src-tauri\tauri.conf.json` | `version` | `4.0.0` | Coherente |
| `src-tauri\Cargo.toml` | `package.version` | `4.0.0` | Coherente |

Las cuatro fuentes declaran 4.0.0. La corrección de F4.14 quedó aplicada y persistida.

Nota técnica: `ConvertFrom-Json` falla con el lockfile por la clave `packages[""]`; se validó con `-AsHashtable` y con `node`. Ambas lecturas coinciden.

---

## 2. Hashes verificados

Recalculados en esta fase sobre los archivos en disco y comparados con los valores registrados en F4.13.

| Artefacto | Bytes | SHA-256 real | Esperado | Resultado |
|---|---|---|---|---|
| NSIS setup | 8.286.694 | `3A904EED4921FD78E9B4711902C88D040728919EE230446E8320FBE851220C3B` | `3A904EED…220C3B` | **Coincide** |
| EXE release | 16.521.216 | `758A1B64A33E7DE9A28E4B67F575810AFB05D05C47BA6A623511A2E448037D7F` | `758A1B64…037D7F` (hash completo, no el fragmento) | **Coincide** |
| `WebView2Loader.dll` | 160.880 | `86545B66CDB0603BC26B626FB9AD610CB6E71F28D468F5EA66DF23B03DDA96D5` | `86545B66…DDA96D5` | **Coincide** |

El hash completo del EXE se tomó del informe F4.13 y se verificó recalculándolo; no se usó el fragmento `758A1B6421…` como valor completo.

El MSI (`10.035.200 B`, `401E97C0…CF856B6`) no forma parte del alcance de esta fase.

Los tres artefactos son los de F4.13, sin modificaciones (F4.14 solo tocó metadatos npm).

---

## 3. Estado de la clave de prueba (solo lectura)

`HKCU\Software\Microsoft\Windows\CurrentVersion\Uninstall\Tekken 8 Combo Overlay` — **existe**.

| Valor | Contenido actual |
|---|---|
| `DisplayName` | `Tekken 8 Combo Overlay` |
| `DisplayVersion` | `4.0.0` |
| `Publisher` | `tekken8overlay` |
| `MainBinaryName` | `tekken8-combo-overlay-pro.exe` |
| `DisplayIcon` | `"C:\Users\lucia\AppData\Local\Temp\t8co-nsis-test-F4118R3\tekken8-combo-overlay-pro.exe"` |
| `InstallLocation` | `"C:\Users\lucia\AppData\Local\Temp\t8co-nsis-test-F4118R3"` |
| `UninstallString` | `"C:\Users\lucia\AppData\Local\Temp\t8co-nsis-test-F4118R3\uninstall.exe"` |
| `NoModify` / `NoRepair` | `1` / `1` |
| `EstimatedSize` | `16199` |
| Valor por defecto | vacío |

Es un residuo de la prueba de F4.11.8. Apunta a `%TEMP%\t8co-nsis-test-F4118R3`, que sigue existiendo (EXE de 16.348.160 B y `uninstall.exe` de 79.504 B). No es una instalación de usuario.

Clave distinta, **intacta y ajena a esta fase**: `…\Uninstall\edace638-5f1a-5e14-86a0-7016efc489b8` → «Tekken 8 Combo Overlay 3.4.0» (instalación Electron en `%LOCALAPPDATA%\Programs\…`).

`HKCU\…\CurrentVersion\Run`: 13 valores, **ninguno** de Tekken. El autoarranque no está activo ahora.

---

## 4. Hallazgos del instalador NSIS

Script generado en `src-tauri\target\release\nsis\x64\installer.nsi`.

### 4.1 Instalación

| Aspecto | Valor |
|---|---|
| Modo | `currentUser` (línea 40) — no requiere administrador |
| Ruta por defecto | `$LOCALAPPDATA\Tekken 8 Combo Overlay` (línea 537) |
| Ficheros | EXE (683) + `WebView2Loader.dll` (687) + `uninstall.exe` |
| Comprobación previa | `CheckIfAppIsRunning` aborta si la app está en ejecución (680) |
| WebView2 | `embedBootstrapper`; incluye `MicrosoftEdgeWebview2Setup.exe` (1.993.952 B) y lo ejecuta si falta el runtime |
| Accesos directos | Menú Inicio (946, 949) y escritorio (973) |

La ruta por defecto **no colisiona** con la instalación 3.4.0 (`%LOCALAPPDATA%\Programs\Tekken 8 Combo Overlay`).

### 4.2 Escrituras de Registro (instalación)

Todas en `HKCU` (`SHCTX` = HKCU en modo `currentUser`):

| Línea | Operación |
|---|---|
| 699 | `MANUPRODUCTKEY` valor por defecto = `$INSTDIR` |
| 704 | `UNINSTKEY` → marca de modo de instalación |
| 715-725 | `MainBinaryName`, `DisplayName`, `DisplayIcon`, `DisplayVersion`, `Publisher`, `InstallLocation`, `UninstallString`, `NoModify`, `NoRepair` |
| 730 | `EstimatedSize` |
| 733-735 | `URLInfoAbout`, `URLUpdateInfo`, `HelpLink` (vacíos: `HOMEPAGE` es `""`) |

### 4.3 Desinstalación

| Línea | Operación | Efecto |
|---|---|---|
| 818 | `RMDir "$INSTDIR"` | Borra la carpeta de instalación |
| 830-837 | `Delete` en Menú Inicio | Borra accesos directos |
| 845 | `Delete "$DESKTOP\…lnk"` | Borra acceso del escritorio |
| 851-855 | `DeleteRegKey` `UNINSTKEY` | Borra la clave de desinstalación |
| 863 | `DeleteRegValue HKCU\…\Run "Tekken 8 Combo Overlay"` | Intenta borrar el autoarranque |
| 871-877 | `DeleteRegKey` `MANUPRODUCTKEY` / `MANUKEY` | Limpia claves del fabricante |
| 880-881 | `RmDir /r "$APPDATA\com.tekken8overlay.app"` y `"$LOCALAPPDATA\com.tekken8overlay.app"` | **Solo** si el usuario marca «delete app data» (868) |

### 4.4 Conservación de datos del usuario

- Los datos reales viven en `%APPDATA%\tekken8-combo-overlay` (`storage::data_dir`, `APP_DATA_DIR_NAME`).
- El desinstalador **no toca** esa carpeta: las rutas de las líneas 880-881 usan el identificador `com.tekken8overlay.app`, no el nombre de datos.
- Por defecto, el borrado de datos está desactivado (`$DeleteAppDataCheckboxState = 1` solo si se marca; 868). Sin marcar, no se borra ni `%APPDATA%\com.tekken8overlay.app` ni el perfil WebView2 (`%LOCALAPPDATA%\com.tekken8overlay.app\EBWebView`, existe con 13/12/2026 08:23).
- Los datos de la versión 3.4.0 en `%APPDATA%\tekken8-combo-overlay` se conservan y son los que la 4.0.0 reutiliza (migración prevista).

### 4.5 Desajuste real detectado (no bloqueante)

La app escribe el autoarranque en `HKCU\…\Run` con el nombre de valor **`Tekken8ComboOverlayPro`** (`commands.rs:481-482`), pero el desinstalador borra `Run\Tekken 8 Combo Overlay` (línea 863, `PRODUCTNAME`). Si el usuario activa el autoarranque, tras desinstalar queda un valor huérfano apuntando a un EXE eliminado.

---

## 5. Bloqueos reales

### 5.1 Ningún bloqueo del artefacto

El instalador existe, está íntegro, declara 4.0.0, instala en una ruta que no colisiona con instalaciones ajenas, no requiere administrador, incluye EXE y DLL, y su desinstalador no borra los datos reales por defecto. **No se identificó ningún defecto que impida generar o distribuir el instalador.**

### 5.2 Bloqueo operativo para *probar* la instalación en este equipo

`UNINSTKEY` es fija (`Software\Microsoft\Windows\CurrentVersion\Uninstall\Tekken 8 Combo Overlay`, línea 61). El NSIS generado **no ofrece ninguna opción para elegir o evitar esa clave**: MULTIUSER solo aporta `currentUser`/`perMachine`, no una clave alternativa.

Al instalar, el instalador **sobrescribiría** los valores existentes de esa clave (hoy propiedad del residuo de prueba). Eso choca con la restricción «no borrar ni sobrescribir claves del Registro existentes» y exige autorización específica.

Datos exactos para poder restaurarla si hiciera falta (registrados aquí, solo lectura):

```
DisplayName      = Tekken 8 Combo Overlay
DisplayVersion   = 4.0.0
Publisher        = tekken8overlay
MainBinaryName   = tekken8-combo-overlay-pro.exe
DisplayIcon      = "C:\Users\lucia\AppData\Local\Temp\t8co-nsis-test-F4118R3\tekken8-combo-overlay-pro.exe"
InstallLocation  = "C:\Users\lucia\AppData\Local\Temp\t8co-nsis-test-F4118R3"
UninstallString  = "C:\...\t8co-nsis-test-F4118R3\uninstall.exe"
NoModify         = 1
NoRepair         = 1
EstimatedSize    = 16199
```

### 5.3 Cambios que haría el instalador si se ejecutara

1. Copiar EXE + `WebView2Loader.dll` + `uninstall.exe` a `$INSTDIR`.
2. Crear accesos directos en Menú Inicio y escritorio.
3. Escribir ~14 valores en `HKCU\…\Uninstall\Tekken 8 Combo Overlay` (apartado 4.2) y la clave `HKCU\Software\tekken8overlay\Tekken 8 Combo Overlay`.
4. Instalar el runtime WebView2 solo si falta.

No modifica la clave 3.4.0, ni `%APPDATA%\tekken8-combo-overlay`, ni Tekken 8.

### 5.4 Estrategia aislada propuesta (sin ejecutar)

| Paso | Acción | Huella |
|---|---|---|
| 1 | `Tekken 8 Combo Overlay_4.0.0_x64-setup.exe /S /D=%TEMP%\t8co-f415-instalado` | Solo `%TEMP%` |
| 2 | Verificar EXE y DLL instalados (hash) | Lectura |
| 3 | Arrancar con `APPDATA` y perfil WebView2 en `%TEMP%` | Sin tocar datos reales |
| 4 | Desinstalar con el `uninstall.exe` generado (sin marcar «delete app data») | Borra `%TEMP%` y la clave |
| 5 | Comprobar que `%APPDATA%\tekken8-combo-overlay` sigue intacto | Lectura |

Única escritura no aislable: la clave `HKCU\…\Uninstall\Tekken 8 Combo Overlay`, que el desinstalador elimina al final (no la restaura a su estado previo).

**Autorización necesaria:** permitir que el instalador escriba/elimine esa clave concreta (residuo de prueba, no instalación de usuario). Sin esa autorización no se puede validar la instalación real.

---

## 6. Correcciones imprescindibles

**Ninguna.** No hay defecto que impida generar, distribuir, instalar o iniciar la aplicación.

No se propone modificar archivos, ni reconstruir artefactos. El desajuste del autoarranque (4.5) requeriría tocar la plantilla NSIS de Tauri o añadir un hook personalizado; no es imprescindible para distribuir y se aplaza.

---

## 7. Acciones aplazadas

1. **Valor huérfano de autoarranque** tras desinstalar (`Tekken8ComboOverlayPro` vs `PRODUCTNAME`). Corregir en F4.16 si se decide tocar el empaquetado.
2. **Casilla «delete app data» apunta a `com.tekken8overlay.app`**, no a `%APPDATA%\tekken8-combo-overlay`. No borra datos reales (seguro), pero la etiqueta induce a error.
3. **Binarios sin firma de código** → advertencia SmartScreen en equipos ajenos.
4. **MSI generado sin validar**.
5. **Limpieza del residuo F4.11.8**: carpeta `%TEMP%\t8co-nsis-test-F4118R3` y su clave de desinstalación. No se eliminó (restricción).
6. **Perfil WebView2 residual** `%LOCALAPPDATA%\com.tekken8overlay.app\EBWebView`.
7. Pantalla completa exclusiva, multi-monitor y otras versiones de Windows: sin verificar.

Ninguna de estas acciones impide distribuir el 4.0.0.

---

## 8. Siguiente paso mínimo para cerrar distribución

1. Autorizar la ejecución del instalador aceptando la escritura en `HKCU\…\Uninstall\Tekken 8 Combo Overlay` (valores de restauración en 5.2).
2. Ejecutar el plan de 5.4 con instalación en `%TEMP%`, arranque con datos aislados y desinstalación inmediata.
3. Verificar: EXE + DLL en destino con hashes, arranque sin errores de WebView2, clave eliminada tras desinstalar, datos reales intactos, sin procesos huérfanos.

Con eso, la distribución quedaría cerrada sin tocar instalaciones ni datos ajenos.

---

## 9. Integridad de este informe

- Tamaño total del archivo: `11800` bytes.
- SHA-256 del cuerpo normativo (secciones 1-8, previo a esta sección): `598E8A3AEB44674BFD2F2C77AAB7257807AFA8BD4574A5CC1DDA7FA1F0A82EAC`.
- SHA-256 del archivo completo entregado: se informa en el mensaje de entrega.

**Dictamen: `DISTRIBUCIÓN LISTA CON LIMITACIONES`**

Los artefactos son íntegros y coherentes con 4.0.0, y el instalador es distribuible. La limitación es que su ejecución sigue pendiente de autorización para escribir una clave de Registro concreta, y quedan detalles no bloqueantes para F4.16.
