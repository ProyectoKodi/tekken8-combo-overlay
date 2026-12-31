/// Comandos Tauri — implementación incremental de la migración Electron → Tauri v2.
/// Tandas: H01, H02, H04, H08 (F4.5); H14, H15, H29, H30, H31 (F4.5.3.1);
/// IPC 14, 16, 17, 18, 47 (F4.5.4.1). Docs: contrato-ipc-tauri-v2-4.0.0.md.
///
/// Toda la persistencia se delega en [`crate::storage`], que centraliza la ruta
/// compatible con Electron, la lectura con errores explícitos y la escritura
/// atómica bajo un bloqueo global.

use std::collections::{HashMap, HashSet};
use std::path::Path;
use std::sync::atomic::{AtomicBool, Ordering};

use serde::Serialize;
use serde_json::Value;

use crate::combos;
use crate::discord;
use crate::hotkeys::{self, HotkeyError};
use crate::http_client;
use crate::models::{
    Combo, FetchResult, NewCharactersFound, PracticeCombo, SyncProgress, UserPrefs, UserPrefsDto,
};
use crate::practice::{self, PracticePositionResult, PracticeState, PracticeStatsView};
use crate::storage;
use crate::video;
use tauri::{Emitter, Manager};

// ---------------------------------------------------------------------------
// DTO de contrato (F4.11.1)
// ---------------------------------------------------------------------------

/// Progreso de maestría de un personaje: combos aprendidos sobre el total
/// disponible en la caché válida. Sustituye al placeholder que devolvía un
/// único struct global incompatible con `Record<string,{learned,total}>`.
#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct MasteryEntry {
    pub learned: usize,
    pub total: usize,
}

/// Resultado de la búsqueda global: personaje + combo completo.
#[derive(Debug, Clone, Serialize)]
pub struct GlobalComboResult {
    pub character: String,
    pub combo: Combo,
}

/// Respuesta de `set_hotkey`, compatible con `{ ok, error? }` del renderer.
#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct SetHotkeyResult {
    pub ok: bool,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub error: Option<String>,
}

impl SetHotkeyResult {
    fn ok() -> Self {
        Self {
            ok: true,
            error: None,
        }
    }

    fn failed(code: impl Into<String>) -> Self {
        Self {
            ok: false,
            error: Some(code.into()),
        }
    }
}

// ---------------------------------------------------------------------------
/// Protección de una única sincronización global en curso.
static SYNC_RUNNING: AtomicBool = AtomicBool::new(false);
/// Límite máximo de seguridad para la paginación completa (F4.6.10).
/// Inspección real de la fuente: la última página observada fue la 230
/// (`?&page=300` devuelve la ventana 227-230 sin `rel="next"`). 250 deja
/// margen y mantiene un tope frente a bucles desbocados.
const MAX_SYNC_PAGES: usize = 250;

struct SyncGuard;

impl SyncGuard {
    fn try_acquire() -> Option<Self> {
        SYNC_RUNNING
            .compare_exchange(false, true, Ordering::AcqRel, Ordering::Acquire)
            .ok()
            .map(|_| SyncGuard)
    }
}

impl Drop for SyncGuard {
    fn drop(&mut self) {
        SYNC_RUNNING.store(false, Ordering::Release);
    }
}

pub(crate) fn sync_in_progress() -> bool {
    SYNC_RUNNING.load(Ordering::Acquire)
}

/// Estado final derivado de resultados reales. `synced` exige datos, sin
/// truncamiento y sin errores; cualquier condición adversa degrada a `stale`.
pub(crate) fn final_sync_state(
    total: usize,
    truncated: bool,
    failed: &[String],
) -> combos::LibraryState {
    if total == 0 || truncated || !failed.is_empty() {
        combos::LibraryState::Stale
    } else {
        combos::LibraryState::Synced
    }
}

/// Resultado de `syncAllCharacters`, con datos reales.
#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct SyncResult {
    pub state: combos::LibraryState,
    pub total: usize,
    pub nuevos: usize,
    pub failed: Vec<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub already_running: Option<bool>,
    pub pages: usize,
    pub characters: usize,
    /// `true` cuando existen más páginas pero se alcanzó el límite de seguridad.
    pub truncated: bool,
}

fn store_dir() -> Result<std::path::PathBuf, String> {
    storage::data_dir().map_err(|err| err.to_string())
}

/// Límites de opacidad del overlay. Coinciden con el handler O05 del proyecto
/// Electron original (`Math.max(0.1, Math.min(1, opacity))`).
const OPACITY_MIN: f64 = 0.1;
const OPACITY_MAX: f64 = 1.0;

fn clamp_opacity(value: f64) -> Result<f64, String> {
    if !value.is_finite() {
        return Err("el valor de opacidad debe ser un número finito".to_string());
    }
    Ok(value.clamp(OPACITY_MIN, OPACITY_MAX))
}

fn validate_ui_scale(value: f64) -> Result<f64, String> {
    if !value.is_finite() || value <= 0.0 {
        return Err("la escala UI debe ser un número finito y positivo".to_string());
    }
    if value < 0.9 || value > 1.25 {
        return Err("la escala UI debe estar entre 0.9 y 1.25".to_string());
    }
    Ok(value)
}

/// --- Comandos de favoritos ---

/// H01 — get-favorites. Devuelve `string[]` (nunca el objeto interno).
#[tauri::command]
pub fn get_favorites() -> Result<Vec<String>, String> {
    let dir = store_dir()?;
    storage::load_favorites(&dir).map_err(|err| err.to_string())
}

/// H02 — toggle-favorite. `true` si el id quedó marcado, `false` si se quitó.
#[tauri::command]
pub fn toggle_favorite(id: String) -> Result<bool, String> {
    let dir = store_dir()?;
    storage::toggle_favorite_in(&dir, &id).map_err(|err| err.to_string())
}

/// --- Comandos de learned combos ---

/// H04 — toggle-learned. Alterna el id dentro de `combo-extras.json`
/// (`learnedCombos`), preservando el resto de claves.
#[tauri::command]
pub fn toggle_learned(id: String) -> Result<bool, String> {
    let dir = store_dir()?;
    storage::toggle_learned_in(&dir, &id).map_err(|err| err.to_string())
}

/// H08 — get-user-prefs. Devuelve las preferencias con nombres camelCase.
#[tauri::command]
pub fn get_user_prefs() -> Result<UserPrefs, String> {
    let dir = store_dir()?;
    storage::load_user_prefs(&dir).map_err(|err| err.to_string())
}

/// F4.6.3 — set-user-pref. Actualiza una única preferencia validada y la
/// persiste sin sobrescribir las demás. Rechaza claves y valores no admitidos.
#[tauri::command]
pub fn set_user_pref(key: String, value: serde_json::Value) -> Result<bool, String> {
    let dir = store_dir()?;
    storage::set_user_pref_in(&dir, &key, value).map_err(|err| err.to_string())?;
    Ok(true)
}

/// F4.6.3 — get-learned-combos. Devuelve `learnedCombos` de
/// `combo-extras.json` sin modificarlo. Un archivo inexistente equivale a una
/// lista vacía; un archivo corrupto o con estructura incompatible es un error.
#[tauri::command]
pub fn get_learned_combos() -> Result<Vec<String>, String> {
    let dir = store_dir()?;
    storage::load_learned(&dir).map_err(|err| err.to_string())
}

/// --- Comandos de biblioteca y combos ---

/// F4.6.8 — fetch-combos. Devuelve la biblioteca ya cacheada para un personaje.
/// Si no hay caché válida, devuelve error: nunca fabrica una lista vacía.
///
/// M1-A: al abrir un personaje se consumen sus novedades pendientes
/// (`pendingNews[personaje]` → 0 y `newHashes[personaje]` → eliminado), igual
/// que hacía el `fetch-combos` de Electron. Los combos cuyas huellas estaban en
/// `newHashes` se marcan con `isNew` para el badge NUEVO y el conteo se devuelve
/// en `nuevos` para el aviso de un solo uso.
///
/// M1-A: también se hidratan las `customNote` desde `combo-extras.json` para que
/// el renderer las muestre inmediatamente sin necesidad de una búsqueda global
/// posterior.
#[tauri::command]
pub fn fetch_combos(character: String) -> Result<FetchResult, String> {
    let dir = store_dir()?;
    let cached = combos::load_cached_library(&dir, &character)
        .map_err(|err| err.to_string())?
        .ok_or_else(|| {
            format!("No hay caché válida para \"{character}\". Ejecuta una sincronización para descargar la biblioteca.")
        })?;

    // Consumo de novedades: si el archivo está corrupto no se bloquea la
    // lectura de la biblioteca, pero el fallo queda registrado.
    let (pending_count, new_ids) = match storage::consume_pending_news_in(&dir, &character) {
        Ok(result) => result,
        Err(err) => {
            eprintln!("[fetch_combos] no se pudieron consumir las novedades: {err}");
            (0, Vec::new())
        }
    };

    let mut combos_out = cached.combos;
    let mut marcados: u64 = 0;
    if !new_ids.is_empty() {
        let nuevas: HashSet<String> = new_ids.into_iter().collect();
        for combo in combos_out.iter_mut() {
            if nuevas.contains(&combos::combo_fingerprint(combo)) {
                combo.is_new = true;
                marcados += 1;
            }
        }
    }

    // M1-A: hidratación de customNote desde combo-extras.json.
    // Se carga el objeto customNotes y se inyecta en los combos que tengan
    // el mismo id, de modo que el renderer pueda mostrarlas sin otra llamada.
    let notes = storage::load_custom_notes(&dir).ok().unwrap_or_default();
    for combo in combos_out.iter_mut() {
        if let Some(note) = notes.get(&combo.id) {
            combo.custom_note = Some(note.clone());
        }
    }

    let nuevos = pending_count.max(marcados);
    Ok(FetchResult {
        combos: combos_out,
        from_cache: true,
        fetched_at: cached.fetched_at,
        nuevos: if nuevos > 0 { Some(nuevos as i64) } else { None },
    })
}

/// F4.6.8 — estado de la biblioteca para un personaje.
#[tauri::command]
pub fn get_library_status(character: String) -> Result<combos::LibraryState, String> {
    if sync_in_progress() {
        return Ok(combos::LibraryState::Syncing);
    }
    let dir = store_dir()?;
    combos::library_state(&dir, &character).map_err(|err| err.to_string())
}

/// F4.6.8 — antigüedad de cada entrada de caché.
#[tauri::command]
pub fn get_cache_freshness() -> Result<HashMap<String, u64>, String> {
    let dir = store_dir()?;
    combos::cache_freshness(&dir).map_err(|err| err.to_string())
}

/// F4.6.8.1 — sincronización real con la fuente externa.
///
/// Descarga las páginas disponibles, reutiliza el parser y la caché existentes
/// y solo escribe entradas validadas. Si hay otra sincronización en curso se
/// devuelve un resultado explícito sin lanzar una segunda descarga.
///
/// Emite eventos Tauri durante la sincronización (F4.7.6/F4.7.6.1):
/// - `sync-in-progress` (sin payload) al iniciar, **después de adquirir el guard**
/// - `sync-progress` con `{done, total, current}` por cada página procesada
/// - `new-characters-found` con `{names}` al detectar personajes **nuevos respecto a la caché existente**
#[tauri::command]
pub async fn sync_all_characters(app: tauri::AppHandle) -> Result<SyncResult, String> {
    // 1. Intentar adquirir el guard PRIMERO
    let _guard = match SyncGuard::try_acquire() {
        Some(guard) => guard,
        None => {
            // No emitir sync-in-progress si ya hay otra sincronización en curso
            return Ok(SyncResult {
                state: combos::LibraryState::Syncing,
                total: 0,
                nuevos: 0,
                failed: Vec::new(),
                already_running: Some(true),
                pages: 0,
                characters: 0,
                truncated: false,
            });
        }
    };

    // 2. Emitir evento de inicio SOLO después de adquirir el guard
    let _ = app.emit("sync-in-progress", ());

    let dir = store_dir()?;

    // 3. Obtener personajes y huellas ya existentes en la caché ANTES de iniciar
    // la descarga. Distinguir entre: caché vacía legítima (Ok vacío), caché con
    // datos (Ok con datos), error (Err).
    // M1-A: las huellas previas permiten separar combos realmente nuevos de los
    // que ya estaban en la caché, en lugar de contar todo el catálogo como nuevo.
    let (existing_characters, previous_fingerprints): (
        Option<HashSet<String>>,
        Option<HashMap<String, HashSet<String>>>,
    ) = match combos::load_all_cached_combos(&dir) {
        Ok(cache) => {
            let characters = cache.keys().cloned().collect();
            let fingerprints = cache
                .iter()
                .map(|(name, list)| {
                    (
                        name.clone(),
                        list.iter().map(combos::combo_fingerprint).collect(),
                    )
                })
                .collect();
            (Some(characters), Some(fingerprints))
        }
        Err(err) => {
            // Error al consultar la caché: desactivar detección de nuevos y el
            // registro de novedades (mejor no avisar que avisar de todo).
            eprintln!("[sync] caché previa ilegible, se omite el aviso de novedades: {err}");
            (None, None)
        }
    };
    let mut url = combos::SOURCE_URL.to_string();
    let mut visited: HashSet<String> = HashSet::new();
    let mut seen_bodies: HashSet<String> = HashSet::new();
    let mut grouped: HashMap<String, Vec<Combo>> = HashMap::new();
    let mut pages = 0usize;
    let mut cycle_detected = false;
    let mut failed: Vec<String> = Vec::new();
    let mut last_body = String::new();
    let mut last_url = url.clone();
    // Rastreador de personajes nuevos detectados en esta sincronización (para evitar duplicados entre páginas)
    let mut newly_detected_in_this_sync: HashSet<String> = HashSet::new();

    // Fase 1: descargar y validar TODAS las páginas antes de tocar la caché.
    while pages < MAX_SYNC_PAGES {
        if !visited.insert(url.clone()) {
            cycle_detected = true;
            failed.push("pagination_cycle: URL repetida".to_string());
            break;
        }

        let outcome =
            http_client::fetch_text_with_retry(&url, combos::SOURCE_HOST, None, None).await?;

        let page = match outcome {
            http_client::FetchOutcome::Downloaded(page) => page,
            http_client::FetchOutcome::NotModified { url } => {
                last_url = url;
                failed.push("not_modified_unexpected".to_string());
                break;
            }
        };

        if !seen_bodies.insert(combos::hash_string(&page.body)) {
            cycle_detected = true;
            failed.push("pagination_cycle: página repetida".to_string());
            break;
        }

        let parsed = combos::parse_all_combos_from_html(&page.body)
            .map_err(|err| format!("HTML_PARSE_FAILED: {err}"))?;
        if parsed.is_empty() && pages == 0 {
            return Err("HTML_UNRECOGNIZED: la página no contiene combos reconocibles".to_string());
        }

        // Detectar personajes nuevos: comparar con la caché existente ANTES de la sync
        // Si existing_characters es None (error de consulta), desactivar detección
        let mut new_chars_this_page: Vec<String> = Vec::new();
        if let Some(ref existing) = existing_characters {
            for combo in &parsed {
                let char_name = combo.character.clone();
                // Solo anunciar si:
                // 1. No existía en la caché previa
                // 2. No se ha anunciado ya en esta sincronización
                if !existing.contains(&char_name)
                    && newly_detected_in_this_sync.insert(char_name.clone())
                {
                    new_chars_this_page.push(char_name);
                }
            }
        }
        // Si existing_characters es None, new_chars_this_page queda vacío y no se emite evento
        if !new_chars_this_page.is_empty() {
            let _ = app.emit(
                "new-characters-found",
                NewCharactersFound {
                    names: new_chars_this_page,
                },
            );
        }

        for combo in parsed {
            grouped
                .entry(combo.character.clone())
                .or_default()
                .push(combo);
        }
        pages += 1;
        last_body = page.body.clone();
        last_url = page.url.clone();

        // Emitir progreso de sincronización
        let _ = app.emit(
            "sync-progress",
            SyncProgress {
                done: pages as i64,
                total: MAX_SYNC_PAGES as i64,
                current: Some(page.url.clone()),
            },
        );

        let next = match combos::next_page_url(&page.body, &page.url) {
            Some(next) => next,
            None => break,
        };
        if visited.contains(&next) {
            cycle_detected = true;
            failed.push("pagination_cycle: enlace siguiente repetido".to_string());
            break;
        }
        url = next;
    }

    // El guard permanece vivo hasta el final de la función: RAII lo libera
    // al salir de sync_all_characters, cubriendo también consolidación y caché.
    let limit_reached =
        pages >= MAX_SYNC_PAGES && combos::next_page_url(&last_body, &last_url).is_some();
    let truncated = cycle_detected || limit_reached;
    if limit_reached {
        failed.push(format!("page_limit_reached: {MAX_SYNC_PAGES} páginas"));
    }

    // Fase 2: consolidar y deduplicar en memoria, sin escribir todavía.
    let fetched_at = combos::now_ms();
    let mut updates: HashMap<String, (Vec<Combo>, u64)> = HashMap::new();
    let mut total = 0usize;
    for (character, list) in grouped {
        let combos_for_character = combos::dedupe_by_id(list);
        total += combos_for_character.len();
        if !combos_for_character.is_empty() {
            updates.insert(character, (combos_for_character, fetched_at));
        }
    }

    // Fase 3: una sola escritura atómica; si falla, la caché anterior sigue válida.
    let characters = updates.len();
    if !updates.is_empty() {
        if let Err(err) = combos::replace_cache_entries(&dir, &updates) {
            return Err(format!("PERSISTENCE_FAILED: {err}"));
        }
    }

    // Fase 4 (M1-A): registrar las novedades reales comparando huellas de
    // contenido con la caché anterior. Una repetición del mismo combo no cuenta
    // como novedad; sin caché previa legible no se registra nada (mejor no
    // avisar que avisar de todo el catálogo).
    let mut nuevos = 0usize;
    if let Some(previous) = previous_fingerprints {
        let entries: Vec<(String, Vec<String>)> = updates
            .iter()
            .map(|(character, (list, _))| {
                let empty = HashSet::new();
                let previas = previous.get(character).unwrap_or(&empty);
                (character.clone(), combos::new_fingerprints(previas, list))
            })
            .collect();
        nuevos = entries.iter().map(|(_, ids)| ids.len()).sum();
        if let Err(err) = storage::record_pending_news_batch_in(&dir, &entries) {
            // El aviso es secundario: la caché ya está escrita y es válida.
            eprintln!("[sync] no se pudieron registrar las novedades: {err}");
            failed.push(format!("pending_news_failed: {err}"));
        }
    }

    let state = final_sync_state(total, truncated, &failed);

    Ok(SyncResult {
        state,
        total,
        nuevos,
        failed,
        already_running: None,
        pages,
        characters,
        truncated,
    })
}

/// H14 — clearCache. Limpia la caché de combos.
///
/// - `character: Option<String>`: `Some("Jin")` borra solo ese personaje;
///   `None` borra todo el caché (`combos` object en `combo-cache.json`).
/// Delegado a `combos::clear_cached_combos` (escritura atómica + bloqueo global).
#[tauri::command]
pub fn clear_cache(character: Option<String>) -> Result<bool, String> {
    let dir = store_dir()?;
    combos::clear_cached_combos(&dir, character.as_deref()).map_err(|e| e.to_string())?;
    Ok(true)
}

/// Progreso de la recarga de un personaje: una emisión por página descargada.
#[derive(Clone, Serialize)]
#[serde(rename_all = "camelCase")]
struct ComboRefreshProgress {
    character: String,
    page: usize,
    max_pages: usize,
}

/// Descarga solo los combos de un personaje (`/combos-{slug}/`) y reemplaza su caché.
/// No toca a los demás personajes. Si la web no devuelve combos, la caché anterior se conserva.
#[tauri::command]
pub async fn refresh_character_combos(app: tauri::AppHandle, character: String, slug: String) -> Result<usize, String> {
    let character = character.trim().to_string();
    if character.is_empty() {
        return Err("el personaje no puede estar vacío".to_string());
    }
    let dir = store_dir()?;

    let mut url = combos::character_combos_url(&slug)?;
    let mut visited: HashSet<String> = HashSet::new();
    let mut collected: Vec<Combo> = Vec::new();
    let mut pages = 0usize;
    while pages < combos::CHARACTER_MAX_PAGES && visited.insert(url.clone()) {
        let page = match http_client::fetch_text_with_retry(&url, combos::SOURCE_HOST, None, None)
            .await?
        {
            http_client::FetchOutcome::Downloaded(page) => page,
            http_client::FetchOutcome::NotModified { .. } => {
                return Err("NOT_MODIFIED_UNEXPECTED".to_string())
            }
        };
        collected.extend(combos::parse_combos_from_html(&page.body, &character)?);
        pages += 1;
        let _ = app.emit(
            "combos-progress",
            ComboRefreshProgress { character: character.clone(), page: pages, max_pages: combos::CHARACTER_MAX_PAGES },
        );
        match combos::next_page_url(&page.body, &page.url) {
            Some(next) => url = next,
            None => break,
        }
    }

    let collected = combos::dedupe_by_id(collected);
    if collected.is_empty() {
        return Err(format!("La web no devolvió combos para {character}; se mantiene la caché anterior."));
    }

    // Novedades reales frente a la caché previa de este personaje (mismo criterio que la sincronización).
    let previous: HashSet<String> = combos::load_all_cached_combos(&dir)
        .ok()
        .and_then(|mut all| all.remove(&character))
        .unwrap_or_default()
        .iter()
        .map(combos::combo_fingerprint)
        .collect();
    let nuevas = combos::new_fingerprints(&previous, &collected);
    let count = collected.len();
    let mut updates: HashMap<String, (Vec<Combo>, u64)> = HashMap::new();
    updates.insert(character.clone(), (collected, combos::now_ms()));
    combos::replace_cache_entries(&dir, &updates)
        .map_err(|err| format!("PERSISTENCE_FAILED: {err}"))?;

    if let Err(err) = storage::record_pending_news_batch_in(&dir, &[(character, nuevas)]) {
        // El aviso es secundario: la caché ya está escrita y es válida.
        eprintln!("[refresh] no se pudieron registrar las novedades: {err}");
    }
    Ok(count)
}

/// --- Comandos de auto-lanzamiento ---
///
/// Implementación real via Registro de Windows (HKCU\Software\Microsoft\Windows\CurrentVersion\Run).
/// No persiste preferencias en el store interno; el estado autoritativo es el Registro.
/// La clave se llama "Tekken8ComboOverlayPro" y el valor es la ruta del exe entre comillas.

const AUTORUN_KEY: &str = r"Software\Microsoft\Windows\CurrentVersion\Run";
const AUTORUN_VALUE: &str = "Tekken8ComboOverlayPro";

/// H15 — setAutoLaunch. Activa o desactiva el auto-arranque de la aplicación.
#[tauri::command]
pub fn set_auto_launch(enabled: bool) -> Result<bool, String> {
    if enabled {
        let exe_path = std::env::current_exe()
            .map_err(|e| format!("no se pudo obtener la ruta del ejecutable: {e}"))?
            .to_string_lossy()
            .to_string();
        // Ruta entre comillas para manejar espacios en la ruta.
        let value = format!("\"{}\"", exe_path);
        crate::win32::reg_set_sz(AUTORUN_KEY, AUTORUN_VALUE, &value)
            .map_err(|e| format!("RegSetValueExW falló: {}", e))?;
        Ok(true)
    } else {
        crate::win32::reg_delete_value(AUTORUN_KEY, AUTORUN_VALUE)
            .map_err(|e| format!("RegDeleteValueW falló: {}", e))
    }
}

/// H31 — getAutoLaunch. Lee el estado actual del auto-arranque.
#[tauri::command]
pub fn get_auto_launch() -> Result<bool, String> {
    crate::win32::reg_query_sz(AUTORUN_KEY, AUTORUN_VALUE)
        .map(|r| matches!(r, crate::win32::RegQuery::Present(_)))
        .map_err(|e| format!("RegQueryValueExW falló: {}", e))
}

/// --- Comandos de hotkeys (F4.7.1) ---

/// get-hotkeys. Devuelve el mapa acción → acelerador.
///
/// Contrato del renderer: `Record<string,string>` (`HelpModal.tsx` hace
/// `h[action]`). Antes se devolvía `Vec<(String,String)>`, que en JSON es una
/// lista de pares y hacía que todas las filas mostraran "—".
#[tauri::command]
pub fn get_hotkeys() -> Result<HashMap<String, String>, String> {
    let dir = store_dir()?;
    get_hotkeys_in(&dir).map_err(|err| err.to_string())
}

/// Valida, comprueba conflictos y persiste una reasignación de atajo.
///
/// Devuelve `(mapa_anterior, mapa_nuevo)` para que el comando pueda revertir la
/// persistencia si el registro global falla. Es puro respecto a Tauri: los
/// tests usan un directorio temporal.
pub fn set_hotkey_in(
    dir: &Path,
    action: &str,
    accelerator: &str,
) -> Result<(HashMap<String, String>, HashMap<String, String>), HotkeyError> {
    hotkeys::validate_action(action)?;
    hotkeys::validate_accelerator(accelerator)?;

    let current = hotkeys::get_hotkey_accelerators(dir)
        .map_err(|err| HotkeyError::Storage(err.to_string()))?;

    if hotkeys::find_conflict(&current, action, accelerator).is_some() {
        return Err(HotkeyError::Duplicate);
    }

    let next = hotkeys::with_accelerator(&current, action, accelerator);
    storage::set_hotkeys_in(dir, &next)
        .map_err(|err| HotkeyError::Storage(err.to_string()))?;
    Ok((current, next))
}

/// set-hotkey. Reasigna un atajo global y lo persiste de verdad.
///
/// Orden: validar → comprobar conflicto → persistir → reaplicar el registro.
/// Si el registro global falla, se restaura el mapa anterior para no dejar una
/// preferencia que no corresponde al atajo activo.
#[tauri::command]
pub fn set_hotkey(
    app: tauri::AppHandle,
    action: String,
    accelerator: String,
) -> Result<SetHotkeyResult, String> {
    let dir = store_dir()?;

    match set_hotkey_in(&dir, &action, &accelerator) {
        Ok((previous, _next)) => {
            let previous_accel = previous.get(&action).cloned();
            if hotkeys::reapply(&app, &action, previous_accel.as_deref(), &accelerator).is_err() {
                let _ = storage::set_hotkeys_in(&dir, &previous);
                return Ok(SetHotkeyResult::failed("register-failed"));
            }
            Ok(SetHotkeyResult::ok())
        }
        Err(err) => Ok(SetHotkeyResult::failed(err.code())),
    }
}

/// get-tekken-status. Estado del indicador Tekken (detección por nombre de proceso).
#[tauri::command]
pub fn get_tekken_status() -> Result<bool, String> {
    Ok(crate::tekken_watch::current())
}

/// set-opacity. Establece la opacidad de la ventana overlay.
///
/// Implementación real via `SetLayeredWindowAttributes` (user32.dll). La
/// opacidad se aplica sobre `WS_EX_LAYERED`; si no estaba activo, se habilita.
/// Devuelve el valor clampado (0.1–1.0) o error si la ventana no existe.
#[tauri::command]
pub fn set_opacity(app: tauri::AppHandle, value: f64) -> Result<f64, String> {
    let clamped = clamp_opacity(value)?;
    let window = app
        .get_webview_window("main")
        .ok_or_else(|| "no se encontró la ventana principal 'main'".to_string())?;

    // Obtener HWND (puntero crudo a la ventana). En Tauri 2.12, `hwnd()`
    // devuelve `Result<windows::Win32::Foundation::HWND>`; extraemos
    // el puntero crudo mediante `.0` (HWND es tupla pública).
    let hwnd = window.hwnd().map(|h| h.0).map_err(|e| format!("hwnd: {e}"))?;

    // Asegurar WS_EX_LAYERED.
    if !crate::win32::ensure_layered_style(hwnd) {
        return Err("no se pudo habilitar WS_EX_LAYERED".to_string());
    }

    // 0.1–1.0 → 0–255.
    let alpha = (clamped * 255.0).round() as u8;

    if !crate::win32::set_layered_alpha(hwnd, alpha) {
        return Err("SetLayeredWindowAttributes falló".to_string());
    }

    Ok(clamped)
}

/// toggle-click-through. Alterna el modo click-through de la ventana.
///
/// Usa exactamente la misma operación que el atajo de click-through
/// (`hotkeys::toggle_click_through`): cambia el estado real, aplica
/// `set_ignore_cursor_events` y emite `hotkey-click-through` para que el icono
/// del candado refleje el estado real. Antes solo devolvía el estado actual,
/// por lo que el clic del botón no alternaba nada.
#[tauri::command]
pub fn toggle_click_through(
    app: tauri::AppHandle,
    window: tauri::WebviewWindow,
) -> Result<bool, String> {
    let before = hotkeys::click_through_active();
    let next = hotkeys::toggle_click_through(&app, &window);
    // `toggle_click_through` solo guarda el estado si `set_ignore_cursor_events`
    // tuvo éxito. Si no cambió, la operación real falló: no devolver éxito.
    if hotkeys::click_through_active() == before {
        return Err("no se pudo cambiar el modo click-through".to_string());
    }
    Ok(next)
}

/// set-click-through-hover. Define la zona segura del cursor.
#[tauri::command]
pub fn set_click_through_hover(window: tauri::WebviewWindow, safe: bool) -> Result<(), String> {
    let _ = hotkeys::set_pointer_over_safe(&window, safe);
    Ok(())
}

/// set-click-through-safe-height. Informa la altura de la zona segura superior.
///
/// El renderer mide la barra superior (`[data-safe]`) y la envía en píxeles CSS
/// al activar click-through y en cada `resize`. El main la usa para reaplicar el
/// click-through cuando el cursor entra o sale de esa franja, ya que la ventana
/// no recibe `mousemove` con `WS_EX_TRANSPARENT` (ver
/// `hotkeys::ensure_safe_zone_monitor`).
#[tauri::command]
pub fn set_click_through_safe_height(height: f64) -> Result<(), String> {
    if !height.is_finite() || !(0.0..=10_000.0).contains(&height) {
        return Err("altura de zona segura inválida".to_string());
    }
    hotkeys::set_safe_zone_height(height);
    Ok(())
}

/// close-window. Cierra la ventana principal de forma normal.
///
/// Usa `WebviewWindow::close()` de Tauri v2, que dispara el flujo de cierre
/// estándar (incluido `CloseRequested`). No termina el proceso por la fuerza.
#[tauri::command]
pub fn close_window(app: tauri::AppHandle) -> Result<(), String> {
    let window = app
        .get_webview_window("main")
        .ok_or_else(|| "no se encontró la ventana principal 'main'".to_string())?;
    window
        .close()
        .map_err(|err| format!("no se pudo cerrar la ventana principal: {err}"))
}

/// minimize-window. Minimiza la ventana principal.
#[tauri::command]
pub fn minimize_window(app: tauri::AppHandle) -> Result<(), String> {
    let window = app
        .get_webview_window("main")
        .ok_or_else(|| "no se encontró la ventana principal 'main'".to_string())?;
    window
        .minimize()
        .map_err(|err| format!("no se pudo minimizar la ventana principal: {err}"))
}

/// Tamaño lógico de la ventana principal. El renderer guarda los tamaños
/// completo/compacto que el usuario ajusta; aquí solo se valida el rango.
#[tauri::command]
pub fn set_main_window_size(app: tauri::AppHandle, width: f64, height: f64) -> Result<(), String> {
    if !(400.0..=3840.0).contains(&width) || !(300.0..=2160.0).contains(&height) {
        return Err(format!("tamaño de ventana fuera de rango: {width}×{height}"));
    }
    let window = app
        .get_webview_window("main")
        .ok_or_else(|| "no se encontró la ventana principal 'main'".to_string())?;
    window
        .set_size(tauri::LogicalSize::new(width, height))
        .map_err(|err| format!("no se pudo cambiar el tamaño de la ventana: {err}"))
}

/// Tamaño lógico actual de la ventana principal (para guardarlo como preferencia).
#[tauri::command]
pub fn get_main_window_size(app: tauri::AppHandle) -> Result<[f64; 2], String> {
    let window = app
        .get_webview_window("main")
        .ok_or_else(|| "no se encontró la ventana principal 'main'".to_string())?;
    let scale = window
        .scale_factor()
        .map_err(|err| format!("no se pudo leer la escala de la ventana: {err}"))?;
    let size = window
        .inner_size()
        .map_err(|err| format!("no se pudo leer el tamaño de la ventana: {err}"))?;
    Ok([size.width as f64 / scale, size.height as f64 / scale])
}

/// apply-ui-scale. Aplica la escala UI a la ventana.
#[tauri::command]
pub fn apply_ui_scale(value: f64) -> Result<f64, String> {
    validate_ui_scale(value)
}

/// save-custom-note. Guarda una nota personalizada para un combo.
#[tauri::command]
pub fn save_custom_note(note: String, combo_id: String) -> Result<(), String> {
    let dir = store_dir()?;
    storage::save_custom_note_in(&dir, &combo_id, &note).map_err(|err| err.to_string())?;
    Ok(())
}

/// F4.19-B: guarda la imagen propia del perfil (`banner` o `portrait`).
#[tauri::command]
pub fn save_custom_image(slot: String, data_url: String) -> Result<(), String> {
    let dir = store_dir()?;
    storage::save_custom_image_in(&dir, &slot, &data_url).map_err(|err| err.to_string())
}

/// F4.19-B: devuelve la imagen propia guardada (o `null` si no hay).
#[tauri::command]
pub fn get_custom_image(slot: String) -> Result<Option<String>, String> {
    let dir = store_dir()?;
    storage::load_custom_image_in(&dir, &slot).map_err(|err| err.to_string())
}

/// F4.19-B: elimina la imagen propia y restaura el valor predeterminado.
#[tauri::command]
pub fn clear_custom_image(slot: String) -> Result<(), String> {
    let dir = store_dir()?;
    storage::clear_custom_image_in(&dir, &slot).map_err(|err| err.to_string())
}

// ---------------------------------------------------------------------------
// F4.21-B — Discord (OAuth 2.0 + PKCE). Los tokens nunca salen de Rust.
// ---------------------------------------------------------------------------

/// Identidad pública de la sesión guardada (o `null` si no hay sesión).
///
/// Si el access token caducó, se renueva con el refresh token almacenado en
/// DPAPI. Si la renovación falla de forma definitiva, se borra solo la sesión
/// de Discord (el perfil local nunca se toca) y se informa de estado
/// desconectado.
#[tauri::command]
pub async fn discord_identity() -> Result<Option<discord::PublicIdentity>, String> {
    let dir = store_dir()?;
    let Some(mut session) = discord::load_session_in(&dir).map_err(|err| err.to_string())? else {
        return Ok(None);
    };
    let now = discord::now_secs();
    if session.is_expired(now) {
        let Some(refresh) = session.refresh_token.clone() else {
            discord::clear_session_in(&dir).map_err(|err| err.to_string())?;
            return Ok(None);
        };
        let client_id = discord::oauth_client_id(&storage::load_user_prefs(&dir).map_err(|err| err.to_string())?.discord_client_id);
        match discord::refresh_access_token(&client_id, &refresh).await {
            Ok(tokens) => {
                session.apply_refresh(tokens, now);
                discord::save_session_in(&dir, &session).map_err(|err| err.to_string())?;
            }
            Err(_) => {
                // Refresh token inválido o revocado: solo se cierra la sesión.
                discord::clear_session_in(&dir).map_err(|err| err.to_string())?;
                return Ok(None);
            }
        }
    }
    Ok(Some(session.public_identity()))
}

/// Inicia el flujo OAuth real. Sin Client ID configurado no se simula nada.
#[tauri::command]
pub async fn discord_start_login(app: tauri::AppHandle) -> Result<discord::PublicIdentity, String> {
    let dir = store_dir()?;
    let prefs = storage::load_user_prefs(&dir).map_err(|err| err.to_string())?;
    let client_id = discord::oauth_client_id(&prefs.discord_client_id);
    if client_id.is_empty() {
        return Err("DISCORD_NOT_CONFIGURED".to_string());
    }

    // El redirect registrado es http://127.0.0.1/callback: requiere el puerto 80.
    let loopback = discord::bind_loopback()
        .map_err(|err| format!("no se pudo abrir el puerto 80 para el callback: {err}"))?;
    let redirect_uri = loopback.redirect_uri.clone();
    let pkce = discord::pkce();
    let state = discord::random_state();
    let url = discord::authorize_url(&client_id, &redirect_uri, &pkce.challenge, &state);
    video::open_external_url(&app, url)?;

    let listener = loopback.listener;
    let expected = state.clone();
    let code = tauri::async_runtime::spawn_blocking(move || {
        discord::wait_for_callback(&listener, &expected, std::time::Duration::from_secs(180))
    })
    .await
    .map_err(|err| err.to_string())?
    .map_err(|err| err.to_string())?;

    let tokens = discord::exchange_code(&client_id, &redirect_uri, &code, &pkce.verifier).await?;
    let user = discord::fetch_user(&tokens.access_token).await?;
    let now = discord::now_secs();
    let session = discord::DiscordSession {
        access_token: tokens.access_token,
        refresh_token: tokens.refresh_token,
        expires_at: if tokens.expires_in > 0 { now + tokens.expires_in } else { 0 },
        user_id: user.id,
        username: user.username,
        avatar: user.avatar,
    };
    let identity = session.public_identity();
    discord::save_session_in(&dir, &session).map_err(|err| err.to_string())?;
    Ok(identity)
}

/// Cierra la sesión de Discord: borra solo el archivo de sesión cifrado.
#[tauri::command]
pub fn discord_logout() -> Result<(), String> {
    let dir = store_dir()?;
    discord::clear_session_in(&dir).map_err(|err| err.to_string())
}

/// F4.35: escribe un evento del diagnóstico de micrófono del renderer en el
/// registro temporal. Solo se admiten eventos conocidos y detalles técnicos
/// acotados: nunca audio ni datos personales.
#[tauri::command]
pub fn mic_diagnostic(event: String, detail: String) -> Result<(), String> {
    const ALLOWED: [&str; 7] = [
        "button",
        "gum-start",
        "gum-ok",
        "gum-error",
        "tracks-stopped",
        "perm-state",
        "perm-reset-request",
    ];
    if !ALLOWED.contains(&event.as_str()) {
        return Err(format!("evento de diagnóstico no admitido: {event}"));
    }
    crate::micdiag::record(&event, &detail);
    Ok(())
}

/// F4.36: reinicia el estado de permiso de micrófono guardado por WebView2 en el
/// perfil (solo MICROPHONE, solo el origen propio, estado DEFAULT). No concede
/// permisos: la siguiente petición vuelve a pasar por el callback de Tauri.
#[tauri::command]
pub async fn mic_permission_reset(
    window: tauri::WebviewWindow,
    origin: String,
) -> Result<(), String> {
    if window.label() != "main" {
        return Err("solo se admite la ventana main".to_string());
    }
    crate::micpermission::reset_microphone_permission(&window, origin)
}

/// get-pending-news. Entrega las novedades pendientes y **las marca como
/// consumidas** (M1-A).
///
/// El renderer solo llama a este comando una vez, al arrancar, para mostrar el
/// aviso agregado de combos nuevos. Al consumir los conteos en la entrega, el
/// mismo aviso no puede reaparecer en el siguiente inicio; antes, un valor
/// heredado del sync (`"Miary Zo": 30`) se repetía indefinidamente porque el
/// puerto Tauri nunca lo limpiaba.
#[tauri::command]
pub fn get_pending_news() -> Result<HashMap<String, u64>, String> {
    let dir = store_dir()?;
    storage::take_pending_news_in(&dir).map_err(|err| err.to_string())
}

// ---------------------------------------------------------------------------
// F4.11.1 — Contratos reales: rutina, búsqueda global, maestría, migración y
// personajes descubiertos. Todos los helpers `*_in` reciben un directorio para
// poder probarse con perfiles temporales sin tocar %APPDATA%.
// ---------------------------------------------------------------------------

/// Mapa acción → acelerador (defaults completados con lo persistido).
pub fn get_hotkeys_in(dir: &Path) -> Result<HashMap<String, String>, String> {
    hotkeys::get_hotkey_accelerators(dir).map_err(|err| err.to_string())
}

/// Migra las claves legacy válidas y devuelve las preferencias resultantes.
///
/// Réplica de `mergeUserPrefs` de Electron: las claves desconocidas o con
/// valores inválidos se ignoran (no abortan la migración); las válidas se
/// escriben con la persistencia atómica existente. Un archivo corrupto sí
/// produce error: nunca se sobrescribe con defaults.
pub fn migrate_legacy_prefs_in(
    dir: &Path,
    patch: HashMap<String, Value>,
) -> Result<UserPrefs, String> {
    for (key, value) in patch {
        if storage::validate_user_pref(&key, &value).is_ok() {
            storage::set_user_pref_in(dir, &key, value).map_err(|err| err.to_string())?;
        }
    }
    storage::load_user_prefs(dir).map_err(|err| err.to_string())
}

/// Progreso por personaje calculado con datos reales de caché y aprendidos.
pub fn mastery_progress_in(dir: &Path) -> Result<HashMap<String, MasteryEntry>, String> {
    let learned: HashSet<String> = storage::load_learned(dir)
        .map_err(|err| err.to_string())?
        .into_iter()
        .collect();
    let all = combos::load_all_cached_combos(dir).map_err(|err| err.to_string())?;

    Ok(all
        .into_iter()
        .map(|(character, list)| {
            let learned_count = list.iter().filter(|combo| learned.contains(&combo.id)).count();
            (
                character,
                MasteryEntry {
                    learned: learned_count,
                    total: list.len(),
                },
            )
        })
        .collect())
}

/// Búsqueda global sobre la caché local. Máximo 60 resultados, igual que
/// Electron; inyecta `customNote` sin modificar los combos almacenados.
pub fn global_combos_in(dir: &Path, query: &str) -> Result<Vec<GlobalComboResult>, String> {
    const MAX_RESULTS: usize = 60;
    let needle = query.trim().to_lowercase();
    if needle.chars().count() < 2 {
        return Ok(Vec::new());
    }

    let notes = storage::load_custom_notes(dir).map_err(|err| err.to_string())?;
    let all = combos::load_all_cached_combos(dir).map_err(|err| err.to_string())?;

    // Orden determinista: HashMap no garantiza orden de iteración. Se ordena
    // por personaje y, dentro de cada personaje, por id de combo, de modo que
    // la misma caché y la misma consulta devuelven siempre el mismo array.
    let mut characters: Vec<&String> = all.keys().collect();
    characters.sort();

    let mut results = Vec::new();
    for character in characters {
        let mut character_combos: Vec<&Combo> = all[character].iter().collect();
        character_combos.sort_by(|a, b| a.id.cmp(&b.id));

        for combo in character_combos {
            let note = notes.get(&combo.id).map(String::as_str).unwrap_or("");
            let hit = combo.notation.to_lowercase().contains(&needle)
                || combo.creator.to_lowercase().contains(&needle)
                || combo.tags.iter().any(|tag| tag.to_lowercase().contains(&needle))
                || note.to_lowercase().contains(&needle);
            if !hit {
                continue;
            }

            let mut found = combo.clone();
            if !note.is_empty() {
                found.custom_note = Some(note.to_string());
            }
            results.push(GlobalComboResult {
                character: character.clone(),
                combo: found,
            });
            if results.len() >= MAX_RESULTS {
                return Ok(results);
            }
        }
    }
    Ok(results)
}

/// "Mi rutina": favoritos de todos los personajes cacheados, con un separador
/// (`Combo` con `label`) por personaje. Orden alfabético estable porque el
/// roster canónico vive en el renderer (`CHARACTER_SLUGS`), no en Rust.
pub fn routine_combos_in(dir: &Path) -> Result<Vec<Combo>, String> {
    let favorites: HashSet<String> = storage::load_favorites(dir)
        .map_err(|err| err.to_string())?
        .into_iter()
        .collect();
    if favorites.is_empty() {
        return Ok(Vec::new());
    }

    let notes = storage::load_custom_notes(dir).map_err(|err| err.to_string())?;
    let learned: HashSet<String> = storage::load_learned(dir)
        .map_err(|err| err.to_string())?
        .into_iter()
        .collect();
    let all = combos::load_all_cached_combos(dir).map_err(|err| err.to_string())?;

    let mut characters: Vec<String> = all.keys().cloned().collect();
    characters.sort();

    let mut items = Vec::new();
    for character in characters {
        let list = &all[&character];
        let favorites_of_character: Vec<&Combo> = list
            .iter()
            .filter(|combo| favorites.contains(&combo.id))
            .collect();
        if favorites_of_character.is_empty() {
            continue;
        }

        items.push(Combo {
            id: format!("__sep__{character}"),
            character: character.clone(),
            label: Some(character.clone()),
            ..Default::default()
        });

        for combo in favorites_of_character {
            let mut item = combo.clone();
            item.is_new = false;
            item.is_learned = learned.contains(&item.id);
            if let Some(note) = notes.get(&item.id) {
                if !note.is_empty() {
                    item.custom_note = Some(note.clone());
                }
            }
            items.push(item);
        }
    }
    Ok(items)
}

/// Personajes descubiertos persistidos en `discoveredCharacters`.
///
/// El roster base de 43 personajes sigue viviendo en el renderer
/// (`CHARACTER_SLUGS`); este comando solo aporta los descubiertos reales para
/// que el selector los fusione. No se fabrica ningún nombre.
pub fn dynamic_characters_in(dir: &Path) -> Result<HashMap<String, String>, String> {
    storage::load_user_prefs(dir)
        .map(|prefs| prefs.discovered_characters)
        .map_err(|err| err.to_string())
}

/// get-routine-combos. Favoritos reales de la caché, con separadores.
#[tauri::command]
pub fn get_routine_combos() -> Result<Vec<Combo>, String> {
    let dir = store_dir()?;
    routine_combos_in(&dir)
}

/// get-global-combos. Resultados reales de la búsqueda global.
#[tauri::command]
pub fn get_global_combos(query: String) -> Result<Vec<GlobalComboResult>, String> {
    let dir = store_dir()?;
    global_combos_in(&dir, &query)
}

/// migrate-legacy-prefs. Devuelve el `UserPrefsDto` que espera el renderer.
#[tauri::command]
pub fn migrate_legacy_prefs(patch: HashMap<String, Value>) -> Result<UserPrefsDto, String> {
    let dir = store_dir()?;
    let prefs = migrate_legacy_prefs_in(&dir, patch)?;
    Ok(UserPrefsDto::from(prefs))
}

/// get-dynamic-characters. Mapa real de personajes descubiertos.
#[tauri::command]
pub fn get_dynamic_characters() -> Result<HashMap<String, String>, String> {
    let dir = store_dir()?;
    dynamic_characters_in(&dir)
}

/// get-mastery-progress. `Record<string,{learned,total}>` por personaje.
#[tauri::command]
pub fn get_mastery_progress() -> Result<HashMap<String, MasteryEntry>, String> {
    let dir = store_dir()?;
    mastery_progress_in(&dir)
}

/// apply-ui-scale-in. Versión para tests que usa path explícito.
#[tauri::command]
pub fn apply_ui_scale_in(_path: &Path, value: f64) -> Result<f64, String> {
    validate_ui_scale(value)
}

// ---------------------------------------------------------------------------
// Ventana de práctica (F4.11.2)
//
// El renderer de la ventana `practice` invoca estos comandos; el estado real
// vive en [`crate::practice::PracticeState`]. Ninguno simula datos: si la
// ventana o la caché no existen, devuelven el contrato heredado real.
// ---------------------------------------------------------------------------

/// Abre (o actualiza) la tira de práctica para un combo.
///
/// F4.11.9 - debe ser `async`: un comando síncrono se ejecuta en el hilo
/// principal y `WebviewWindowBuilder::build()` desde ahí bloquea el bucle de
/// eventos; la ventana aparece pero el webview queda en `about:blank` y el IPC
/// deja de responder. Como comando `async` corre en el runtime y la creación
/// se despacha correctamente al hilo principal.
#[tauri::command]
pub async fn open_practice(
    app: tauri::AppHandle,
    state: tauri::State<'_, PracticeState>,
    combo: Combo,
) -> Result<(), String> {
    practice::open(&app, state.inner(), combo)
}

/// Cierra la tira de práctica y limpia el drill.
#[tauri::command]
pub async fn close_practice(
    app: tauri::AppHandle,
    state: tauri::State<'_, PracticeState>,
) -> Result<(), String> {
    practice::close(&app, state.inner())
}

/// Combo pendiente que pide la ventana al terminar de cargar.
#[tauri::command]
pub fn get_pending_practice_combo(
    state: tauri::State<'_, PracticeState>,
) -> Result<PracticeCombo, String> {
    practice::pending_combo(state.inner())
}

/// Navega el drill: `-1` anterior, cualquier otro valor siguiente.
#[tauri::command]
pub fn practice_navigate(
    app: tauri::AppHandle,
    state: tauri::State<'_, PracticeState>,
    dir: i64,
) -> Result<(), String> {
    practice::navigate(&app, state.inner(), dir)
}

/// Estado persistido de mini-tarjeta.
#[tauri::command]
pub fn get_practice_mini() -> Result<bool, String> {
    practice::get_mini()
}

/// Alterna mini-tarjeta (persistido) y recoloca la ventana.
#[tauri::command]
pub fn toggle_practice_mini(
    app: tauri::AppHandle,
    state: tauri::State<'_, PracticeState>,
) -> Result<bool, String> {
    practice::toggle_mini(&app, state.inner())
}

/// Estadísticas de hoy y racha de días.
#[tauri::command]
pub fn get_practice_stats(
    state: tauri::State<'_, PracticeState>,
) -> Result<PracticeStatsView, String> {
    practice::stats(state.inner())
}

/// Un segundo de práctica; persiste en el primer latido y cada 30.
#[tauri::command]
pub fn practice_heartbeat(state: tauri::State<'_, PracticeState>) -> Result<(), String> {
    practice::heartbeat(state.inner())
}

/// Alterna la posición de la tira (arriba/abajo) y la persiste.
#[tauri::command]
pub fn toggle_practice_position(
    app: tauri::AppHandle,
    state: tauri::State<'_, PracticeState>,
) -> Result<PracticePositionResult, String> {
    practice::toggle_position(&app, state.inner())
}

/// --- Comandos de vídeo (F4.11.3) ---

/// F4.6.3 - open-video. Abre la ventana de vídeo con una URL.
///
/// F4.11.9 - `async` por el mismo motivo que `open_practice`: crear un webview
/// desde el hilo principal bloquea el bucle de eventos.
#[tauri::command]
pub async fn open_video(
    app: tauri::AppHandle,
    state: tauri::State<'_, video::VideoState>,
    url: String,
) -> Result<(), String> {
    video::open_video(&app, &state, url)
}

/// F4.6.3 - close-video. Cierra la ventana de vídeo y limpia el estado.
#[tauri::command]
pub async fn close_video(
    app: tauri::AppHandle,
    state: tauri::State<'_, video::VideoState>,
) -> Result<(), String> {
    video::close_video(&app, &state)
}

/// F4.6.3 - get-pending-video. Devuelve la URL pendiente para el renderizado.
#[tauri::command]
pub fn get_pending_video(
    state: tauri::State<'_, video::VideoState>,
) -> Result<Option<String>, String> {
    video::pending_video(&state)
}

/// Perfil de ewgf.gg (plan Pro en ewgf) con la clave del propio usuario.
#[tauri::command]
pub async fn fetch_ewgf_profile(
    player_code: String,
    api_key: String,
) -> Result<serde_json::Value, String> {
    crate::ewgf::fetch_profile(&player_code, &api_key).await
}

/// Partidas recientes de ewgf.gg con la clave que el propio usuario generó en su cuenta.
#[tauri::command]
pub async fn fetch_ewgf_battles(
    tekken_id: String,
    api_key: String,
) -> Result<serde_json::Value, String> {
    crate::ewgf::fetch_battles(&tekken_id, &api_key).await
}

/// F4.6.3 - open-external. Abre una URL en el navegador del usuario.
#[tauri::command]
pub fn open_external(
    app: tauri::AppHandle,
    url: String,
) -> Result<(), String> {
    video::open_external_url(&app, url)
}

// ---------------------------------------------------------------------------
// Tests de contrato IPC (F4.11.1). Perfiles temporales aislados: nunca tocan
// %APPDATA% ni datos reales.
// ---------------------------------------------------------------------------

#[cfg(test)]
mod refresh_dedupe_tests {
    use super::*;
    use crate::models::Combo;

    fn combo(id: &str, notation: &str) -> Combo {
        Combo { id: id.to_string(), notation: notation.to_string(), ..Default::default() }
    }

    #[test]
    fn dedupe_by_id_conserva_la_primera_aparicion() {
        let out = combos::dedupe_by_id(vec![combo("a", "1"), combo("b", "2"), combo("a", "3")]);
        let notations: Vec<&str> = out.iter().map(|c| c.notation.as_str()).collect();
        assert_eq!(notations, vec!["1", "2"]);
    }

    #[test]
    fn dedupe_by_id_vacio_sigue_vacio() {
        assert!(combos::dedupe_by_id(Vec::new()).is_empty());
    }
}

#[cfg(test)]
mod contract_tests {
    use super::*;
    use crate::models::Combo;
    use serde_json::json;
    use std::fs;
    use std::path::{Path, PathBuf};
    use std::sync::atomic::{AtomicU64, Ordering};

    struct TempDir(PathBuf);

    impl TempDir {
        fn new(tag: &str) -> Self {
            static COUNTER: AtomicU64 = AtomicU64::new(0);
            let seq = COUNTER.fetch_add(1, Ordering::Relaxed);
            let path = std::env::temp_dir().join(format!(
                "t8co-f4111-{}-{}-{}",
                std::process::id(),
                tag,
                seq
            ));
            fs::create_dir_all(&path).expect("crear directorio temporal");
            TempDir(path)
        }

        fn path(&self) -> &Path {
            &self.0
        }
    }

    impl Drop for TempDir {
        fn drop(&mut self) {
            let _ = fs::remove_dir_all(&self.0);
        }
    }

    fn combo(id: &str, character: &str) -> Combo {
        Combo {
            id: id.to_string(),
            notation: format!("{id} notation"),
            notation_images: Vec::new(),
            damage: 50,
            hits: 5,
            version: "v-test".to_string(),
            creator: "tester".to_string(),
            source: None,
            notes: String::new(),
            tags: vec!["Heat".to_string()],
            character: character.to_string(),
            difficulty: None,
            hash: None,
            is_new: false,
            is_custom: false,
            is_learned: false,
            created_at: None,
            custom_note: None,
            label: None,
        }
    }

    // IPC-01
    #[test]
    fn ipc_01_get_hotkeys_devuelve_mapa_json() {
        let tmp = TempDir::new("ipc01");
        let custom = HashMap::from([("toggleOverlay".to_string(), "Control+F9".to_string())]);
        storage::set_hotkeys_in(tmp.path(), &custom).unwrap();

        let map = get_hotkeys_in(tmp.path()).unwrap();

        assert_eq!(
            map.get("toggleOverlay").map(String::as_str),
            Some("Control+F9")
        );
        // Los defaults no personalizados siguen presentes.
        assert_eq!(map.get("toggleClickThrough").map(String::as_str), Some("Control+Shift+L"));
        assert_eq!(map.len(), 6);
        // Serializa como objeto JSON, no como lista de pares.
        let value = serde_json::to_value(&map).unwrap();
        assert!(value.is_object());
        assert_eq!(value["streamerMode"], json!("Control+Shift+S"));
    }

    // IPC-02
    #[test]
    fn ipc_02_set_hotkey_persiste_la_asignacion() {
        let tmp = TempDir::new("ipc02");

        let (previous, next) =
            set_hotkey_in(tmp.path(), "toggleOverlay", "Control+F9").unwrap();

        assert_eq!(previous["toggleOverlay"], "Control+Shift+O");
        assert_eq!(next["toggleOverlay"], "Control+F9");
        let prefs = storage::load_user_prefs(tmp.path()).unwrap();
        assert_eq!(prefs.hotkeys["toggleOverlay"], "Control+F9");
        // El mapa persistido conserva el resto de acciones (defaults incluidos),
        // igual que `setUserPref('hotkeys', { ...current, [action]: accelerator })`.
        assert_eq!(
            prefs.hotkeys.get("toggleClickThrough").map(String::as_str),
            Some("Control+Shift+L")
        );
    }

    // IPC-04
    #[test]
    fn ipc_04_set_hotkey_rechaza_duplicado_sin_escribir() {
        let tmp = TempDir::new("ipc04");

        let error = set_hotkey_in(tmp.path(), "practiceNext", "Control+Shift+O").unwrap_err();

        assert_eq!(error, HotkeyError::Duplicate);
        assert!(!storage::user_prefs_path(tmp.path()).exists());
    }

    #[test]
    fn ipc_04_set_hotkey_valida_accion_y_formato() {
        let tmp = TempDir::new("ipc04b");

        assert_eq!(
            set_hotkey_in(tmp.path(), "accionInventada", "F10").unwrap_err(),
            HotkeyError::UnknownAction
        );
        assert_eq!(
            set_hotkey_in(tmp.path(), "toggleOverlay", "Ctrl+F9").unwrap_err(),
            HotkeyError::InvalidAccelerator
        );
    }

    // IPC-05 / IPC-06
    #[test]
    fn ipc_05_06_migracion_acepta_patch_y_devuelve_dto() {
        let tmp = TempDir::new("ipc05");
        let patch = HashMap::from([("theme".to_string(), json!("azul"))]);

        let prefs = migrate_legacy_prefs_in(tmp.path(), patch).unwrap();
        let dto = UserPrefsDto::from(prefs);
        let value = serde_json::to_value(&dto).unwrap();

        assert_eq!(value["theme"], json!("azul"));
        // Contrato camelCase del DTO.
        assert!(value.get("uiScale").is_some());
        assert!(value.get("tekkenId").is_some());
        assert!(value.get("recentCombos").is_some());
    }

    // IPC-07
    #[test]
    fn ipc_07_migracion_conserva_campos_desconocidos() {
        let tmp = TempDir::new("ipc07");
        fs::write(
            storage::user_prefs_path(tmp.path()),
            r#"{ "claveFutura": 42, "otra": { "x": 1 } }"#,
        )
        .unwrap();

        migrate_legacy_prefs_in(
            tmp.path(),
            HashMap::from([("theme".to_string(), json!("verde"))]),
        )
        .unwrap();

        let raw: Value = serde_json::from_str(
            &fs::read_to_string(storage::user_prefs_path(tmp.path())).unwrap(),
        )
        .unwrap();
        assert_eq!(raw["claveFutura"], json!(42));
        assert_eq!(raw["otra"], json!({ "x": 1 }));
        assert_eq!(raw["theme"], json!("verde"));
    }

    #[test]
    fn ipc_07_migracion_ignora_valores_invalidos_sin_abortar() {
        let tmp = TempDir::new("ipc07b");

        let prefs = migrate_legacy_prefs_in(
            tmp.path(),
            HashMap::from([
                ("theme".to_string(), json!(123)),
                ("language".to_string(), json!("fr")),
                ("claveInventada".to_string(), json!("x")),
            ]),
        )
        .unwrap();

        assert_eq!(prefs.theme, "dorado");
        assert_eq!(prefs.language, "es");
        assert!(!storage::user_prefs_path(tmp.path()).exists());
    }

    // IPC-08
    #[test]
    fn ipc_08_mastery_usa_datos_reales_de_cache_y_aprendidos() {
        let tmp = TempDir::new("ipc08");
        combos::set_cached_combos(
            tmp.path(),
            "Jin",
            &[combo("jin-1", "Jin"), combo("jin-2", "Jin"), combo("jin-3", "Jin")],
            1,
        )
        .unwrap();
        storage::toggle_learned_in(tmp.path(), "jin-2").unwrap();
        storage::toggle_learned_in(tmp.path(), "jin-3").unwrap();

        let progress = mastery_progress_in(tmp.path()).unwrap();

        assert_eq!(progress["Jin"].total, 3);
        assert_eq!(progress["Jin"].learned, 2);
        // Contrato JSON: objeto por personaje con `learned`/`total`.
        let value = serde_json::to_value(&progress).unwrap();
        assert_eq!(value["Jin"]["learned"], json!(2));
        assert_eq!(value["Jin"]["total"], json!(3));
    }

    #[test]
    fn ipc_08_mastery_sin_cache_es_mapa_vacio() {
        let tmp = TempDir::new("ipc08b");
        assert!(mastery_progress_in(tmp.path()).unwrap().is_empty());
    }

    // IPC-09
    #[test]
    fn ipc_09_global_devuelve_array_con_nota_inyectada() {
        let tmp = TempDir::new("ipc09");
        combos::set_cached_combos(
            tmp.path(),
            "Jin",
            &[combo("jin-1", "Jin"), combo("jin-2", "Jin")],
            1,
        )
        .unwrap();
        storage::save_custom_note_in(tmp.path(), "jin-1", "nota especial").unwrap();

        let results = global_combos_in(tmp.path(), "especial").unwrap();

        assert_eq!(results.len(), 1);
        assert_eq!(results[0].character, "Jin");
        assert_eq!(results[0].combo.id, "jin-1");
        assert_eq!(
            results[0].combo.custom_note.as_deref(),
            Some("nota especial")
        );
        // Array serializable (el renderer llama `.map`).
        assert!(serde_json::to_value(&results).unwrap().is_array());
    }

    // IPC-10
    #[test]
    fn ipc_10_global_sin_coincidencias_o_consulta_corta_es_vacio() {
        let tmp = TempDir::new("ipc10");
        combos::set_cached_combos(tmp.path(), "Jin", &[combo("jin-1", "Jin")], 1).unwrap();

        assert!(global_combos_in(tmp.path(), "zzzz").unwrap().is_empty());
        assert!(global_combos_in(tmp.path(), "j").unwrap().is_empty());
    }

    #[test]
    fn ipc_10_global_cache_inexistente_no_falla() {
        let tmp = TempDir::new("ipc10b");
        assert!(global_combos_in(tmp.path(), "jin").unwrap().is_empty());
    }

    #[test]
    fn ipc_10_global_orden_determinista_entre_llamadas() {
        let tmp = TempDir::new("ipc10c");
        // Insertados en orden no alfabético a propósito.
        combos::set_cached_combos(
            tmp.path(),
            "Kazuya",
            &[combo("kaz-2", "Kazuya"), combo("kaz-1", "Kazuya")],
            1,
        )
        .unwrap();
        combos::set_cached_combos(
            tmp.path(),
            "Jin",
            &[
                combo("jin-3", "Jin"),
                combo("jin-1", "Jin"),
                combo("jin-2", "Jin"),
            ],
            1,
        )
        .unwrap();

        let first = global_combos_in(tmp.path(), "notation").unwrap();
        let second = global_combos_in(tmp.path(), "notation").unwrap();

        let ids: Vec<&str> = first.iter().map(|r| r.combo.id.as_str()).collect();
        assert_eq!(ids, vec!["jin-1", "jin-2", "jin-3", "kaz-1", "kaz-2"]);
        assert_eq!(
            serde_json::to_value(&first).unwrap(),
            serde_json::to_value(&second).unwrap()
        );
    }

    // IPC-11
    #[test]
    fn ipc_11_routine_devuelve_solo_favoritos_reales_con_separadores() {
        let tmp = TempDir::new("ipc11");
        combos::set_cached_combos(
            tmp.path(),
            "Jin",
            &[combo("jin-1", "Jin"), combo("jin-2", "Jin")],
            1,
        )
        .unwrap();
        combos::set_cached_combos(tmp.path(), "Kazuya", &[combo("kaz-1", "Kazuya")], 1).unwrap();
        storage::toggle_favorite_in(tmp.path(), "jin-2").unwrap();
        storage::toggle_favorite_in(tmp.path(), "kaz-1").unwrap();

        let items = routine_combos_in(tmp.path()).unwrap();

        // Jin (sep + 1) + Kazuya (sep + 1)
        assert_eq!(items.len(), 4);
        assert_eq!(items[0].id, "__sep__Jin");
        assert_eq!(items[0].label.as_deref(), Some("Jin"));
        assert_eq!(items[1].id, "jin-2");
        assert_eq!(items[2].id, "__sep__Kazuya");
        assert_eq!(items[3].id, "kaz-1");
        // Un favorito no puede arrastrar combos no favoritos.
        assert!(!items.iter().any(|item| item.id == "jin-1"));
        // Contrato JSON: el separador conserva la forma de Combo (tags vacíos)
        // para que los filtros del renderer no fallen, y expone `label`.
        let value = serde_json::to_value(&items).unwrap();
        assert_eq!(value[0]["label"], json!("Jin"));
        assert_eq!(value[0]["tags"], json!([]));
        assert_eq!(value[1]["id"], json!("jin-2"));
        assert_eq!(value[1]["character"], json!("Jin"));
    }

    #[test]
    fn ipc_11_routine_sin_favoritos_es_vacia() {
        let tmp = TempDir::new("ipc11b");
        combos::set_cached_combos(tmp.path(), "Jin", &[combo("jin-1", "Jin")], 1).unwrap();
        assert!(routine_combos_in(tmp.path()).unwrap().is_empty());
    }

    // IPC-12
    #[test]
    fn ipc_12_dynamic_characters_lee_descubiertos_persistidos() {
        let tmp = TempDir::new("ipc12");
        fs::write(
            storage::user_prefs_path(tmp.path()),
            r#"{ "discoveredCharacters": { "Clive": "clive" } }"#,
        )
        .unwrap();

        let map = dynamic_characters_in(tmp.path()).unwrap();

        assert_eq!(map.get("Clive").map(String::as_str), Some("clive"));
    }

    #[test]
    fn ipc_12_dynamic_characters_sin_datos_es_mapa_vacio() {
        let tmp = TempDir::new("ipc12b");
        assert!(dynamic_characters_in(tmp.path()).unwrap().is_empty());
    }

    // F4.16: el desinstalador NSIS debe borrar exactamente el valor de
    // autoarranque que escribe la aplicacion, ni mas ni menos.
    #[test]
    fn f416_hook_nsis_elimina_el_valor_de_autoarranque_de_la_app() {
        let hooks = include_str!("../nsis/hooks.nsh");

        // Mismo valor y misma clave que `set_auto_launch` / `get_auto_launch`.
        assert!(
            hooks.contains(&format!("!define TEKKEN_AUTORUN_VALUE \"{AUTORUN_VALUE}\"")),
            "el nombre del valor de autoarranque del hook NSIS no coincide con AUTORUN_VALUE"
        );
        assert!(
            hooks.contains(&format!("!define TEKKEN_AUTORUN_KEY \"{AUTORUN_KEY}\"")),
            "la clave Run del hook NSIS no coincide con AUTORUN_KEY"
        );
        // Solo se elimina esa entrada: no se tocan valores de autoarranque ajenos.
        assert_eq!(hooks.matches("DeleteRegValue").count(), 1);
        // El hook se ejecuta al desinstalar y respeta el modo actualizacion.
        assert!(hooks.contains("!macro NSIS_HOOK_POSTUNINSTALL"));
        assert!(hooks.contains("${If} $UpdateMode <> 1"));

        // Y esta cableado en la configuracion del bundle.
        let conf = include_str!("../tauri.conf.json");
        assert!(
            conf.contains("\"installerHooks\": \"nsis/hooks.nsh\""),
            "tauri.conf.json no incluye el hook NSIS"
        );
    }
}