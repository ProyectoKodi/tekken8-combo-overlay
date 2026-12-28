# Release Candidate — Tekken 8 Combo Overlay 4.0.0

**Fecha de preparación:** 2026-12-13
**Workspace:** `D:\Tekken8ComboOverlay-4.0.0`
**Rama:** `feat/banner-jugador` — último commit `146c447 chore: prepare 4.0.0 migration workspace` (sin commits nuevos)
**Base de evidencias:** F4.11.9 (COMPLETADA) y F4.12 (COMPLETADA CON LIMITACIONES). No se repitieron pruebas en esta fase.

---

## 1. Identificación del producto

| Dato | Valor |
|---|---|
| Nombre de producto | `Tekken 8 Combo Overlay` |
| Versión | `4.0.0` |
| Identificador de bundle | `com.tekken8overlay.app` |
| Ejecutable | `tekken8-combo-overlay-pro.exe` |
| Fabricante declarado | `tekken8overlay` |
| Tipo de aplicación | Overlay de escritorio (Tauri v2 + WebView2) |

---

## 2. Plataforma y arquitectura

| Aspecto | Estado |
|---|---|
| Arquitectura del bundle | **x64** (`x64-setup.exe`, `x64_en-US.msi`, EXE PE 64 bits) |
| Sistema verificado realmente | `Microsoft Windows 11 IoT Enterprise LTSC`, build **26100**, 64 bits |
| Pantalla verificada | 1 monitor, 1920×1080, escalado 125 % (ventana lógica 600×600 → 750×750 px) |
| Windows 11 Home/Pro (otras builds) | **NO VERIFICADO** |
| Windows 10 | **NO VERIFICADO** |
| Multi-monitor | **NO VERIFICADO** (la prueba se hizo con un solo monitor) |
| ARM64 | No soportado por este bundle (solo x64) |

No se afirma compatibilidad con plataformas no probadas.

---

## 3. Artefactos de distribución (hashes reales)

Hashes actualizados en R1.1 (2026-12-28) con los valores recalculados sobre los archivos existentes en `src-tauri\target\release`. Corresponden al build del 2026-12-26 (F7.4.1), el único conjunto de artefactos presente en disco.

| Artefacto | Ruta (relativa al workspace) | Bytes | SHA-256 |
|---|---|---|---|
| Instalador NSIS | `src-tauri\target\release\bundle\nsis\Tekken 8 Combo Overlay_4.0.0_x64-setup.exe` | 9.305.083 | `D59E6C86AE7B3D5E284C776A6E4A1E21E2DCC3BF9B1FF97A969FBE846AB787CD` |
| Ejecutable Release | `src-tauri\target\release\tekken8-combo-overlay-pro.exe` | 17.787.904 | `A3CD70DE812BEC7EA3752EF97AEB71CC451F1630DB4B73FDB1E7D43B4BA053AA` |
| Cargador WebView2 | `src-tauri\target\release\WebView2Loader.dll` | 160.880 | `86545B66CDB0603BC26B626FB9AD610CB6E71F28D468F5EA66DF23B03DDA96D5` |
| MSI (informativo) | `src-tauri\target\release\bundle\msi\Tekken 8 Combo Overlay_4.0.0_x64_en-US.msi` | 11.079.680 | `3A093772C7F2A60683732EA84FBE8F2EEA8481A63631D7EDBF6D16CF392E3E83` |

**Hashes anteriores de esta tabla (no vigentes):** en su momento se registraron como NSIS `3A904EED4921FD78E9B4711902C88D040728919EE230446E8320FBE851220C3B` (8.286.694 B), EXE `758A1B64A33E7DE9A28E4B67F575810AFB05D05C47BA6A623511A2E448037D7F` (16.521.216 B) y MSI `401E97C05B8E913BF977C7E6A586AA8583DFC35CA77A8BF709EDED6ADCF856B6` (10.035.200 B). Los archivos correspondientes ya no existen en disco; no se han podido volver a verificar.

**Nota sobre el EXE:** el binario validado en runtime durante F4.12-A tenía SHA-256 `DDF9B830…F640BA76` (compilación sin parche de bundle). En su momento se registró que Tauri reescribía el EXE al empaquetar, produciendo `758A1B64…037D7F`. Sobre ese binario se repitió el smoke de Practice/Video en layout instalado: 6/6 PASS. Ese valor `758A1B64…` es histórico; el EXE del build actual es `A3CD70DE…`. No hay diferencia de código entre ambos.

Manifiesto verificable: `RELEASE_CANDIDATE_4.0.0.sha256` (junto a este documento).

---

## 4. Coherencia de versión

| Archivo | Campo | Valor actual | ¿Coherente con 4.0.0? |
|---|---|---|---|
| `src-tauri\tauri.conf.json` | `version` | `4.0.0` | Sí |
| `src-tauri\Cargo.toml` | `package.version` | `4.0.0` | Sí |
| `package.json` | `version` | `3.4.0` | **No** |
| `package-lock.json` | `version` (raíz y `packages[""]`) | `3.3.1` | **No** |
| `src-tauri\target\release\nsis\x64\installer.nsi` | `VERSION` | `4.0.0` | Sí |
| Recursos del EXE | `FileVersion` / `ProductVersion` | `4.0.0` / `4.0.0` | Sí |
| Recursos del instalador NSIS | `FileVersion` / `ProductVersion` | `4.0.0` / `4.0.0` | Sí |
| Nombre de los bundles | — | `…_4.0.0_x64-setup.exe`, `…_4.0.0_x64_en-US.msi` | Sí |

**Discrepancia real:** los manifiestos npm (`package.json` = `3.4.0`, `package-lock.json` = `3.3.1`) están desactualizados respecto a la versión de producto `4.0.0`.

- **Corrección necesaria:** fijar `version` a `4.0.0` en `package.json` y regenerar el campo `version` de `package-lock.json` (sin actualizar dependencias).
- **¿Impide publicar el RC?** No. Los binarios distribuibles toman la versión de `tauri.conf.json`/`Cargo.toml` y declaran `4.0.0` en sus recursos. La discrepancia afecta solo a los metadatos npm del repositorio.
- **No se modificó nada:** las restricciones de esta fase prohíben editar `package.json` y los lockfiles sin autorización específica.

---

## 5. Componentes incluidos en el instalador NSIS

Verificado sobre el script generado por la propia build (`src-tauri\target\release\nsis\x64\installer.nsi`), no ejecutando el instalador:

| Componente | Evidencia en el script |
|---|---|
| `tekken8-combo-overlay-pro.exe` | `MAINBINARYSRCPATH` (línea 48) + `File "${MAINBINARYSRCPATH}"` (línea 683) |
| `WebView2Loader.dll` → raíz de `$INSTDIR` | `File /a "/oname=WebView2Loader.dll" …` (línea 687) |
| Desinstalador `uninstall.exe` | Generado por NSIS (`UNINSTALLKEY`, plantilla estándar) |
| Bootstrapper de WebView2 Runtime | `MicrosoftEdgeWebview2Setup.exe`, 1.993.952 B, `embedBootstrapper` (líneas 56-58, 614) |
| Icono de aplicación | `icons/icon.ico`, 204.175 B, referencia en `bundle.icon` |
| Accesos directos | Menú Inicio (líneas 946, 949) y escritorio (línea 973) |
| Claves de desinstalación | `HKCU\Software\Microsoft\Windows\CurrentVersion\Uninstall\<ProductName>` (línea 61; escrituras 699-735) |

**Modo de instalación declarado:** `currentUser` (línea 40). Ruta por defecto prevista para este modo: `%LOCALAPPDATA%\Tekken 8 Combo Overlay` (línea 537; `PROGRAMFILES64` solo aplica a `perMachine`, líneas 527-534).

---

## 6. Dependencia de WebView2 Runtime

- La aplicación usa WebView2 y **requiere** el runtime de Microsoft Edge WebView2.
- El instalador está configurado en modo `embedBootstrapper`: incluye el instalador oficial y lo invoca con `/silent` cuando el runtime no está presente (líneas 58, 60-62 y 614 del script).
- El ejecutable depende además de `WebView2Loader.dll`, que el instalador copia junto al EXE (línea 687).
- En el entorno de pruebas el runtime ya estaba instalado, por lo que el arranque del overlay usó el runtime del sistema (validado en F4.11.9 y F4.12).

---

## 7. Funciones verificadas

Solo se listan funciones con evidencia de ejecución real en fases anteriores.

| Función | Evidencia |
|---|---|
| Ventana overlay sin marco, transparente, siempre visible sobre el juego | F4.12-A: `WS_EX_TOPMOST`, Z-order por encima de la ventana `UnrealWindow` del juego |
| Funciona con el juego en modo ventana y en pantalla completa sin bordes | F4.12-A: 20/20 PASS en cada modo, con capturas del modo sin bordes |
| Click-through con **F8** (alterna `WS_EX_TRANSPARENT`/`WS_EX_LAYERED` y deja pasar el clic al juego) | F4.12-A: cambio de estilo y `WindowFromPoint` al juego |
| Ocultar/mostrar con **F9** | F4.12-A: `IsWindowVisible` False → True |
| Navegación de drill con **F6/F7** | F4.12-A: índice `0 → 1 → 2 → 1` vía IPC |
| Ventana de Práctica y ventana de Vídeo | F4.11.9 y F4.12: renderer real cargado, IPC vivo tras abrir/cerrar |
| Opacidad real de la ventana | F4.11.9: `SetLayeredWindowAttributes` (0.75→191, 0.1→26, 1→255) |
| Autoarranque con Windows | F4.11.9: valor `HKCU\…\Run` creado y eliminado correctamente |
| Instancia única | F4.11.9: mutex/evento `Local\Tekken8ComboOverlayPro4.0.0*` |
| Cierre limpio sin procesos huérfanos | F4.12-A: `exitCode=0`, 0 procesos tras cerrar |
| Biblioteca de combos, favoritos, progreso, búsqueda, notas | Cubierto por tests automatizados (`cargo test --lib` 154/154, `npm test` 36/36 en F4.11.9) |

---

## 8. Limitaciones conocidas

1. **El instalador no se ha ejecutado nunca** (ni en F4.12 ni en F4.13). No hay evidencia del resultado *tras instalar*.
2. **El instalador escribe en el Registro** (`HKCU\…\Uninstall\…`) y borra el valor de autoarranque al desinstalar (`DeleteRegValue HKCU …\Run`). Ejecutarlo exige autorización específica para esas escrituras.
3. **Pantalla completa exclusiva no verificada.** No se afirma compatibilidad.
4. **Autoactualización no implementada en Tauri.** El renderer expone `onUpdateAvailable`, `onUpdateDownloaded`, `startUpdateDownload` y `quitAndInstall` como stubs que solo emiten un aviso; no hay emisor en Rust ni plugin de updater. El banner de actualización nunca se activará.
5. **Versión npm desalineada** (`package.json` 3.4.0, `package-lock.json` 3.3.1) frente a producto 4.0.0. Corrección pendiente y autorización requerida.
6. **MSI generado pero no validado** (esta fase y F4.12 se centraron en NSIS).
7. **Firma de código ausente:** el instalador y el EXE no están firmados digitalmente. Windows mostrará advertencia SmartScreen en equipos ajenos.
8. **Multi-monitor, otras versiones de Windows y otras escalas DPI:** no verificados.
9. **`WebView2Loader.dll` en destino tras instalar:** no verificada (depende del punto 1). Su presencia en el payload sí está verificada (hash idéntico al origen).

---

## 9. Procedimiento de instalación previsto

> **No ejecutado.** Se documenta como procedimiento planificado; requiere autorización para las escrituras de Registro.

1. Verificar el instalador: `Get-FileHash "Tekken 8 Combo Overlay_4.0.0_x64-setup.exe" -Algorithm SHA256` debe devolver `D59E6C86…787CD` (R1.1; antes se citaba `3A904EED…220C3B`, valor histórico).
2. Ejecutar `Tekken 8 Combo Overlay_4.0.0_x64-setup.exe`. Modo `currentUser`: no requiere administrador.
3. Instalación en `%LOCALAPPDATA%\Tekken 8 Combo Overlay` (ruta por defecto del modo `currentUser`), con accesos directos en Menú Inicio y escritorio.
4. Si el runtime WebView2 no está presente, el bootstrapper incluido lo instala en silencio.
5. Comprobar en destino que existen `tekken8-combo-overlay-pro.exe` y `WebView2Loader.dll`.
6. Verificar que la clave `HKCU\…\Uninstall\Tekken 8 Combo Overlay` apunta a la carpeta instalada (esto es lo que hoy impide ejecutar la prueba).

Riesgo conocido: la clave `HKCU\…\Uninstall\Tekken 8 Combo Overlay` **ya existe** apuntando a `%TEMP%\t8co-nsis-test-F4118R3` (residuo de la prueba de F4.11.8). Una instalación nueva la sobrescribiría.

---

## 10. Procedimiento de inicio y cierre

**Inicio**
1. Ejecutar `tekken8-combo-overlay-pro.exe` (o el acceso directo).
2. Si ya hay una instancia, la nueva se cierra (instancia única).
3. El overlay aparece sin marco, transparente y siempre visible.
4. Con Tekken 8 abierto, el overlay queda por encima en modo ventana y en pantalla completa sin bordes.

**Cierre**
1. Cerrar desde la interfaz del overlay (o `Alt+F4` sobre su ventana).
2. El proceso termina con código 0 y no deja ventanas secundarias ni procesos huérfanos (verificado en F4.12-A).

**Atajos globales verificados:** F6 (anterior), F7 (siguiente), F8 (click-through), F9 (mostrar/ocultar).

---

## 11. Estado de instalación NSIS (heredado de F4.12, sin cambios)

- El instalador **fue generado** correctamente (`makensis` sin errores) y existe con hash verificado.
- **No se ejecutó.** Su script contiene escrituras en `HKCU` (Uninstall) y borrado del valor `Run` al desinstalar.
- La DLL está **referenciada explícitamente** en el script (línea 687) y el **payload se validó por separado** en layout instalado (EXE + DLL): arranque, Practice, Video, IPC y cierre limpio, 6/6 PASS.
- **La instalación real sigue pendiente de autorización específica** para las escrituras de Registro necesarias.
- No se ha modificado, ofuscado ni rodeado ninguna de estas restricciones.

---

## 12. Clasificación de bloqueos de publicación

### Bloqueos reales (impiden distribuir con garantías)
*Ninguno para preparar y entregar el RC.*

### Condiciones para publicar como versión final
| Elemento | Motivo | Acción requerida |
|---|---|---|
| Ejecución del instalador | Nunca observada; escribe en `HKCU` | Autorización explícita para escrituras de Registro en una clave desechable |
| Firma de código | Sin firmar; SmartScreen advertirá | Certificado de firma (decisión de producto, no técnica) |
| Versión npm desalineada | Metadatos incoherentes con 4.0.0 | Autorización para editar `package.json` + regenerar `version` del lockfile (sin tocar dependencias) |

### Limitaciones conocidas que **no** bloquean un RC
- Pantalla completa exclusiva sin verificar (el modo sin bordes sí está verificado).
- MSI no validado.
- Multi-monitor y otras versiones de Windows sin verificar.
- Un solo monitor y DPI 125 % como único entorno probado.

### Funciones opcionales aplazables
- Autoactualización (stubs en el renderer, sin backend).
- Validación del MSI como canal alternativo.
- Pruebas en hardware/DPI adicionales.

---

## 13. Evidencias y trazabilidad

| Evidencia | Ruta | SHA-256 |
|---|---|---|
| Informe F4.12 | `auditoria_F4_12_validacion_final.md` | `4ED4B6F8312CE2036A98F7D7C58E17B5E85B06A1DF3AF69E2D54E76C9016E5A8` |
| Sidecar F4.12 | `auditoria_F4_12_validacion_final.md.sha256` | `AEFD4FCA311F938B203EECABA75B5E07531D4B052DA2F3DE3F9E978EA497AEC3` |
| Resultados modo ventana | `evidencias_F4_12\resultados-ventana.txt` | `C081FBAB57ADAB433DCF5F9173B2D348730B395B5120185D395009EBAA64EAD5` |
| Resultados sin bordes | `evidencias_F4_12\resultados-sin-bordes.txt` | `EAE9012485C100E539DA7C1EE8D7F639097E849E10F742C2E7D35FF9904A0783` |
| Captura sin bordes (pantalla) | `evidencias_F4_12\sin-bordes-pantalla-sin-bordes.png` | `DA4C05C87B48E294E588F422BDEAD084CE9C37512D5763512C93F35F44754E30` |
| Captura sin bordes (overlay) | `evidencias_F4_12\sin-bordes-overlay-sin-bordes.png` | `F3012E904DD65764D0594EDB4AB4E6F710BE2A1D571E7879D32BAB515542904E` |

Estado Git: 58 entradas en `git status --short` (55 preexistentes + evidencias F4.12 + informe y sidecar F4.12 + este documento y su manifiesto). Sin commits, staging ni cambios de rama.

---

## 14. Dictamen

**`RC PREPARADO CON LIMITACIONES`**

Los artefactos de distribución existen, son coherentes en versión `4.0.0` y tienen hashes verificados. El binario fue validado en runtime sobre Tekken 8 (modo ventana y pantalla completa sin bordes) y el payload del instalador se validó en layout instalado.

Quedan tres limitaciones explícitas: el instalador **no se ha ejecutado** (escrituras de Registro no autorizadas), no hay **firma de código** y los **metadatos npm** siguen en 3.4.0/3.3.1. Ninguna impide preparar el RC; las tres deben resolverse antes de una publicación final.
