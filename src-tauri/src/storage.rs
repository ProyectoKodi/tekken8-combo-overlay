//! Persistencia JSON compatible con `electron-store` (F4.5.2).
//!
//! Objetivos:
//! - Reutilizar el directorio real de Electron (`%APPDATA%\tekken8-combo-overlay`).
//! - Distinguir «archivo ausente» de «archivo ilegible/corrupto».
//! - Escribir de forma atómica (temporal + rename) y propagar errores.
//! - Serializar las secuencias lectura-modificación-escritura.
//!
//! Este módulo no depende de Tauri: recibe rutas explícitas para poder probarse
//! con directorios temporales.

use std::collections::HashMap;
use std::fs::{self, File};
use std::io::Write;
use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicU64, Ordering};
use std::sync::Mutex;

use serde::de::DeserializeOwned;
use serde::Serialize;
use serde_json::Value;

use crate::models::{FavoritesStore, RankData, UserPrefs};

/// Nombre real de la carpeta de datos de Electron (derivado de `app.getName()`).
pub const APP_DATA_DIR_NAME: &str = "tekken8-combo-overlay";
pub const FAVORITES_FILE: &str = "favorites.json";
pub const COMBO_EXTRAS_FILE: &str = "combo-extras.json";
pub const USER_PREFS_FILE: &str = "user-prefs.json";

/// Errores de persistencia con contexto de archivo (sin rutas absolutas).
#[derive(Debug)]
pub enum StorageError {
    DataDirUnavailable,
    Io {
        file: String,
        detail: String,
    },
    /// JSON sintácticamente inválido.
    Parse {
        file: String,
        detail: String,
    },
    /// JSON válido pero incompatible con el modelo esperado.
    Deserialize {
        file: String,
        detail: String,
    },
    Serialize {
        file: String,
        detail: String,
    },
    InvalidStructure {
        file: String,
        detail: String,
    },
    InvalidInput(String),
}

impl std::fmt::Display for StorageError {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        match self {
            StorageError::DataDirUnavailable => {
                write!(
                    f,
                    "No se pudo resolver el directorio de datos de usuario (APPDATA)"
                )
            }
            StorageError::Io { file, detail } => {
                write!(f, "Error de E/S en {file}: {detail}")
            }
            StorageError::Parse { file, detail } => {
                write!(f, "JSON inválido en {file}: {detail}")
            }
            StorageError::Deserialize { file, detail } => {
                write!(f, "JSON incompatible en {file}: {detail}")
            }
            StorageError::Serialize { file, detail } => {
                write!(f, "No se pudo serializar {file}: {detail}")
            }
            StorageError::InvalidStructure { file, detail } => {
                write!(f, "Estructura incompatible en {file}: {detail}")
            }
            StorageError::InvalidInput(detail) => write!(f, "Entrada no válida: {detail}"),
        }
    }
}

impl std::error::Error for StorageError {}

/// Bloqueo global que protege la secuencia lectura-modificación-escritura.
static STORAGE_LOCK: Mutex<()> = Mutex::new(());
/// Contador para nombres de archivo temporal únicos dentro del proceso.
static TEMP_COUNTER: AtomicU64 = AtomicU64::new(0);

/// Directorio de datos compatible con Electron.
///
/// Electron usa `app.getPath('userData')`, que en Windows es
/// `%APPDATA%\<app name>`. El `package.json` no define `productName` de nivel
/// superior, por lo que el nombre es `tekken8-combo-overlay`.
pub fn data_dir() -> Result<PathBuf, StorageError> {
    if let Some(root) = test_profile_root()? {
        return Ok(root.join("appdata").join(APP_DATA_DIR_NAME));
    }
    match std::env::var_os("APPDATA") {
        Some(value) if !value.is_empty() => Ok(PathBuf::from(value).join(APP_DATA_DIR_NAME)),
        _ => Err(StorageError::DataDirUnavailable),
    }
}

/// Variable que activa el perfil aislado de pruebas. Sin ella la app usa sus
/// rutas habituales. Solo se acepta si es una ruta absoluta fuera de los datos
/// reales (`APPDATA` y `LOCALAPPDATA`); si no, la app falla en lugar de caer en
/// los datos reales.
pub const TEST_PROFILE_ENV: &str = "T8_TEST_PROFILE_DIR";

pub fn test_profile_root() -> Result<Option<PathBuf>, StorageError> {
    let Some(raw) = std::env::var_os(TEST_PROFILE_ENV) else {
        return Ok(None);
    };
    let root = PathBuf::from(&raw);
    if root.as_os_str().is_empty() || !root.is_absolute() {
        return Err(StorageError::DataDirUnavailable);
    }
    let root_lower = root.to_string_lossy().to_lowercase();
    for real in ["APPDATA", "LOCALAPPDATA"] {
        if let Some(value) = std::env::var_os(real).filter(|v| !v.is_empty()) {
            let real_lower = value.to_string_lossy().to_lowercase();
            if root_lower.starts_with(&real_lower) {
                return Err(StorageError::DataDirUnavailable);
            }
        }
    }
    Ok(Some(root))
}

/// Perfil WebView2 compartido por las tres ventanas en modo de pruebas.
/// `None` en uso normal: Tauri aplica su ruta habitual.
pub fn webview_data_dir() -> Result<Option<PathBuf>, StorageError> {
    Ok(test_profile_root()?.map(|root| root.join("webview2")))
}

fn file_label(path: &Path) -> String {
    path.file_name()
        .and_then(|name| name.to_str())
        .unwrap_or("almacén")
        .to_string()
}

/// Lee y deserializa un archivo.
///
/// Devuelve `Ok(None)` **solo** cuando el archivo no existe. Cualquier otro
/// problema (permisos, JSON inválido, deserialización) se propaga como error.
pub fn read_json<T: DeserializeOwned>(path: &Path) -> Result<Option<T>, StorageError> {
    let file = file_label(path);
    match fs::read_to_string(path) {
        Ok(text) => match serde_json::from_str(&text) {
            Ok(value) => Ok(Some(value)),
            Err(err) => {
                let detail = err.to_string();
                // `Data` = JSON válido pero con tipos/estructura incompatibles.
                Err(match err.classify() {
                    serde_json::error::Category::Data => StorageError::Deserialize { file, detail },
                    _ => StorageError::Parse { file, detail },
                })
            }
        },
        Err(err) if err.kind() == std::io::ErrorKind::NotFound => Ok(None),
        Err(err) => Err(StorageError::Io {
            file,
            detail: err.to_string(),
        }),
    }
}

/// Igual que [`read_json`] pero sin imponer un tipo concreto.
pub fn read_json_value(path: &Path) -> Result<Option<Value>, StorageError> {
    read_json::<Value>(path)
}

/// Serializa y escribe de forma atómica.
pub fn write_json_atomic<T: Serialize>(path: &Path, value: &T) -> Result<(), StorageError> {
    let file = file_label(path);
    let bytes = serde_json::to_vec_pretty(value).map_err(|err| StorageError::Serialize {
        file,
        detail: err.to_string(),
    })?;
    write_bytes_atomic(path, &bytes)
}

/// Escribe bytes en un temporal del mismo directorio, lo sincroniza y lo
/// renombra sobre el destino. Si algo falla, el destino original no se toca.
pub fn write_bytes_atomic(path: &Path, bytes: &[u8]) -> Result<(), StorageError> {
    let file = file_label(path);
    let parent = path.parent().ok_or_else(|| StorageError::Io {
        file: file.clone(),
        detail: "la ruta no tiene directorio padre".to_string(),
    })?;

    fs::create_dir_all(parent).map_err(|err| StorageError::Io {
        file: file.clone(),
        detail: err.to_string(),
    })?;

    let name = path.file_name().and_then(|n| n.to_str()).unwrap_or("store");
    let seq = TEMP_COUNTER.fetch_add(1, Ordering::Relaxed);
    let temp = parent.join(format!(".{name}.{}.{seq}.tmp", std::process::id()));

    let write_result = (|| -> std::io::Result<()> {
        let mut handle = File::create(&temp)?;
        handle.write_all(bytes)?;
        handle.sync_all()?;
        Ok(())
    })();

    if let Err(err) = write_result {
        let _ = fs::remove_file(&temp);
        return Err(StorageError::Io {
            file,
            detail: err.to_string(),
        });
    }

    match fs::rename(&temp, path) {
        Ok(()) => Ok(()),
        Err(err) => {
            let _ = fs::remove_file(&temp);
            Err(StorageError::Io {
                file,
                detail: err.to_string(),
            })
        }
    }
}

/// Ejecuta una operación bajo el bloqueo global de persistencia.
pub fn with_lock<T>(
    operation: impl FnOnce() -> Result<T, StorageError>,
) -> Result<T, StorageError> {
    let _guard = STORAGE_LOCK
        .lock()
        .unwrap_or_else(|poisoned| poisoned.into_inner());
    operation()
}

// ---------------------------------------------------------------------------
// Favoritos
// ---------------------------------------------------------------------------

pub fn favorites_path(dir: &Path) -> PathBuf {
    dir.join(FAVORITES_FILE)
}

/// Devuelve los ids de favoritos preservando orden y duplicados.
/// No crea el archivo si no existe.
pub fn load_favorites(dir: &Path) -> Result<Vec<String>, StorageError> {
    match read_json::<FavoritesStore>(&favorites_path(dir))? {
        Some(store) => Ok(store.ids),
        None => Ok(Vec::new()),
    }
}

/// Alterna un id en `favorites.json` conservando el objeto `{ "ids": [...] }`.
///
/// Devuelve `true` si el id quedó marcado y `false` si se eliminó. Un JSON
/// corrupto produce error y **no** se sobrescribe.
pub fn toggle_favorite_in(dir: &Path, id: &str) -> Result<bool, StorageError> {
    if id.trim().is_empty() {
        return Err(StorageError::InvalidInput(
            "el id de favorito no puede estar vacío".to_string(),
        ));
    }

    with_lock(|| {
        let path = favorites_path(dir);
        let mut store = read_json::<FavoritesStore>(&path)?.unwrap_or_default();

        let active = if store.ids.iter().any(|existing| existing.as_str() == id) {
            // Electron elimina todas las coincidencias (`filter`).
            store.ids.retain(|existing| existing.as_str() != id);
            false
        } else {
            store.ids.push(id.to_string());
            true
        };

        write_json_atomic(&path, &store)?;
        Ok(active)
    })
}

// ---------------------------------------------------------------------------
// Combos aprendidos (dentro de combo-extras.json)
// ---------------------------------------------------------------------------

pub fn combo_extras_path(dir: &Path) -> PathBuf {
    dir.join(COMBO_EXTRAS_FILE)
}

/// Claves y valores por defecto de `combo-extras` en Electron. Se usan solo
/// cuando el archivo no existe; nunca se descartan claves ya presentes.
fn default_combo_extras_object() -> serde_json::Map<String, Value> {
    let mut map = serde_json::Map::new();
    map.insert(
        "seenHashes".to_string(),
        Value::Object(serde_json::Map::new()),
    );
    map.insert(
        "customNotes".to_string(),
        Value::Object(serde_json::Map::new()),
    );
    map.insert("learnedCombos".to_string(), Value::Array(Vec::new()));
    map.insert("idsMigrated".to_string(), Value::Bool(false));
    map.insert(
        "pendingNews".to_string(),
        Value::Object(serde_json::Map::new()),
    );
    map.insert(
        "newHashes".to_string(),
        Value::Object(serde_json::Map::new()),
    );
    map
}

/// Devuelve `learnedCombos` sin modificar el archivo. Un archivo inexistente
/// equivale a una lista vacía.
pub fn load_learned(dir: &Path) -> Result<Vec<String>, StorageError> {
    let path = combo_extras_path(dir);
    let value = match read_json_value(&path)? {
        Some(value) => value,
        None => return Ok(Vec::new()),
    };

    let object = value
        .as_object()
        .ok_or_else(|| StorageError::InvalidStructure {
            file: COMBO_EXTRAS_FILE.to_string(),
            detail: "la raíz no es un objeto JSON".to_string(),
        })?;

    match object.get("learnedCombos") {
        None => Ok(Vec::new()),
        Some(Value::Array(items)) => items
            .iter()
            .map(|item| {
                item.as_str().map(|text| text.to_string()).ok_or_else(|| {
                    StorageError::InvalidStructure {
                        file: COMBO_EXTRAS_FILE.to_string(),
                        detail: "learnedCombos contiene elementos que no son strings".to_string(),
                    }
                })
            })
            .collect(),
        Some(_) => Err(StorageError::InvalidStructure {
            file: COMBO_EXTRAS_FILE.to_string(),
            detail: "learnedCombos no es un array".to_string(),
        }),
    }
}

/// Alterna un id dentro de `combo-extras.json` conservando **todas** las demás
/// claves (incluidas las desconocidas, como `customCombos`).
pub fn toggle_learned_in(dir: &Path, id: &str) -> Result<bool, StorageError> {
    if id.trim().is_empty() {
        return Err(StorageError::InvalidInput(
            "el id de combo aprendido no puede estar vacío".to_string(),
        ));
    }

    with_lock(|| {
        let path = combo_extras_path(dir);
        let mut root = match read_json_value(&path)? {
            Some(value) => value,
            // Réplica de los `defaults` de electron-store (`ipc-handlers.ts:24-36`).
            None => Value::Object(default_combo_extras_object()),
        };

        let object = root
            .as_object_mut()
            .ok_or_else(|| StorageError::InvalidStructure {
                file: COMBO_EXTRAS_FILE.to_string(),
                detail: "la raíz no es un objeto JSON".to_string(),
            })?;

        let mut learned: Vec<String> = match object.get("learnedCombos") {
            None => Vec::new(),
            Some(Value::Array(items)) => {
                let mut collected = Vec::with_capacity(items.len());
                for item in items {
                    match item.as_str() {
                        Some(text) => collected.push(text.to_string()),
                        None => {
                            return Err(StorageError::InvalidStructure {
                                file: COMBO_EXTRAS_FILE.to_string(),
                                detail: "learnedCombos contiene elementos que no son strings"
                                    .to_string(),
                            })
                        }
                    }
                }
                collected
            }
            Some(_) => {
                return Err(StorageError::InvalidStructure {
                    file: COMBO_EXTRAS_FILE.to_string(),
                    detail: "learnedCombos no es un array".to_string(),
                })
            }
        };

        let active = if learned.iter().any(|existing| existing.as_str() == id) {
            learned.retain(|existing| existing.as_str() != id);
            false
        } else {
            learned.push(id.to_string());
            true
        };

        object.insert(
            "learnedCombos".to_string(),
            Value::Array(learned.into_iter().map(Value::String).collect()),
        );

        write_json_atomic(&path, &root)?;
        Ok(active)
    })
}

// ---------------------------------------------------------------------------
// Preferencias
// ---------------------------------------------------------------------------

pub fn user_prefs_path(dir: &Path) -> PathBuf {
    dir.join(USER_PREFS_FILE)
}

/// Lee `user-prefs.json`. Un archivo inexistente devuelve los valores por
/// defecto del contrato; un archivo corrupto produce error.
pub fn load_user_prefs(dir: &Path) -> Result<UserPrefs, StorageError> {
    let mut prefs = read_json::<UserPrefs>(&user_prefs_path(dir))?.unwrap_or_default();
    if let Some(rank) = prefs.rank_data.as_mut() {
        rank.ewgf_api_key = rank.ewgf_api_key.take().and_then(|stored| unseal_ewgf_key(&stored));
    }
    Ok(prefs)
}

/// Prefijo de la clave ewgf cifrada en `user-prefs.json`. Sin él, el valor es el legado en claro.
const EWGF_KEY_PREFIX: &str = "dpapi:";

/// Cifra `ewgfApiKey` de un rankData antes de escribirlo en disco.
fn seal_ewgf_key(mut rank: Value) -> Result<Value, StorageError> {
    let key = rank.get("ewgfApiKey").and_then(Value::as_str).unwrap_or("").to_string();
    if key.is_empty() || key.starts_with(EWGF_KEY_PREFIX) {
        return Ok(rank);
    }
    let sealed = crate::discord::dpapi_protect(key.as_bytes()).map_err(|detail| StorageError::Serialize {
        file: USER_PREFS_FILE.to_string(),
        detail: format!("no se pudo cifrar la clave ewgf: {detail}"),
    })?;
    rank["ewgfApiKey"] = Value::String(format!("{EWGF_KEY_PREFIX}{}", hex_encode(&sealed)));
    Ok(rank)
}

/// Devuelve la clave en claro. `None` si no se puede descifrar (otra cuenta de Windows o archivo alterado).
fn unseal_ewgf_key(stored: &str) -> Option<String> {
    let Some(hex) = stored.strip_prefix(EWGF_KEY_PREFIX) else {
        return Some(stored.to_string());
    };
    let plain = crate::discord::dpapi_unprotect(&hex_decode(hex)?).ok()?;
    String::from_utf8(plain).ok()
}

fn hex_encode(bytes: &[u8]) -> String {
    bytes.iter().map(|b| format!("{b:02x}")).collect()
}

fn hex_decode(text: &str) -> Option<Vec<u8>> {
    if text.len() % 2 != 0 {
        return None;
    }
    (0..text.len())
        .step_by(2)
        .map(|i| u8::from_str_radix(text.get(i..i + 2)?, 16).ok())
        .collect()
}


// ---------------------------------------------------------------------------
// Escritura validada de preferencias (F4.6.3)
// ---------------------------------------------------------------------------

/// Claves que el renderer puede modificar mediante `set_user_pref`.
///
/// Se derivan de los usos reales de `src/renderer` (`overlayStore.ts` y
/// `Onboarding.tsx`), no de todos los campos de [`UserPrefs`]. Las claves que
/// solo escribe el proceso main de Electron (hotkeys, práctica, Discord…)
/// quedan fuera hasta que exista un comando específico para ellas.
pub const WRITABLE_PREF_KEYS: [&str; 14] = [
    "theme",
    "language",
    "tekkenId",
    "recentCombos",
    "rankData",
    "uiScale",
    "customBannerUrl",
    "onboarded",
    "lastCharacter",
    "restoreLastView",
    "alwaysShowActions",
    "oled",
    "compactList",
    "soundFeedback",
];

/// Temas admitidos por la UI. `rosa` se conserva como alias legacy
/// (`overlayStore.ts`: `LEGACY_THEME`).
const VALID_THEMES: [&str; 5] = ["dorado", "azul", "rojo", "verde", "rosa"];
const VALID_LANGUAGES: [&str; 3] = ["es", "en", "pt"];
/// `addRecentCombo` recorta a 10 elementos (`overlayStore.ts`).
const MAX_RECENT_COMBOS: usize = 10;
/// Límite documentado en `UserPrefsSchema` («Máx. 1.25»).
const MAX_UI_SCALE: f64 = 1.25;

fn invalid_input(detail: impl Into<String>) -> StorageError {
    StorageError::InvalidInput(detail.into())
}

/// Valida una clave y un valor de preferencia antes de escribir.
///
/// No aplica conversiones ni defaults: un tipo incorrecto, un valor fuera de
/// rango o una clave no admitida producen error y el archivo queda intacto.
pub fn validate_user_pref(key: &str, value: &Value) -> Result<(), StorageError> {
    // Lista autoritativa de claves: el `match` siguiente valida el tipo de cada
    // una, pero ninguna clave puede colarse si no está en esta lista.
    if !WRITABLE_PREF_KEYS.contains(&key) {
        return Err(invalid_input(format!(
            "clave de preferencia no admitida: \"{key}\""
        )));
    }

    match key {
        "theme" => {
            let text = value
                .as_str()
                .ok_or_else(|| invalid_input("theme debe ser texto"))?;
            if !VALID_THEMES.contains(&text) {
                return Err(invalid_input(format!(
                    "theme no admitido: \"{text}\" (válidos: {})",
                    VALID_THEMES.join(", ")
                )));
            }
        }
        "language" => {
            let text = value
                .as_str()
                .ok_or_else(|| invalid_input("language debe ser texto"))?;
            if !VALID_LANGUAGES.contains(&text) {
                return Err(invalid_input(format!(
                    "language no admitido: \"{text}\" (válidos: {})",
                    VALID_LANGUAGES.join(", ")
                )));
            }
        }
        "tekkenId" | "lastCharacter" | "customBannerUrl" => {
            if !value.is_string() {
                return Err(invalid_input(format!("{key} debe ser texto")));
            }
        }
        "recentCombos" => {
            let items = value
                .as_array()
                .ok_or_else(|| invalid_input("recentCombos debe ser un array"))?;
            if items.len() > MAX_RECENT_COMBOS {
                return Err(invalid_input(format!(
                    "recentCombos admite como máximo {MAX_RECENT_COMBOS} elementos (recibidos: {})",
                    items.len()
                )));
            }
            if let Some(index) = items.iter().position(|item| !item.is_object()) {
                return Err(invalid_input(format!(
                    "recentCombos[{index}] debe ser un objeto de combo"
                )));
            }
        }
        "rankData" => {
            if !value.is_null() {
                serde_json::from_value::<RankData>(value.clone()).map_err(|err| {
                    invalid_input(format!("rankData no tiene el formato esperado: {err}"))
                })?;
            }
        }
        "uiScale" => {
            let scale = value
                .as_f64()
                .ok_or_else(|| invalid_input("uiScale debe ser un número"))?;
            if !scale.is_finite() || scale <= 0.0 || scale > MAX_UI_SCALE {
                return Err(invalid_input(format!(
                    "uiScale debe ser un número finito mayor que 0 y menor o igual que {MAX_UI_SCALE}"
                )));
            }
        }
        "onboarded" | "restoreLastView" | "alwaysShowActions" | "oled" | "compactList"
        | "soundFeedback" => {
            if !value.is_boolean() {
                return Err(invalid_input(format!("{key} debe ser booleano")));
            }
        }
        _ => {
            return Err(invalid_input(format!(
                "clave de preferencia no admitida: \"{key}\""
            )));
        }
    }
    Ok(())
}

/// Actualiza una única preferencia validada sin sobrescribir las demás.
///
/// - Si `user-prefs.json` no existe, parte de los valores por defecto.
/// - Si el archivo está corrupto o su raíz no es un objeto, devuelve error y no
///   lo sobrescribe.
/// - Las claves desconocidas ya presentes en el archivo se conservan.
/// - La escritura es la atómica de [`write_json_atomic`], bajo el bloqueo
///   global que serializa las secuencias lectura-modificación-escritura.
pub fn set_user_pref_in(dir: &Path, key: &str, value: Value) -> Result<(), StorageError> {
    validate_user_pref(key, &value)?;
    write_pref_value(dir, key, value)
}

/// Persiste un valor ya validado en una única clave.
///
/// No comprueba la lista de claves admitidas: debe usarla solo el código que
/// ya aplicó su propia validación (por ejemplo, `set_hotkeys_in`).
pub fn write_pref_value(dir: &Path, key: &str, value: Value) -> Result<(), StorageError> {
    let value = if key == "rankData" { seal_ewgf_key(value)? } else { value };
    with_lock(|| {
        let path = user_prefs_path(dir);
        let mut root = match read_json_value(&path)? {
            Some(value) => value,
            None => serde_json::to_value(UserPrefs::default()).map_err(|err| {
                StorageError::Serialize {
                    file: USER_PREFS_FILE.to_string(),
                    detail: err.to_string(),
                }
            })?,
        };

        let object = root
            .as_object_mut()
            .ok_or_else(|| StorageError::InvalidStructure {
                file: USER_PREFS_FILE.to_string(),
                detail: "la raíz no es un objeto JSON".to_string(),
            })?;

        object.insert(key.to_string(), value);

        // El resultado completo debe seguir siendo compatible con el modelo:
        // así un archivo con otros campos incompatibles no se «arregla» a medias.
        serde_json::from_value::<UserPrefs>(root.clone()).map_err(|err| {
            StorageError::Deserialize {
                file: USER_PREFS_FILE.to_string(),
                detail: err.to_string(),
            }
        })?;

        write_json_atomic(&path, &root)
    })
}

/// Persiste el mapa de atajos ya validado por `hotkeys.rs`.
///
/// `hotkeys` NO se añade a `WRITABLE_PREF_KEYS`: solo puede escribirse mediante
/// `set_hotkey`, que mantiene los invariantes (defaults, sin duplicados y
/// registro global coherente).
pub fn set_hotkeys_in(dir: &Path, hotkeys: &HashMap<String, String>) -> Result<(), StorageError> {
    let value = serde_json::to_value(hotkeys).map_err(|err| StorageError::Serialize {
        file: USER_PREFS_FILE.to_string(),
        detail: err.to_string(),
    })?;
    write_pref_value(dir, "hotkeys", value)
}

// ---------------------------------------------------------------------------
// Notas personalizadas y noticias pendientes (combo-extras.json) — F4.7.2
// ---------------------------------------------------------------------------

/// Lee el objeto `customNotes` de `combo-extras.json` sin modificarlo.
///
/// Un archivo inexistente equivale a un mapa vacío; un archivo corrupto o con
/// estructura incompatible es un error (no se fabrican datos).
pub fn load_custom_notes(dir: &Path) -> Result<HashMap<String, String>, StorageError> {
    let path = combo_extras_path(dir);
    let value = match read_json_value(&path)? {
        Some(value) => value,
        None => return Ok(HashMap::new()),
    };

    let object = value
        .as_object()
        .ok_or_else(|| StorageError::InvalidStructure {
            file: COMBO_EXTRAS_FILE.to_string(),
            detail: "la raíz no es un objeto JSON".to_string(),
        })?;

    match object.get("customNotes") {
        None => Ok(HashMap::new()),
        Some(Value::Object(map)) => map
            .iter()
            .map(|(key, value)| {
                value
                    .as_str()
                    .map(|text| (key.clone(), text.to_string()))
                    .ok_or_else(|| StorageError::InvalidStructure {
                        file: COMBO_EXTRAS_FILE.to_string(),
                        detail: "customNotes contiene valores que no son texto".to_string(),
                    })
            })
            .collect(),
        Some(_) => Err(StorageError::InvalidStructure {
            file: COMBO_EXTRAS_FILE.to_string(),
            detail: "customNotes no es un objeto".to_string(),
        }),
    }
}

/// Guarda o borra la nota de un combo replicando `save-custom-note` de Electron.
///
/// - `note.trim()` no vacío: fija `customNotes[comboId] = note.trim()`.
/// - `note.trim()` vacío: elimina la entrada.
///
/// Conserva todas las demás claves de `combo-extras.json` (incluidas las
/// desconocidas). La escritura es atómica y bajo el bloqueo global.
pub fn save_custom_note_in(dir: &Path, combo_id: &str, note: &str) -> Result<(), StorageError> {
    if combo_id.trim().is_empty() {
        return Err(StorageError::InvalidInput(
            "el id de combo no puede estar vacío".to_string(),
        ));
    }

    with_lock(|| {
        let path = combo_extras_path(dir);
        let mut root = match read_json_value(&path)? {
            Some(value) => value,
            None => Value::Object(default_combo_extras_object()),
        };

        let object = root
            .as_object_mut()
            .ok_or_else(|| StorageError::InvalidStructure {
                file: COMBO_EXTRAS_FILE.to_string(),
                detail: "la raíz no es un objeto JSON".to_string(),
            })?;

        let notes_value = object
            .entry("customNotes".to_string())
            .or_insert_with(|| Value::Object(serde_json::Map::new()));
        let notes = notes_value
            .as_object_mut()
            .ok_or_else(|| StorageError::InvalidStructure {
                file: COMBO_EXTRAS_FILE.to_string(),
                detail: "customNotes no es un objeto".to_string(),
            })?;

        let trimmed = note.trim();
        if trimmed.is_empty() {
            notes.remove(combo_id);
        } else {
            notes.insert(combo_id.to_string(), Value::String(trimmed.to_string()));
        }

        write_json_atomic(&path, &root)
    })
}

/// Lee el objeto `pendingNews` de `combo-extras.json` sin modificarlo.
///
/// Un archivo inexistente equivale a un mapa vacío. Los valores se exponen como
/// `u64` (número de combos nuevos pendientes por personaje); un valor que no sea
/// un entero no negativo produce error de estructura.
pub fn load_pending_news(dir: &Path) -> Result<HashMap<String, u64>, StorageError> {
    let path = combo_extras_path(dir);
    let value = match read_json_value(&path)? {
        Some(value) => value,
        None => return Ok(HashMap::new()),
    };

    let object = value
        .as_object()
        .ok_or_else(|| StorageError::InvalidStructure {
            file: COMBO_EXTRAS_FILE.to_string(),
            detail: "la raíz no es un objeto JSON".to_string(),
        })?;

    match object.get("pendingNews") {
        None => Ok(HashMap::new()),
        Some(Value::Object(map)) => map
            .iter()
            .map(|(key, value)| {
                value
                    .as_u64()
                    .map(|count| (key.clone(), count))
                    .ok_or_else(|| StorageError::InvalidStructure {
                        file: COMBO_EXTRAS_FILE.to_string(),
                        detail: "pendingNews contiene valores que no son enteros no negativos"
                            .to_string(),
                    })
            })
            .collect(),
        Some(_) => Err(StorageError::InvalidStructure {
            file: COMBO_EXTRAS_FILE.to_string(),
            detail: "pendingNews no es un objeto".to_string(),
        }),
    }
}

/// Entrega las novedades pendientes **y las marca como consumidas** (M1-A).
///
/// Devuelve el mapa completo de `pendingNews` tal como estaba y deja todos los
/// conteos a 0 en una sola escritura atómica. Es idempotente: la segunda
/// llamada devuelve el mapa con ceros y no escribe nada.
///
/// Diferencia deliberada con `get-pending-news` de Electron, que solo leía: el
/// renderer pide las novedades una única vez al arrancar para mostrar el aviso
/// agregado. Si el backend no marcara esos conteos como vistos, el mismo aviso
/// reaparecería en cada inicio (fallo real: `"Miary Zo": 30` heredado del sync
/// de Electron, que el puerto Tauri nunca consumía).
///
/// `newHashes` **no** se toca aquí: los hashes siguen disponibles para el badge
/// NUEVO de `fetch_combos`, que los consume al abrir el personaje.
pub fn take_pending_news_in(dir: &Path) -> Result<HashMap<String, u64>, StorageError> {
    with_lock(|| {
        let path = combo_extras_path(dir);
        let Some(value) = read_json_value(&path)? else {
            return Ok(HashMap::new());
        };

        let mut root = value;
        let object = root.as_object_mut().ok_or_else(|| StorageError::InvalidStructure {
            file: COMBO_EXTRAS_FILE.to_string(),
            detail: "la raíz no es un objeto JSON".to_string(),
        })?;

        let mut news: HashMap<String, u64> = HashMap::new();
        let mut changed = false;

        if let Some(Value::Object(map)) = object.get_mut("pendingNews") {
            for (character, entry) in map.iter_mut() {
                let count = entry.as_u64().ok_or_else(|| StorageError::InvalidStructure {
                    file: COMBO_EXTRAS_FILE.to_string(),
                    detail: "pendingNews contiene valores que no son enteros no negativos"
                        .to_string(),
                })?;
                news.insert(character.clone(), count);
                if count > 0 {
                    *entry = Value::from(0u64);
                    changed = true;
                }
            }
        } else if object.contains_key("pendingNews") {
            return Err(StorageError::InvalidStructure {
                file: COMBO_EXTRAS_FILE.to_string(),
                detail: "pendingNews no es un objeto".to_string(),
            });
        }

        if changed {
            write_json_atomic(&path, &root)?;
        }
        Ok(news)
    })
}

/// Consume las novedades pendientes de un personaje (equivalente a limpiar
/// `pendingNews[character]` y `newHashes[character]` en el fetch de Electron).
///
/// Devuelve `(conteo previo, ids de combos nuevos)` y deja el conteo a 0 y
/// sin entrada en `newHashes`. Es idempotente: una segunda llamada devuelve
/// `(0, [])` sin escribir. Si `combo-extras.json` no existe devuelve
/// `(0, [])` sin crearlo. Conserva intactas todas las demás claves y
/// personajes. El conteo solo se pone a 0 si era > 0, igual que Electron.
pub fn consume_pending_news_in(
    dir: &Path,
    character: &str,
) -> Result<(u64, Vec<String>), StorageError> {
    if character.trim().is_empty() {
        return Err(StorageError::InvalidInput(
            "el personaje de pendingNews no puede estar vacío".to_string(),
        ));
    }

    with_lock(|| {
        let path = combo_extras_path(dir);
        let Some(value) = read_json_value(&path)? else {
            return Ok((0, Vec::new()));
        };

        let mut root = value;
        let object = root.as_object_mut().ok_or_else(|| StorageError::InvalidStructure {
            file: COMBO_EXTRAS_FILE.to_string(),
            detail: "la raíz no es un objeto JSON".to_string(),
        })?;

        let mut count: u64 = 0;
        let mut changed = false;

        if let Some(Value::Object(map)) = object.get_mut("pendingNews") {
            if let Some(existing) = map.get_mut(character) {
                count = existing.as_u64().ok_or_else(|| StorageError::InvalidStructure {
                    file: COMBO_EXTRAS_FILE.to_string(),
                    detail: "pendingNews contiene valores que no son enteros no negativos"
                        .to_string(),
                })?;
                if count > 0 {
                    *existing = Value::from(0u64);
                    changed = true;
                }
            }
        } else if object.contains_key("pendingNews") {
            return Err(StorageError::InvalidStructure {
                file: COMBO_EXTRAS_FILE.to_string(),
                detail: "pendingNews no es un objeto".to_string(),
            });
        }

        let mut new_ids: Vec<String> = Vec::new();
        if let Some(Value::Object(map)) = object.get_mut("newHashes") {
            if let Some(Value::Array(items)) = map.remove(character) {
                changed = true;
                new_ids = items
                    .iter()
                    .filter_map(|item| item.as_str().map(|text| text.to_string()))
                    .collect();
            }
        } else if object.contains_key("newHashes") {
            return Err(StorageError::InvalidStructure {
                file: COMBO_EXTRAS_FILE.to_string(),
                detail: "newHashes no es un objeto".to_string(),
            });
        }

        if changed {
            write_json_atomic(&path, &root)?;
        }
        Ok((count, new_ids))
    })
}

/// Registra las novedades de una sincronización completa en **una sola**
/// escritura atómica (M1-A).
///
/// Cada entrada es `(personaje, huellas nuevas)`: fija
/// `pendingNews[personaje] = huellas.len()` y `newHashes[personaje]` a esas
/// huellas (o elimina la clave si no hay ninguna). Sobrescribe solo los
/// personajes presentes en `entries`, incluso con cero novedades, y conserva
/// intactos los demás personajes, `seenHashes`, notas y combos propios.
/// Idempotente: repetir la misma llamada deja el archivo igual.
pub fn record_pending_news_batch_in(
    dir: &Path,
    entries: &[(String, Vec<String>)],
) -> Result<(), StorageError> {
    for (character, _) in entries {
        if character.trim().is_empty() {
            return Err(StorageError::InvalidInput(
                "el personaje de pendingNews no puede estar vacío".to_string(),
            ));
        }
    }

    with_lock(|| {
        let path = combo_extras_path(dir);
        let mut root = match read_json_value(&path)? {
            Some(value) => value,
            None => Value::Object(default_combo_extras_object()),
        };
        let object = root.as_object_mut().ok_or_else(|| StorageError::InvalidStructure {
            file: COMBO_EXTRAS_FILE.to_string(),
            detail: "la raíz no es un objeto JSON".to_string(),
        })?;

        for (character, new_ids) in entries {
            let pending = object
                .entry("pendingNews".to_string())
                .or_insert_with(|| Value::Object(serde_json::Map::new()));
            let pending_map =
                pending
                    .as_object_mut()
                    .ok_or_else(|| StorageError::InvalidStructure {
                        file: COMBO_EXTRAS_FILE.to_string(),
                        detail: "pendingNews no es un objeto".to_string(),
                    })?;
            pending_map.insert(character.clone(), Value::from(new_ids.len() as u64));

            let hashes = object
                .entry("newHashes".to_string())
                .or_insert_with(|| Value::Object(serde_json::Map::new()));
            let hashes_map = hashes.as_object_mut().ok_or_else(|| StorageError::InvalidStructure {
                file: COMBO_EXTRAS_FILE.to_string(),
                detail: "newHashes no es un objeto".to_string(),
            })?;
            if new_ids.is_empty() {
                hashes_map.remove(character);
            } else {
                hashes_map.insert(
                    character.clone(),
                    Value::Array(new_ids.iter().cloned().map(Value::String).collect()),
                );
            }
        }

        write_json_atomic(&path, &root)
    })
}

/// Registra las novedades detectadas para un personaje tras una sincronización
/// (equivalente a fijar `pendingNews[character]` y `newHashes[character]` en
/// el sync de Electron). Sobrescribe solo ese personaje, incluso con cero
/// novedades, y conserva intactos los demás personajes y claves.
pub fn record_pending_news_in(
    dir: &Path,
    character: &str,
    new_ids: &[String],
) -> Result<(), StorageError> {
    record_pending_news_batch_in(dir, &[(character.to_string(), new_ids.to_vec())])
}

// ---------------------------------------------------------------------------
// F4.19-B — Imágenes propias del Perfil del jugador.
//
// Se guardan como data URL en un archivo aparte (`custom-image-<slot>.txt`),
// nunca dentro de `user-prefs.json`: una imagen de hasta 2 MiB en el JSON de
// preferencias lo haría ilegible y lento. El PNG/JPG/WebP original del usuario
// no se copia a ningún otro sitio: solo se persiste la representación elegida.
// ---------------------------------------------------------------------------

/// Huecos admitidos para imagen propia: fondo del banner y retrato.
pub const CUSTOM_IMAGE_SLOTS: [&str; 2] = ["banner", "portrait"];

/// Tamaño máximo de la imagen decodificada (2 MiB), igual que en el renderer
/// (`bannerLookup.ts: MAX_CUSTOM_IMAGE_BYTES`).
pub const MAX_CUSTOM_IMAGE_BYTES: usize = 2 * 1024 * 1024;

/// Prefijos data URL admitidos (el `;base64,` se comprueba aparte).
const CUSTOM_IMAGE_PREFIXES: [&str; 3] = ["data:image/png", "data:image/jpeg", "data:image/webp"];

fn custom_image_path(dir: &Path, slot: &str) -> Result<PathBuf, StorageError> {
    if !CUSTOM_IMAGE_SLOTS.contains(&slot) {
        return Err(invalid_input(format!(
            "hueco de imagen no admitido: \"{slot}\" (válidos: {})",
            CUSTOM_IMAGE_SLOTS.join(", ")
        )));
    }
    Ok(dir.join(format!("custom-image-{slot}.txt")))
}

/// Valida una data URL de imagen: tipo admitido, base64 válido y tamaño.
pub fn validate_custom_image_data_url(data_url: &str) -> Result<(), StorageError> {
    let (meta, payload) = data_url
        .split_once(";base64,")
        .ok_or_else(|| invalid_input("la imagen debe ser una data URL base64"))?;

    if !CUSTOM_IMAGE_PREFIXES.contains(&meta) {
        return Err(invalid_input(format!(
            "tipo de imagen no admitido: \"{meta}\" (válidos: png, jpeg, webp)"
        )));
    }
    if payload.is_empty()
        || !payload
            .bytes()
            .all(|b| b.is_ascii_alphanumeric() || b == b'+' || b == b'/' || b == b'=')
    {
        return Err(invalid_input("el contenido base64 no es válido"));
    }

    // Longitud decodificada aproximada: 3 bytes por cada 4 caracteres base64,
    // sin contar el relleno final.
    let padding = payload.bytes().rev().take_while(|b| *b == b'=').count().min(2);
    let decoded = payload.len() / 4 * 3 - padding;
    if decoded == 0 || decoded > MAX_CUSTOM_IMAGE_BYTES {
        return Err(invalid_input(format!(
            "la imagen debe ocupar entre 1 y {MAX_CUSTOM_IMAGE_BYTES} bytes"
        )));
    }
    Ok(())
}

/// Guarda (o reemplaza) la imagen propia de `slot` en `dir`.
pub fn save_custom_image_in(dir: &Path, slot: &str, data_url: &str) -> Result<(), StorageError> {
    let path = custom_image_path(dir, slot)?;
    validate_custom_image_data_url(data_url)?;
    with_lock(|| write_bytes_atomic(&path, data_url.as_bytes()))
}

/// Devuelve la imagen propia guardada, si existe. Un archivo corrupto (que ya
/// no valida) se trata como ausente en lugar de romper el arranque.
pub fn load_custom_image_in(dir: &Path, slot: &str) -> Result<Option<String>, StorageError> {
    let path = custom_image_path(dir, slot)?;
    match fs::read_to_string(&path) {
        Ok(text) if validate_custom_image_data_url(&text).is_ok() => Ok(Some(text)),
        Ok(_) => Ok(None),
        Err(err) if err.kind() == std::io::ErrorKind::NotFound => Ok(None),
        Err(err) => Err(StorageError::Io {
            file: file_label(&path),
            detail: err.to_string(),
        }),
    }
}

/// Elimina la imagen propia de `slot` (volver al valor predeterminado).
pub fn clear_custom_image_in(dir: &Path, slot: &str) -> Result<(), StorageError> {
    let path = custom_image_path(dir, slot)?;
    match fs::remove_file(&path) {
        Ok(()) => Ok(()),
        Err(err) if err.kind() == std::io::ErrorKind::NotFound => Ok(()),
        Err(err) => Err(StorageError::Io {
            file: file_label(&path),
            detail: err.to_string(),
        }),
    }
}
