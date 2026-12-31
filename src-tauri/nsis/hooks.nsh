; ---------------------------------------------------------------------------
; Hooks NSIS de Tekken 8 Combo Overlay (F4.16).
;
; Contrato de autoarranque:
;   - La aplicacion escribe el valor "Tekken8ComboOverlayPro" en
;     HKCU\Software\Microsoft\Windows\CurrentVersion\Run
;     (src/commands.rs: AUTORUN_KEY / AUTORUN_VALUE).
;   - La plantilla base de Tauri elimina "${PRODUCTNAME}", es decir
;     "Tekken 8 Combo Overlay", que no es el nombre con el que la aplicacion
;     registra el autoarranque.
;   - Este hook elimina exactamente el valor que escribe la aplicacion, y solo
;     ese, de modo que el desinstalador no deja entradas huerfanas.
;
; Los nombres deben coincidir con las constantes de src/commands.rs. El test
; `f416_hook_nsis_elimina_el_valor_de_autoarranque_de_la_app` falla si divergen.
;
; Se incluye mediante `bundle > windows > nsis > installerHooks` de
; tauri.conf.json, antes de que la plantilla defina ${PRODUCTNAME}.
; ---------------------------------------------------------------------------

!define TEKKEN_AUTORUN_KEY "Software\Microsoft\Windows\CurrentVersion\Run"
!define TEKKEN_AUTORUN_VALUE "Tekken8ComboOverlayPro"

; Se ejecuta dentro de `Section Uninstall`, tras eliminar archivos, claves y
; accesos directos, y antes de cerrar el desinstalador.
!macro NSIS_HOOK_POSTUNINSTALL
  ; Igual que la plantilla base: en una actualizacion se conserva el autoarranque.
  ${If} $UpdateMode <> 1
    DeleteRegValue HKCU "${TEKKEN_AUTORUN_KEY}" "${TEKKEN_AUTORUN_VALUE}"
  ${EndIf}

  ; V3.2: borrado completo solo si el usuario marco "Delete app data".
  ; La plantilla ya elimina %APPDATA%\<bundle-id> y
  ; %LOCALAPPDATA%\<bundle-id> en esa misma condicion, pero los datos JSON
  ; reales de la app viven en %APPDATA%\tekken8-combo-overlay
  ; (storage::data_dir en Rust reutiliza la carpeta de Electron), asi que
  ; esta tercera ruta solo debe limpiarse en ese mismo caso.
  ${If} $DeleteAppDataCheckboxState = 1
  ${AndIf} $UpdateMode <> 1
    RmDir /r "$APPDATA\tekken8-combo-overlay"
  ${EndIf}
!macroend
