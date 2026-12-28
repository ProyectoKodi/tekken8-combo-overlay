# Auditoría F4.14 — Corrección de metadatos de versión 4.0.0

> **Nota R1.1 (2026-12-28):** los hashes `3A904EED…` (NSIS) y `758A1B64…` (EXE) citados abajo son históricos, tal como se registraron en esta fase. Los artefactos actuales de la candidata 4.0.0 (build 2026-12-26, F7.4.1) son NSIS `D59E6C86AE7B3D5E284C776A6E4A1E21E2DCC3BF9B1FF97A969FBE846AB787CD` y EXE `A3CD70DE812BEC7EA3752EF97AEB71CC451F1630DB4B73FDB1E7D43B4BA053AA`. Ver `RELEASE_CANDIDATE_4.0.0.md`.

**Proyecto:** Tekken 8 Combo Overlay 4.0.0
**Fecha:** 2026-12-13
**Workspace:** `D:\Tekken8ComboOverlay-4.0.0`
**Rama:** `feat/banner-jugador` — último commit `146c447` (sin commits nuevos)
**Autorización:** modificar exclusivamente `package.json` y `package-lock.json`
**Dictamen:** `COMPLETADA`

---

## 1. Estado Git inicial

| Dato | Valor |
|---|---|
| Rama | `feat/banner-jugador` |
| Último commit | `146c447 chore: prepare 4.0.0 migration workspace` |
| Entradas en `git status --short` | 60 (19 no: 18 modificados + 42 sin seguimiento) |
| Estado de `package.json` | ` M` — ya estaba modificado antes de esta fase (migración) |
| Estado de `package-lock.json` | Limpio — idéntico a HEAD (blob `050f6ed`) |

---

## 2. Valores originales

| Archivo | Campo | Valor previo | Bytes | SHA-256 previo |
|---|---|---|---|---|
| `package.json` | `version` (línea 3) | `3.4.0` | 1.909 | `9B808171328E47F5CABDD8A0E1ED5022FB6A2ECB8A96EBF5035C2EECB83D849F` |
| `package-lock.json` | `version` raíz (línea 3) | `3.3.1` | 291.978 | `6467F3773036F40718498509D38950EB44A422EBEA3D6C0D6202B718129FAA6D` |
| `package-lock.json` | `packages[""].version` (línea 9) | `3.3.1` | — | — |

Apariciones de esos dígitos en el lockfile y su naturaleza (comprobadas antes de editar):

| Línea | Valor | Contexto | ¿Metadato raíz? |
|---|---|---|---|
| 3 | `3.3.1` | `version` raíz del lockfile | **Sí — modificado** |
| 9 | `3.3.1` | `packages[""].version` | **Sí — modificado** |
| 4.922 | `3.3.1` | `node_modules/foreground-child` | No — dependencia |
| 7.611 | `3.4.0` | `node_modules/temp-file` | No — dependencia |
| 7.660 | `3.3.1` | `node_modules/thenify` | No — dependencia |

---

## 3. Cambios aplicados

Se realizaron exactamente **3 sustituciones de cadena**, todas de metadatos de versión y de igual longitud (`3.3.1`/`3.4.0` → `4.0.0`):

| Archivo | Línea | Antes | Después |
|---|---|---|---|
| `package.json` | 3 | `"version": "3.4.0",` | `"version": "4.0.0",` |
| `package-lock.json` | 3 | `"version": "3.3.1",` | `"version": "4.0.0",` |
| `package-lock.json` | 9 | `"version": "3.3.1",` | `"version": "4.0.0",` |

No se ejecutó `npm install`, `npm update` ni regeneración del lockfile. No se tocaron scripts, dependencias, configuración, código ni otros manifiestos. No se reconstruyó ningún artefacto.

---

## 4. Valores resultantes

| Archivo | Campo | Valor nuevo | Bytes | SHA-256 nuevo |
|---|---|---|---|---|
| `package.json` | `version` | `4.0.0` | 1.909 | `500B1062378771479620ADAE1707006F8533D1276DD25807029255B1FABB9C74` |
| `package-lock.json` | `version` raíz | `4.0.0` | 291.978 | `DA33DCC06E4EA617C0B32CF1B0943CA058BD66E1AA10C803B364564479788ADA` |
| `package-lock.json` | `packages[""].version` | `4.0.0` | — | — |

Validación de sintaxis con `node` sobre los dos archivos: ambos se parsean correctamente. `lockfileVersion` sigue siendo `3` y el número de entradas de `packages` sigue siendo `592`.

---

## 5. Integridad de dependencias

**Prueba byte a byte.** Se reconstruyó el contenido previo de cada archivo revirtiendo únicamente las sustituciones anteriores y se recalculó su SHA-256:

| Archivo | SHA-256 reconstruido | SHA-256 inicial | Coincide |
|---|---|---|---|
| `package.json` | `9B808171…B83D849F` | `9B808171…B83D849F` | **Sí** |
| `package-lock.json` | `6467F377…29FAA6D` | `6467F377…29FAA6D` | **Sí** |

Esto demuestra que el contenido actual es **exactamente** el contenido previo más los tres cambios de versión, sin ninguna otra diferencia de bytes (tampoco de saltos de línea).

**Inventario de dependencias.** Se extrajeron las 591 entradas con `version` de `packages` y se calculó una huella del conjunto ordenado:

- Entradas con versión: **591**
- Huella del inventario: `2722DAA52076333594E8F735EFCDD5323082C1AD4F986EE3697C97C91A8A85E8`
- Dependencias que usaban `3.3.1`/`3.4.0` y siguen intactas: `node_modules/foreground-child@3.3.1`, `node_modules/temp-file@3.4.0`, `node_modules/thenify@3.3.1`

Ninguna dependencia cambió de versión ni de `resolved`/`integrity` (garantizado por la igualdad byte a byte del apartado anterior).

---

## 6. Comparación Git inicial / final

| Momento | Entradas `status --short` | Modificados | Sin seguimiento |
|---|---|---|---|
| Inicial | 60 | 18 | 42 |
| Final | 61 | 19 | 42 |

Único cambio de estado: `package-lock.json` pasa de limpio a ` M`. El incremento de 60 → 61 es exactamente esa entrada.

`git diff --numstat -- package-lock.json` → **`2 2`** (dos líneas sustituidas, ninguna añadida ni eliminada de más):

```diff
@@ -2,3 +2,3 @@
   "name": "tekken8-combo-overlay",
-  "version": "3.3.1",
+  "version": "4.0.0",
   "lockfileVersion": 3,
@@ -8,3 +8,3 @@
       "name": "tekken8-combo-overlay",
-      "version": "3.3.1",
+      "version": "4.0.0",
       "dependencies": {
```

En `package.json` el diff frente a HEAD incluye además los cambios preexistentes de la migración (ya presentes antes de esta fase); la prueba de integridad del apartado 5 acota lo modificado en F4.14 a la única línea de versión.

**Artefactos no reconstruidos** (hashes idénticos a F4.13):

| Artefacto | SHA-256 | Estado |
|---|---|---|
| NSIS setup | `3A904EED…1220C3B` | Sin cambios |
| EXE release | `758A1B64…037D7F` | Sin cambios |
| `WebView2Loader.dll` | `86545B66…DDA96D5` | Sin cambios |

---

## 7. Archivos modificados por esta fase

1. `D:\Tekken8ComboOverlay-4.0.0\package.json` — campo `version`.
2. `D:\Tekken8ComboOverlay-4.0.0\package-lock.json` — `version` raíz y `packages[""].version`.

Son los dos únicos archivos autorizados. No se modificó ningún tercer archivo del workspace: el listado de archivos con fecha de modificación de la fase solo contiene esos dos (el resto son artefactos y documentos de fases anteriores). No se alteró APPDATA, ni el Registro, ni el proyecto original `D:\Tekken8ComboOverlay`.

---

## 8. Integridad de este informe

- Tamaño total del archivo: `06757` bytes.
- SHA-256 del cuerpo normativo (secciones 1-7, previo a esta sección): `170F7756AAA60C9C93727DE54CC9F9FE69A7E8430DDE44B087BE5B70F9CA469C`.
- SHA-256 del archivo completo entregado: se informa en el mensaje de entrega, ya que insertarlo aquí invalidaría el propio hash.

---

## 9. Conclusión

Los metadatos npm declaran ahora `4.0.0` en `package.json` y en los dos campos raíz de `package-lock.json`, en coherencia con `tauri.conf.json`, `Cargo.toml` y los recursos de los binarios (`FileVersion`/`ProductVersion` = 4.0.0).

La corrección se limita a tres cadenas de versión, verificada byte a byte, sin cambios en dependencias, scripts, código ni artefactos.

**Dictamen: `COMPLETADA`**
