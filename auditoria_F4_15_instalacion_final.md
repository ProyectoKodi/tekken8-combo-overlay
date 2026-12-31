# Auditoría F4.15-C — Instalación y desinstalación NSIS controlada

> **Nota R1.1 (2026-12-28):** los hashes `3A904EED…` (NSIS) y `758A1B64…` (EXE) citados abajo son históricos, tal como se registraron en esta fase. El NSIS actual de la candidata 4.0.0 (build 2026-12-26, F7.4.1) es `D59E6C86AE7B3D5E284C776A6E4A1E21E2DCC3BF9B1FF97A969FBE846AB787CD`. Ver `RELEASE_CANDIDATE_4.0.0.md`.

**Proyecto:** Tekken 8 Combo Overlay 4.0.0
**Fecha:** 2026-12-13
**Workspace:** `D:\Tekken8ComboOverlay-4.0.0`
**Rama:** `feat/banner-jugador` — último commit `146c447` (sin commits nuevos)
**Instalador:** `Tekken 8 Combo Overlay_4.0.0_x64-setup.exe` (F4.13)
**Directorio de prueba:** `%TEMP%\t8co-f415-instalado`
**Dictamen:** `VALIDADAS CON LIMITACIONES`

---

## 1. Autorización y alcance

Se ejecutó el ciclo completo **instalar → arrancar → desinstalar** con la autorización expresa del usuario, limitada a:

- Ejecutar el instalador NSIS 4.0.0.
- Sobrescribir y eliminar `HKCU\…\Uninstall\Tekken 8 Combo Overlay`.
- Crear y eliminar `HKCU\Software\tekken8overlay\Tekken 8 Combo Overlay`.
- Crear y eliminar los accesos directos de prueba.
- Instalar/desinstalar en `%TEMP%\t8co-f415-instalado`.

No se modificó ninguna otra clave, instalación ni dato. No se instalaron componentes globales.

---

## 2. Preparación (preflight)

| Comprobación | Resultado |
|---|---|
| Instalador existe | Sí |
| Tamaño | 8.286.694 B |
| SHA-256 | `3A904EED4921FD78E9B4711902C88D040728919EE230446E8320FBE851220C3B` (coincide con F4.13) |
| Instancias de la app en ejecución | 0 |
| `%TEMP%\t8co-f415-instalado` | No existía (aislamiento limpio) |
| Runtime WebView2 | Instalado, `pv=158.0.4370.61` → el instalador **no** necesitó el bootstrapper |

### Estado inicial de las claves autorizadas

`HKCU\…\Uninstall\Tekken 8 Combo Overlay` — existía (residuo F4.11.8) apuntando a `%TEMP%\t8co-nsis-test-F4118R3`, versión 4.0.0.

`HKCU\Software\tekken8overlay\Tekken 8 Combo Overlay` — existía con valor por defecto vacío y ninguna otra propiedad.

### Accesos directos preexistentes

Ya existían dos `.lnk` de la prueba F4.11.8, ambos apuntando a `%TEMP%\t8co-nsis-test-F4118R3\tekken8-combo-overlay-pro.exe`:

- `%APPDATA%\Microsoft\Windows\Start Menu\Programs\Tekken 8 Combo Overlay.lnk` (1.520 B)
- `%Desktop%\Tekken 8 Combo Overlay.lnk` (1.512 B)

Se verificó que eran restos de la serie de pruebas 4.0.0 (no accesos de usuario) y se guardó copia en `%TEMP%\t8co-f415-preflight\shortcuts\` antes de continuar. El instalador los sustituyó y el desinstalador los eliminó; no apuntaban a ninguna instalación de usuario.

### Línea base de salvaguardas

Se registraron hashes SHA-256 (16 primeros dígitos) de los 11 ficheros de `%APPDATA%\tekken8-combo-overlay`, el número de entradas de la instalación Electron 3.4.0 (19), las entradas raíz del proyecto original (13) y los `mtime` de la configuración de Tekken 8 (09:30:19).

---

## 3. Instalación

```
Tekken 8 Combo Overlay_4.0.0_x64-setup.exe /S /D=C:\Users\lucia\AppData\Local\Temp\t8co-f415-instalado
```

| Dato | Valor |
|---|---|
| Código de salida | **0** |
| Duración | 3,0 s |
| Ruta efectiva | `%TEMP%\t8co-f415-instalado` (respetada) |
| Ruta por defecto `%LOCALAPPDATA%\Tekken 8 Combo Overlay` | **No creada** (se usó `/D`) |
| Bootstrapper WebView2 ejecutado | No (runtime ya presente; `pv` sin cambios) |

---

## 4. Contenido instalado y hashes

| Fichero | Bytes | SHA-256 |
|---|---|---|
| `tekken8-combo-overlay-pro.exe` | 16.521.216 | `7ABB19DDE1440B1BCCC5E9F81DB1B3925106E1EDC2D3FFC9B0D634319C62AA7D` |
| `WebView2Loader.dll` | 160.880 | `86545B66CDB0603BC26B626FB9AD610CB6E71F28D468F5EA66DF23B03DDA96D5` |
| `uninstall.exe` | 79.504 | — |

La DLL coincide exactamente con la esperada.

### Desviación del EXE respecto a `target\release` (analizada)

El EXE instalado **no** coincide con el hash publicado del EXE (`758A1B64…037D7F`). Se comparó byte a byte:

- Mismo tamaño (16.521.216 B).
- **Solo 3 bytes distintos**, en el offset 13406104.
- Campo afectado: `BUNDLE_TYPE_VAR_` → `NSS` (instalado) frente a `UNK` (release).
- Prueba de equivalencia: sustituir esos 3 bytes del instalado por los del release produce **exactamente** `758A1B64A33E7DE9A28E4B67F575810AFB05D05C47BA6A623511A2E448037D7F`.

**Causa:** Tauri parchea el EXE con el tipo de bundle. El instalador NSIS se generó a las 09:08:02 y el MSI a las 09:08:11; el EXE de `target\release` fue reetiquetado después (mtime 09:08:21). El instalador embebió la variante NSIS; el release quedó con la etiqueta final. El resto del binario es idéntico y `FileVersion`/`ProductVersion` siguen en 4.0.0.

Conclusión: no es un defecto funcional, pero **no es posible validar el payload del instalador comparándolo con el hash del EXE release**; debe compararse con el hash instalado (`7ABB19DD…C62AA7D`).

---

## 5. Registro tras la instalación

`HKCU\…\Uninstall\Tekken 8 Combo Overlay`:

| Valor | Contenido |
|---|---|
| `DisplayName` | `Tekken 8 Combo Overlay` |
| `DisplayVersion` | **`4.0.0`** |
| `Publisher` | `tekken8overlay` |
| `MainBinaryName` | `tekken8-combo-overlay-pro.exe` |
| `InstallLocation` | `"C:\Users\lucia\AppData\Local\Temp\t8co-f415-instalado"` |
| `UninstallString` | `"…\t8co-f415-instalado\uninstall.exe"` |
| `DisplayIcon` | `"…\t8co-f415-instalado\tekken8-combo-overlay-pro.exe"` |
| `NoModify` / `NoRepair` | `1` / `1` |
| `EstimatedSize` | `16368` |

`HKCU\Software\tekken8overlay\Tekken 8 Combo Overlay` → valor por defecto = `C:\Users\lucia\AppData\Local\Temp\t8co-f415-instalado`.

---

## 6. Accesos directos creados

| Acceso | Destino |
|---|---|
| Menú Inicio → `Tekken 8 Combo Overlay.lnk` | `%TEMP%\t8co-f415-instalado\tekken8-combo-overlay-pro.exe` |
| Escritorio → `Tekken 8 Combo Overlay.lnk` | `%TEMP%\t8co-f415-instalado\tekken8-combo-overlay-pro.exe` |

---

## 7. Arranque aislado

Ejecución con `APPDATA=%TEMP%\t8-f415-run-20261213-093942\appdata`, `WEBVIEW2_USER_DATA_FOLDER=%TEMP%\…\webview2` y CDP en `127.0.0.1:9360`. Sin Tekken 8 abierto.

**14 comprobaciones, 14 PASS, 0 FAIL:**

| # | Comprobación | Resultado |
|---|---|---|
| 1 | Renderer expuesto por CDP | `http://tauri.localhost/` |
| 2 | Ventana principal creada | `hwnd=0x2107B2` |
| 3 | Ventana principal visible | `IsWindowVisible=True` |
| 4 | IPC operativo | 5 acciones devueltas |
| 5 | Renderer cargado | `document.title='Tekken 8 Combo Overlay'` |
| 6 | Practice: ventana creada | target `mode=practice` |
| 7 | Practice: contenido y combo pendiente | `bodyLen=28` |
| 8 | Practice: cierre correcto | sin target tras cerrar |
| 9 | Video: ventana creada | target `mode=video` |
| 10 | Video: iframe cargado | `https://example.com/` |
| 11 | Video: cierre correcto | sin target tras cerrar |
| 12 | IPC vivo tras ventanas secundarias | `getHotkeys` responde |
| 13 | Cierre limpio | `exitCode=0` |
| 14 | Sin procesos huérfanos | 0 tras cerrar |

Sin errores de WebView2 en `stderr`; solo los logs esperados de geometría y zona segura. En el `APPDATA` aislado solo se creó `user-prefs.json` (514 B). Evidencias: `%TEMP%\t8-f415-run-20261213-093942\resultados.txt`.

---

## 8. Desinstalación

```
%TEMP%\t8co-f415-instalado\uninstall.exe /S
```

| Comprobación | Resultado |
|---|---|
| Código de salida | **0** |
| Duración | 2,1 s |
| Carpeta de instalación | **Eliminada** |
| `HKCU\…\Uninstall\Tekken 8 Combo Overlay` | **Eliminada** |
| Acceso del Menú Inicio | **Eliminado** |
| Acceso del escritorio | **Eliminado** |
| Procesos activos | 0 |
| Casilla «delete app data» | No marcada (modo silencioso); no se borró ningún dato |

`HKCU\Software\tekken8overlay\Tekken 8 Combo Overlay` sigue existiendo con valor por defecto vacío: **idéntico a su estado inicial** (existía antes de la prueba). No es un residuo nuevo.

---

## 9. Verificación de salvaguardas

| Salvaguarda | Estado | Evidencia |
|---|---|---|
| `%APPDATA%\tekken8-combo-overlay` | **Intacto** | 11 ficheros; hashes SHA-256 idénticos a la línea base |
| Instalación Electron 3.4.0 | **Intacta** | 19 entradas; clave `edace638…` con versión 3.4.0 |
| Proyecto original `D:\Tekken8ComboOverlay` | **Intacto** | Existe; 13 entradas raíz |
| Configuración de Tekken 8 | **Intacta** | `mtime` de `Saved\Config\Windows\*.ini` = 09:30:19, anterior a la prueba |
| Otras claves de Registro | **Sin cambios** | `Run` sin valores Tekken; única clave de desinstalación restante es la 3.4.0 |
| Otros accesos directos | **Intactos** | `Desktop\TEKKEN 8.url` presente; sin restos de la app |
| Perfil WebView2 real | **Intacto** | `EBWebView` mtime 08:23:45, sin cambios |
| Residuo F4.11.8 (`t8co-nsis-test-F4118R3`) | **Intacto** | Existe con sus 2 archivos |
| Runtime WebView2 | **Sin cambios** | `pv=158.0.4370.61` antes y después |

---

## 10. Incidencias y limitaciones

1. **Hash del EXE instalado ≠ hash del EXE release.** Diferencia de 3 bytes en el campo `BUNDLE_TYPE_VAR_`, explicada y probada en el apartado 4. El binario es funcionalmente idéntico; afecta solo a cómo se verifica el payload.
2. **Accesos directos preexistentes de F4.11.8** sustituidos y eliminados por el ciclo. Eran restos de prueba de la misma app, no accesos de usuario. Copias en `%TEMP%\t8co-f415-preflight\shortcuts\`.
3. **Clave del fabricante** no desaparece del todo: queda con default vacío, igual que antes de la prueba.
4. **Opción «delete app data»** no ejercitada (no se marcó, por diseño, para no borrar nada). Su comportamiento sigue sin validar.
5. **Valor de autoarranque huérfano** detectado en F4.15 (app usa `Tekken8ComboOverlayPro`, desinstalador borra `Tekken 8 Combo Overlay`): no se probó porque no se activó el autoarranque. Sigue pendiente para F4.16.

---

## 11. Estado final y limpieza

- `%TEMP%\t8co-f415-instalado`: eliminado.
- Clave de desinstalación 4.0.0: eliminada.
- Accesos directos de la app: eliminados.
- Sin procesos de la aplicación.
- Se conservan como evidencia: `%TEMP%\t8-f415-run-20261213-093942\` (resultados y logs) y `%TEMP%\t8co-f415-preflight\shortcuts\` (copias de los `.lnk` antiguos).
- No se borró ningún residuo previo (`t8co-nsis-test-F4118R3*`).

---

## 12. Dictamen

**`VALIDADAS CON LIMITACIONES`**

Instalación, arranque y desinstalación funcionan de principio a fin (exit 0 en ambos procesos, 14/14 PASS en runtime, limpieza completa de carpeta, clave y accesos directos) sin afectar datos, instalaciones ni configuraciones ajenas.

Las limitaciones son documentales y no bloquean la distribución: el hash del EXE instalado difiere del release en 3 bytes de metadatos de bundle, y la casilla de borrado de datos y el autoarranque quedan sin ejercitar.

---

## 13. Integridad de este informe

- Tamaño total del archivo: `10713` bytes.
- SHA-256 del cuerpo normativo (secciones 1-12, previo a esta sección): `9E76CFD086E99DC6B87BDE1ADE291C7E6E8D32670051067419A595B89EB9ECD6`.
- SHA-256 del archivo completo entregado: se informa en el mensaje de entrega.
