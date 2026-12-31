//! Biblioteca de combos, caché local y transformación de la fuente (F4.6.8/4.6.8.1).
//!
//! Identificadores deterministas (idénticos a `src/shared/comboHash.ts`), parser
//! puro de HTML, caché versionada con escritura atómica, estados de biblioteca y
//! apoyo a la sincronización HTTP implementada en `http_client.rs`.

use std::collections::{HashMap, HashSet};
use std::path::{Path, PathBuf};
use std::time::{SystemTime, UNIX_EPOCH};

use serde::{Deserialize, Serialize};
use serde_json::{Map, Value};

use crate::http_client;
use crate::models::Combo;
use crate::storage::{self, StorageError};

pub const COMBO_CACHE_FILE: &str = "combo-cache.json";
pub const CACHE_SCHEMA_VERSION: u32 = 1;
pub const CACHE_TTL_MS: u64 = 24 * 60 * 60 * 1000;
pub const SOURCE_URL: &str = "https://tekken8combo.kagewebsite.com/all-combos/";
pub const SOURCE_HOST: &str = "tekken8combo.kagewebsite.com";

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct CacheEntry {
    pub data: Vec<Combo>,
    pub fetched_at: u64,
    pub schema_version: u32,
}

#[derive(Debug, Clone, Default, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct CacheStore {
    #[serde(default)]
    pub combos: HashMap<String, CacheEntry>,
    #[serde(default)]
    pub slugs: HashMap<String, String>,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize)]
#[serde(rename_all = "snake_case")]
pub enum LibraryState {
    NotLoaded,
    LoadingCache,
    LoadedCache,
    Syncing,
    Synced,
    Offline,
    Error,
    Stale,
}

#[derive(Debug, Clone)]
pub struct CachedLibrary {
    pub combos: Vec<Combo>,
    pub fetched_at: u64,
    pub fresh: bool,
}

pub fn cache_path(dir: &Path) -> PathBuf {
    dir.join(COMBO_CACHE_FILE)
}

pub fn now_ms() -> u64 {
    SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map(|duration| duration.as_millis() as u64)
        .unwrap_or(0)
}

/// djb2 de 32 bits sobre unidades UTF-16, idéntico a `hashString` de
/// `src/shared/comboHash.ts` (incluye el `| 0` y `>>> 0` de JavaScript).
pub fn hash_string(value: &str) -> String {
    let mut hash: u32 = 5381;
    for unit in value.encode_utf16() {
        hash = hash.wrapping_mul(33).wrapping_add(u32::from(unit));
    }
    format!("{hash:x}")
}

/// Huella de contenido de un combo para detectar novedades frente a la caché
/// previa a una sincronización (M1). Une los campos estables del combo con un
/// separador de unidad y aplica el mismo djb2 de `hash_string`. No pretende
/// ser compatible con los `seenHashes` heredados de Electron: la detección de
/// novedades de Tauri compara siempre contra su propia caché anterior, así
/// que la primera sincronización tras migrar no genera novedades falsas por
/// diferencias de formato de hash.
pub fn combo_fingerprint(combo: &Combo) -> String {
    let difficulty = match combo.difficulty {
        Some(crate::models::Difficulty::Facil) => "facil",
        Some(crate::models::Difficulty::Media) => "media",
        Some(crate::models::Difficulty::Dificil) => "dificil",
        None => "",
    };
    let identity = format!(
        "{}\u{1f}{}\u{1f}{}\u{1f}{}\u{1f}{}\u{1f}{}\u{1f}{}\u{1f}{}\u{1f}{}\u{1f}{}",
        combo.id,
        combo.character,
        combo.notation,
        combo.damage,
        combo.hits,
        combo.version,
        combo.creator,
        combo.source.as_deref().unwrap_or(""),
        difficulty,
        combo.tags.join(","),
    );
    hash_string(&identity)
}

/// Huellas de los combos que **no** estaban en la caché anterior (M1-A).
///
/// Compara por contenido (`combo_fingerprint`), no por `id`: un combo repetido
/// en dos sincronizaciones produce la misma huella y por tanto **no** vuelve a
/// contar como novedad. Si la caché previa está vacía, todos los combos son
/// nuevos, que es exactamente lo que corresponde a la primera sincronización.
pub fn new_fingerprints(previous: &HashSet<String>, combos: &[Combo]) -> Vec<String> {
    combos
        .iter()
        .map(combo_fingerprint)
        .filter(|fingerprint| !previous.contains(fingerprint))
        .collect()
}

/// `makeComboId` de `src/shared/comboHash.ts`: `<personaje>-<hash>`, sin espacios.
pub fn make_combo_id(character: &str, notation: &str, creator: &str) -> String {
    let prefix = character
        .trim()
        .to_lowercase()
        .replace(char::is_whitespace, "-");
    let identity = format!(
        "{}|{}|{}",
        collapse_spaces(character).to_lowercase(),
        remove_spaces(notation).to_lowercase(),
        collapse_spaces(creator).to_lowercase()
    );
    format!("{prefix}-{}", hash_string(&identity))
}

fn collapse_spaces(value: &str) -> String {
    value.split_whitespace().collect::<Vec<_>>().join(" ")
}

fn remove_spaces(value: &str) -> String {
    value.chars().filter(|c| !c.is_whitespace()).collect()
}

fn decode_entities(text: &str) -> String {
    text.replace("&nbsp;", " ")
        .replace("&amp;", "&")
        .replace("&lt;", "<")
        .replace("&gt;", ">")
        .replace("&quot;", "\"")
        .replace("&#39;", "'")
}

fn strip_tags(text: &str) -> String {
    let mut out = String::with_capacity(text.len());
    let mut inside = false;
    for ch in text.chars() {
        match ch {
            '<' => inside = true,
            '>' => inside = false,
            _ if !inside => out.push(ch),
            _ => {}
        }
    }
    decode_entities(&out).trim().to_string()
}

fn attr(block: &str, marker: &str) -> Option<String> {
    let start = block.find(marker)? + marker.len();
    let rest = &block[start..];
    let quote_char = rest.chars().next()?;
    if quote_char != '"' && quote_char != '\'' {
        return None;
    }
    let end = rest[1..].find(quote_char)? + 1;
    Some(rest[1..end].to_string())
}

/// Extrae bloques `<li class="combo-item ...">` con balance de `<li>`/`</li>`
/// para no confundir los `<li>` internos del menú de compartir.
fn combo_blocks(html: &str) -> Vec<&str> {
    let mut blocks = Vec::new();
    let mut cursor = 0usize;
    while let Some(offset) = html[cursor..].find("<li class=\"combo-item") {
        let start = cursor + offset;
        // Solo se avanza con índices devueltos por `find`, que siempre caen en
        // límites de carácter. Nunca se recorre byte a byte: el HTML contiene
        // caracteres multibyte (por ejemplo «►») y eso provocaría un panic.
        let mut search = start;
        let mut depth = 0i32;
        let mut end = None;
        loop {
            let next_open = html[search..].find("<li").map(|index| search + index);
            let next_close = html[search..].find("</li>").map(|index| search + index);
            match (next_open, next_close) {
                (Some(open), Some(close)) if open < close => {
                    depth += 1;
                    search = open + 3;
                }
                (_, Some(close)) => {
                    depth -= 1;
                    search = close + 5;
                    if depth == 0 {
                        end = Some(search);
                        break;
                    }
                }
                (Some(open), None) => {
                    depth += 1;
                    search = open + 3;
                }
                (None, None) => break,
            }
        }
        match end {
            Some(finish) => {
                blocks.push(&html[start..finish]);
                cursor = finish;
            }
            None => break,
        }
    }
    blocks
}

fn tag_content(block: &str, marker: &str) -> Option<String> {
    let start = block.find(marker)? + marker.len();
    let gt = block[start..].find('>')? + start + 1;
    let close = block[gt..].find("</p>")? + gt;
    Some(strip_tags(&block[gt..close]))
}

fn badge_info(block: &str) -> (u64, u64, String, Vec<String>) {
    let mut hits = 0;
    let mut damage = 0;
    let mut version = String::new();
    let mut tags: Vec<String> = Vec::new();

    if let Some(start) = block.find("<p class=\"comboBadges\"") {
        let section_end = block[start..]
            .find("</p>")
            .map(|offset| start + offset)
            .unwrap_or(block.len());
        let section = &block[start..section_end];
        let mut cursor = 0usize;
        while let Some(offset) = section[cursor..].find("<span") {
            let span_start = cursor + offset;
            let span_end = section[span_start..]
                .find("</span>")
                .map(|offset| span_start + offset + 7)
                .unwrap_or(section.len());
            let span = &section[span_start..span_end];
            let class = attr(span, "class=").unwrap_or_default();
            let text = strip_tags(span);

            if let Some(strong) = span.find("<strong>") {
                let value = strip_tags(&span[strong..]);
                if value.starts_with('v')
                    && value[1..]
                        .chars()
                        .next()
                        .map(|c| c.is_ascii_digit())
                        .unwrap_or(false)
                {
                    version = value;
                }
            }
            if class.trim() == "badge" {
                if let Some(number) = text
                    .strip_suffix("hits")
                    .and_then(|s| s.trim().parse::<u64>().ok())
                {
                    hits = number;
                } else if let Some(number) = text
                    .strip_suffix("damages")
                    .and_then(|s| s.trim().parse::<u64>().ok())
                {
                    damage = number;
                }
            }
            let extra = class.replace("badge", "").trim().to_string();
            let tag = match extra.as_str() {
                "blue" => Some("Heat".to_string()),
                "green" => Some(if text.is_empty() {
                    "Wall".to_string()
                } else {
                    text.clone()
                }),
                "red" if !span.contains("<strong>") => Some("Rage".to_string()),
                "yellow" => Some("CH".to_string()),
                _ => None,
            };
            if let Some(tag) = tag {
                if !tags.contains(&tag) {
                    tags.push(tag);
                }
            }
            cursor = span_end;
        }
    }

    if version.is_empty() {
        if let Some(class) = attr(block, "class=\"combo-item ") {
            if let Some(token) = class.split_whitespace().find(|t| {
                t.starts_with('v')
                    && t[1..]
                        .chars()
                        .next()
                        .map(|c| c.is_ascii_digit())
                        .unwrap_or(false)
            }) {
                version = token.to_string();
            }
        }
    }

    (hits, damage, version, tags)
}

/// Parsea HTML real del sitio al modelo interno `Combo`. Puro y testeable.
pub fn parse_combos_from_html(html: &str, character: &str) -> Result<Vec<Combo>, String> {
    if character.trim().is_empty() {
        return Err("el personaje no puede estar vacío".to_string());
    }

    let mut combos: Vec<Combo> = Vec::new();

    for block in combo_blocks(html) {
        let notation = match tag_content(block, "<p class=\"comboTxt") {
            Some(value) => value,
            None => continue,
        };
        if notation.chars().count() < 3 {
            continue;
        }

        let (hits, damage, version, tags) = badge_info(block);
        let creator = if let Some(pos) = block.find("/user/") {
            let after = &block[pos..];
            after
                .find('>')
                .and_then(|gt| {
                    after[gt + 1..]
                        .find("</a>")
                        .map(|end| strip_tags(&after[gt + 1..gt + 1 + end]))
                })
                .unwrap_or_default()
        } else {
            String::new()
        };

        let mut source = String::new();
        for marker in ["href=\"", "src=\""] {
            let mut cursor = 0usize;
            while let Some(offset) = block[cursor..].find(marker) {
                let start = cursor + offset + marker.len();
                if let Some(relative_end) = block[start..].find('"') {
                    let end = start + relative_end;
                    let value = &block[start..end];
                    if value.contains("youtu") {
                        source = value.to_string();
                        break;
                    }
                    cursor = end + 1;
                } else {
                    break;
                }
            }
            if !source.is_empty() {
                break;
            }
        }

        let combo = Combo {
            id: make_combo_id(character, &notation, &creator),
            notation,
            notation_images: Vec::new(),
            damage: damage as i64,
            hits: hits as i64,
            version,
            creator,
            source: if source.is_empty() {
                None
            } else {
                Some(source)
            },
            notes: String::new(),
            tags,
            character: character.to_string(),
            difficulty: None,
            hash: None,
            is_new: false,
            is_custom: false,
            is_learned: false,
            created_at: None,
            custom_note: None,
            label: None,
        };

        combos.push(combo);
    }

    Ok(dedupe_by_id(combos))
}

/// Extrae el personaje de un bloque `li.combo-item` de la página general.
/// Se usa el texto del enlace dentro de `span.title` (itemprop="character").
fn character_from_block(block: &str) -> Option<String> {
    let marker = "<span class=\"title\" itemprop=\"character\"";
    let start = block.find(marker)? + marker.len();
    let gt = block[start..].find('>')? + start + 1;
    let anchor = block[gt..].find("<a")? + gt;
    let anchor_gt = block[anchor..].find('>')? + anchor + 1;
    let close = block[anchor_gt..].find("</a>")? + anchor_gt;
    let name = strip_tags(&block[anchor_gt..close]);
    if name.is_empty() {
        None
    } else {
        Some(name)
    }
}

/// Parsea la página general (varios personajes por página) reutilizando el
/// parser existente. Devuelve combos agrupados por el personaje real de cada
/// elemento; nunca inventa un personaje.
pub fn parse_all_combos_from_html(html: &str) -> Result<Vec<Combo>, String> {
    let mut all: Vec<Combo> = Vec::new();

    for block in combo_blocks(html) {
        let character = match character_from_block(block) {
            Some(value) => value,
            None => continue,
        };
        all.extend(parse_combos_from_html(block, &character)?);
    }

    Ok(dedupe_by_id(all))
}

/// Regla única de deduplicación: conserva la primera aparición de cada id y el orden.
pub fn dedupe_by_id(combos: Vec<Combo>) -> Vec<Combo> {
    let mut seen: HashSet<String> = HashSet::new();
    combos.into_iter().filter(|combo| seen.insert(combo.id.clone())).collect()
}

/// Detecta el enlace `rel="next"` real del HTML. La URL se valida contra el host
/// autorizado antes de devolverse para evitar saltos a dominios externos.
pub fn next_page_url(html: &str, current_url: &str) -> Option<String> {
    let mut cursor = 0usize;
    while let Some(offset) = html[cursor..].find("<a") {
        let start = cursor + offset;
        let end = html[start..]
            .find('>')
            .map(|relative| start + relative + 1)?;
        let tag = &html[start..end];
        if !tag.contains("rel=\"next\"") && !tag.contains("rel='next'") {
            cursor = end;
            continue;
        }
        let href = attr(tag, "href=")?;
        let base = reqwest::Url::parse(current_url).ok()?;
        let candidate = if href.starts_with("http") {
            href
        } else {
            base.join(&href).ok()?.to_string()
        };
        if http_client::validate_url(&candidate, SOURCE_HOST).is_ok() {
            return Some(candidate);
        }
        cursor = end;
    }
    None
}

/// Páginas máximas que se leen al refrescar un solo personaje.
pub const CHARACTER_MAX_PAGES: usize = 10;

/// URL de la página de combos de un personaje (`/combos-{slug}/`). El slug solo admite
/// minúsculas, dígitos y guiones, y la URL se valida contra el host autorizado.
pub fn character_combos_url(slug: &str) -> Result<String, String> {
    let valid = !slug.is_empty()
        && slug
            .bytes()
            .all(|b| b.is_ascii_lowercase() || b.is_ascii_digit() || b == b'-');
    if !valid {
        return Err(format!("SLUG_INVALID: {slug}"));
    }
    let url = format!("https://{SOURCE_HOST}/combos-{slug}/");
    http_client::validate_url(&url, SOURCE_HOST)?;
    Ok(url)
}

/// Lee `combo-cache.json`. Un archivo corrupto es error y NO se limpia.
pub fn load_cache(dir: &Path) -> Result<CacheStore, StorageError> {
    Ok(storage::read_json::<CacheStore>(&cache_path(dir))?.unwrap_or_default())
}

pub fn load_cached_library(
    dir: &Path,
    character: &str,
) -> Result<Option<CachedLibrary>, StorageError> {
    let cache = load_cache(dir)?;
    let entry = match cache.combos.get(character) {
        Some(entry) if entry.schema_version == CACHE_SCHEMA_VERSION && !entry.data.is_empty() => {
            entry
        }
        _ => return Ok(None),
    };
    let fresh = now_ms().saturating_sub(entry.fetched_at) <= CACHE_TTL_MS;
    Ok(Some(CachedLibrary {
        combos: entry.data.clone(),
        fetched_at: entry.fetched_at,
        fresh,
    }))
}

pub fn library_state(dir: &Path, character: &str) -> Result<LibraryState, StorageError> {
    match load_cached_library(dir, character)? {
        None => Ok(LibraryState::NotLoaded),
        Some(library) if library.fresh => Ok(LibraryState::LoadedCache),
        Some(_) => Ok(LibraryState::Stale),
    }
}

pub fn cache_freshness(dir: &Path) -> Result<HashMap<String, u64>, StorageError> {
    let cache = load_cache(dir)?;
    Ok(cache
        .combos
        .into_iter()
        .filter(|(_, entry)| entry.schema_version == CACHE_SCHEMA_VERSION && !entry.data.is_empty())
        .map(|(character, entry)| (character, entry.fetched_at))
        .collect())
}

/// Devuelve los combos cacheados de **todos** los personajes con caché válida
/// (esquema actual y no vacía), equivalente a `getAllCachedCombos()` de Electron.
///
/// Se usa por la rutina, la búsqueda global y el progreso de maestría (F4.7.2).
pub fn load_all_cached_combos(dir: &Path) -> Result<HashMap<String, Vec<Combo>>, StorageError> {
    let cache = load_cache(dir)?;
    Ok(cache
        .combos
        .into_iter()
        .filter(|(_, entry)| entry.schema_version == CACHE_SCHEMA_VERSION && !entry.data.is_empty())
        .map(|(character, entry)| (character, entry.data))
        .collect())
}

/// Actualiza una sola entrada preservando las demás claves y campos desconocidos.
pub fn set_cached_combos(
    dir: &Path,
    character: &str,
    combos: &[Combo],
    fetched_at: u64,
) -> Result<(), StorageError> {
    if character.trim().is_empty() {
        return Err(StorageError::InvalidInput(
            "el personaje no puede estar vacío".to_string(),
        ));
    }
    if combos.is_empty() {
        return Err(StorageError::InvalidInput(
            "la caché no puede sustituirse por una lista vacía".to_string(),
        ));
    }

    let data = serde_json::to_value(combos).map_err(|err| StorageError::Serialize {
        file: COMBO_CACHE_FILE.to_string(),
        detail: err.to_string(),
    })?;

    storage::with_lock(|| {
        let path = cache_path(dir);
        let mut root = match storage::read_json_value(&path)? {
            Some(value) => value,
            None => serde_json::to_value(CacheStore::default()).map_err(|err| {
                StorageError::Serialize {
                    file: COMBO_CACHE_FILE.to_string(),
                    detail: err.to_string(),
                }
            })?,
        };

        let object = root
            .as_object_mut()
            .ok_or_else(|| StorageError::InvalidStructure {
                file: COMBO_CACHE_FILE.to_string(),
                detail: "la raíz no es un objeto JSON".to_string(),
            })?;
        let combos_object = object
            .entry("combos".to_string())
            .or_insert_with(|| Value::Object(Map::new()));
        let combos_object =
            combos_object
                .as_object_mut()
                .ok_or_else(|| StorageError::InvalidStructure {
                    file: COMBO_CACHE_FILE.to_string(),
                    detail: "combos no es un objeto JSON".to_string(),
                })?;
        let entry = combos_object
            .entry(character.to_string())
            .or_insert_with(|| Value::Object(Map::new()));
        let entry = entry
            .as_object_mut()
            .ok_or_else(|| StorageError::InvalidStructure {
                file: COMBO_CACHE_FILE.to_string(),
                detail: "la entrada de caché no es un objeto JSON".to_string(),
            })?;
        entry.insert("data".to_string(), data);
        entry.insert("fetchedAt".to_string(), Value::from(fetched_at));
        entry.insert(
            "schemaVersion".to_string(),
            Value::from(CACHE_SCHEMA_VERSION),
        );

        serde_json::from_value::<CacheStore>(root.clone()).map_err(|err| {
            StorageError::Deserialize {
                file: COMBO_CACHE_FILE.to_string(),
                detail: err.to_string(),
            }
        })?;
        storage::write_json_atomic(&path, &root)
    })
}

/// Borra la caché de un personaje específico o toda la caché si no se indica.
///
/// Comportamiento idéntico a `clearCache` de Electron (`cache.ts:48-62`):
/// - `Some("Jin")` → elimina solo la entrada de ese personaje.
/// - `None` → borra todo el objeto `combos` del archivo.
///
/// No toca `favorites.json`, `combo-extras.json` ni `user-prefs.json`.
/// Usa escritura atómica y bloqueo global para consistencia.
pub fn clear_cached_combos(dir: &Path, character: Option<&str>) -> Result<(), StorageError> {
    storage::with_lock(|| {
        let path = cache_path(dir);
        let mut root = match storage::read_json_value(&path)? {
            Some(value) => value,
            None => return Ok(()), // Archivo no existe: nada que hacer
        };

        let object = root
            .as_object_mut()
            .ok_or_else(|| StorageError::InvalidStructure {
                file: COMBO_CACHE_FILE.to_string(),
                detail: "la raíz no es un objeto JSON".to_string(),
            })?;

        let combos_object = object
            .entry("combos".to_string())
            .or_insert_with(|| Value::Object(Map::new()));
        let combos_object =
            combos_object
                .as_object_mut()
                .ok_or_else(|| StorageError::InvalidStructure {
                    file: COMBO_CACHE_FILE.to_string(),
                    detail: "combos no es un objeto JSON".to_string(),
                })?;

        match character {
            Some(name) if !name.trim().is_empty() => {
                combos_object.remove(name);
            }
            _ => {
                combos_object.clear();
            }
        }

        serde_json::from_value::<CacheStore>(root.clone()).map_err(|err| {
            StorageError::Deserialize {
                file: COMBO_CACHE_FILE.to_string(),
                detail: err.to_string(),
            }
        })?;
        storage::write_json_atomic(&path, &root)
    })
}

/// Persiste todas las entradas de una sincronización en **una sola** escritura
/// atómica. Si cualquier entrada es inválida, no se escribe nada y la caché
/// anterior permanece intacta (F4.6.10.3).
pub fn replace_cache_entries(
    dir: &Path,
    updates: &HashMap<String, (Vec<Combo>, u64)>,
) -> Result<(), StorageError> {
    storage::with_lock(|| {
        let path = cache_path(dir);
        let mut root = match storage::read_json_value(&path)? {
            Some(value) => value,
            None => serde_json::to_value(CacheStore::default()).map_err(|err| {
                StorageError::Serialize {
                    file: COMBO_CACHE_FILE.to_string(),
                    detail: err.to_string(),
                }
            })?,
        };

        let object = root
            .as_object_mut()
            .ok_or_else(|| StorageError::InvalidStructure {
                file: COMBO_CACHE_FILE.to_string(),
                detail: "la raíz no es un objeto JSON".to_string(),
            })?;
        let combos_value = object
            .entry("combos".to_string())
            .or_insert_with(|| Value::Object(Map::new()));
        let combos_object =
            combos_value
                .as_object_mut()
                .ok_or_else(|| StorageError::InvalidStructure {
                    file: COMBO_CACHE_FILE.to_string(),
                    detail: "combos no es un objeto JSON".to_string(),
                })?;

        for (character, (data, fetched_at)) in updates {
            if character.trim().is_empty() || data.is_empty() {
                return Err(StorageError::InvalidInput(format!(
                    "entrada inválida para \"{character}\""
                )));
            }
            let data_value = serde_json::to_value(data).map_err(|err| StorageError::Serialize {
                file: COMBO_CACHE_FILE.to_string(),
                detail: err.to_string(),
            })?;
            let entry = combos_object
                .entry(character.clone())
                .or_insert_with(|| Value::Object(Map::new()));
            let entry = entry
                .as_object_mut()
                .ok_or_else(|| StorageError::InvalidStructure {
                    file: COMBO_CACHE_FILE.to_string(),
                    detail: "la entrada de caché no es un objeto JSON".to_string(),
                })?;
            entry.insert("data".to_string(), data_value);
            entry.insert("fetchedAt".to_string(), Value::from(*fetched_at));
            entry.insert(
                "schemaVersion".to_string(),
                Value::from(CACHE_SCHEMA_VERSION),
            );
        }

        serde_json::from_value::<CacheStore>(root.clone()).map_err(|err| {
            StorageError::Deserialize {
                file: COMBO_CACHE_FILE.to_string(),
                detail: err.to_string(),
            }
        })?;
        storage::write_json_atomic(&path, &root)
    })
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;

    const FIXTURE: &str = r#"
    <ul class="collection">
      <li class="combo-item steve-combo v3.03" id="combo-2667" itemscope>
        <div class="combo">
          <p class="comboTxt" itemprop="text">u,2 b,1,B,1,1,1,2 f,Heat Burst 2 Ducking In,1+2</p>
          <p class="comboBadges">
            <span class="badge black"><strong>v3.03</strong></span>
            <span class="badge">17 hits</span>
            <span class="badge">64 damages</span>
            <span class="badge blue"><i class="ti ti-flame"></i>Heat</span>
          </p>
          <a href="https://tekken8combo.kagewebsite.com/user/febrir/">Febrir</a>
          <a href="https://youtu.be/abc123">video</a>
          <ul class="jq-dropdown-menu"><li><a>share</a></li></ul>
        </div>
      </li>
      <li class="combo-item jin-combo v3.03" id="combo-2666">
        <p class="comboTxt">   </p>
      </li>
    </ul>"#;

    static TEMP_SEQ: std::sync::atomic::AtomicUsize = std::sync::atomic::AtomicUsize::new(0);

    struct TempDir(PathBuf);
    impl TempDir {
        fn new(tag: &str) -> Self {
            let sequence = TEMP_SEQ.fetch_add(1, std::sync::atomic::Ordering::Relaxed);
            let path = std::env::temp_dir().join(format!(
                "t8co-f468-{}-{}-{}",
                std::process::id(),
                tag,
                sequence
            ));
            std::fs::create_dir_all(&path).unwrap();
            TempDir(path)
        }
        fn path(&self) -> &Path {
            &self.0
        }
    }
    impl Drop for TempDir {
        fn drop(&mut self) {
            let _ = std::fs::remove_dir_all(&self.0);
        }
    }

    const MULTI_FIXTURE: &str = r#"
    <ul class="collection">
      <li class="combo-item steve-combo v3.03" id="combo-1">
        <div class="title-combo"><span class="title" itemprop="character"><a href="/combos-steve/">Steve</a></span></div>
        <p class="comboTxt">u,2 b,1</p>
        <p class="comboBadges"><span class="badge">4 hits</span><span class="badge">50 damages</span></p>
        <a href="https://tekken8combo.kagewebsite.com/user/Febrir/">Febrir</a>
      </li>
      <li class="combo-item jin-combo v3.03" id="combo-2">
        <div class="title-combo"><span class="title" itemprop="character"><a href="/combos-jin/">Jin</a></span></div>
        <p class="comboTxt">f,N,d,d/f+2</p>
        <p class="comboBadges"><span class="badge">5 hits</span><span class="badge">55 damages</span></p>
      </li>
    </ul>
    <a href="https://tekken8combo.kagewebsite.com/all-combos/?&page=2" rel="next" class="next">Next</a>"#;

    #[test]
    fn parser_tolera_caracteres_multibyte() {
        let html = r#"<li class="combo-item jin-combo" id="combo-9">
          <div class="title-combo"><span class="title" itemprop="character"><a href="/combos-jin/">Jin</a></span></div>
          <p class="comboTxt">df+2 ► f,N,d,d/f+2</p>
          <p class="comboBadges"><span class="badge">6 hits</span></p>
        </li>"#;
        let combos = parse_all_combos_from_html(html).unwrap();
        assert_eq!(combos.len(), 1);
        assert!(combos[0].notation.contains('►'));
    }

    #[test]
    fn parse_pagina_general_agrupa_por_personaje() {
        let combos = parse_all_combos_from_html(MULTI_FIXTURE).unwrap();
        assert_eq!(combos.len(), 2);
        let steve: Vec<_> = combos.iter().filter(|c| c.character == "Steve").collect();
        let jin: Vec<_> = combos.iter().filter(|c| c.character == "Jin").collect();
        assert_eq!(steve.len(), 1);
        assert_eq!(jin.len(), 1);
        assert_eq!(steve[0].id, "steve-fb5b9810");
        assert_eq!(jin[0].hits, 5);
    }

    #[test]
    fn paginacion_valida_host_y_evita_bucles() {
        let url = "https://tekken8combo.kagewebsite.com/all-combos/";
        assert_eq!(
            next_page_url(MULTI_FIXTURE, url),
            Some("https://tekken8combo.kagewebsite.com/all-combos/?&page=2".to_string())
        );
        let foreign = MULTI_FIXTURE.replace(
            "https://tekken8combo.kagewebsite.com/all-combos/?&page=2",
            "https://evil.example/all-combos/?&page=2",
        );
        assert_eq!(next_page_url(&foreign, url), None);
    }

    #[test]
    fn id_coincide_con_combo_hash_ts() {
        assert_eq!(
            make_combo_id("Steve", "u,2 b,1", "Febrir"),
            "steve-fb5b9810"
        );
        assert_eq!(make_combo_id("Jin", "f,N,d,d/f+2", ""), "jin-4c175850");
        assert_eq!(
            make_combo_id("Steve", "u,2 b,1", "Febrir"),
            make_combo_id("  steve  ", "u,2b,1", "  febrir ")
        );
    }

    #[test]
    fn parse_extrae_campos_y_ignora_invalidos() {
        let combos = parse_combos_from_html(FIXTURE, "Steve").unwrap();
        assert_eq!(combos.len(), 1);
        let combo = &combos[0];
        assert_eq!(combo.character, "Steve");
        assert_eq!(
            combo.notation,
            "u,2 b,1,B,1,1,1,2 f,Heat Burst 2 Ducking In,1+2"
        );
        assert_eq!(combo.hits, 17);
        assert_eq!(combo.damage, 64);
        assert_eq!(combo.version, "v3.03");
        assert_eq!(combo.creator, "Febrir");
        assert_eq!(combo.id, "steve-fa8f133f");
        assert!(combo.tags.contains(&"Heat".to_string()));
        assert_eq!(combo.source.as_deref(), Some("https://youtu.be/abc123"));
    }

    #[test]
    fn parse_rechaza_personaje_vacio_y_deduplica() {
        assert!(parse_combos_from_html(FIXTURE, "").is_err());
        let duplicated = format!("{FIXTURE}{FIXTURE}");
        assert_eq!(
            parse_combos_from_html(&duplicated, "Steve").unwrap().len(),
            1
        );
    }

    #[test]
    fn cache_roundtrip_y_preservacion() {
        let tmp = TempDir::new("roundtrip");
        let combos = parse_combos_from_html(FIXTURE, "Steve").unwrap();
        let now = now_ms();
        set_cached_combos(tmp.path(), "Steve", &combos, now).unwrap();

        let loaded = load_cached_library(tmp.path(), "Steve").unwrap().unwrap();
        assert_eq!(loaded.combos.len(), 1);
        assert_eq!(loaded.fetched_at, now);
        assert!(loaded.fresh);

        set_cached_combos(tmp.path(), "Jin", &combos, now + 1000).unwrap();
        let raw: Value =
            serde_json::from_str(&std::fs::read_to_string(cache_path(tmp.path())).unwrap())
                .unwrap();
        assert!(raw["combos"]["Steve"]["data"].is_array());
        assert!(raw["combos"]["Jin"]["data"].is_array());
        assert_eq!(raw["combos"]["Jin"]["fetchedAt"], json!(now + 1000));
        assert_eq!(cache_freshness(tmp.path()).unwrap().len(), 2);
    }

    #[test]
    fn cache_corrupto_y_version_incompatible() {
        let tmp = TempDir::new("corrupt");
        let path = cache_path(tmp.path());
        std::fs::write(&path, "{ roto").unwrap();
        assert!(load_cache(tmp.path()).is_err());

        std::fs::write(
            &path,
            r#"{"combos":{"Steve":{"data":[],"fetchedAt":1,"schemaVersion":99}}}"#,
        )
        .unwrap();
        assert!(load_cached_library(tmp.path(), "Steve").unwrap().is_none());
        assert_eq!(
            library_state(tmp.path(), "Steve").unwrap(),
            LibraryState::NotLoaded
        );
    }

    #[test]
    fn cache_no_se_sustituye_por_vacia_y_escribe_atomico() {
        let tmp = TempDir::new("safe");
        let combos = parse_combos_from_html(FIXTURE, "Steve").unwrap();
        set_cached_combos(tmp.path(), "Steve", &combos, 1000).unwrap();
        let original = std::fs::read_to_string(cache_path(tmp.path())).unwrap();

        assert!(set_cached_combos(tmp.path(), "Steve", &[], 2000).is_err());
        assert_eq!(
            std::fs::read_to_string(cache_path(tmp.path())).unwrap(),
            original
        );

        let temporales: Vec<_> = std::fs::read_dir(tmp.path())
            .unwrap()
            .filter_map(|entry| entry.ok())
            .filter(|entry| entry.file_name().to_string_lossy().ends_with(".tmp"))
            .collect();
        assert!(temporales.is_empty());
    }

    #[test]
    fn reemplazo_transaccional_preserva_entradas_y_campos_desconocidos() {
        let tmp = TempDir::new("transactional");
        let combos = parse_combos_from_html(FIXTURE, "Steve").unwrap();
        set_cached_combos(tmp.path(), "Steve", &combos, 1).unwrap();
        let path = cache_path(tmp.path());
        let mut raw: Value =
            serde_json::from_str(&std::fs::read_to_string(&path).unwrap()).unwrap();
        raw["campoFuturo"] = json!({ "activo": true });
        std::fs::write(&path, serde_json::to_vec_pretty(&raw).unwrap()).unwrap();

        let now = now_ms();
        let mut updates = HashMap::new();
        updates.insert("Steve".to_string(), (combos.clone(), now));
        updates.insert("Jin".to_string(), (combos, now + 1));

        replace_cache_entries(tmp.path(), &updates).unwrap();

        let after: Value = serde_json::from_str(&std::fs::read_to_string(&path).unwrap()).unwrap();
        assert_eq!(after["combos"]["Steve"]["fetchedAt"], json!(now));
        assert_eq!(after["combos"]["Jin"]["fetchedAt"], json!(now + 1));
        assert_eq!(after["campoFuturo"], json!({ "activo": true }));
        let temporales: Vec<_> = std::fs::read_dir(tmp.path())
            .unwrap()
            .filter_map(|entry| entry.ok())
            .filter(|entry| entry.file_name().to_string_lossy().ends_with(".tmp"))
            .collect();
        assert!(temporales.is_empty());
    }

    #[test]
    fn reemplazo_transaccional_rechaza_entrada_vacia() {
        let tmp = TempDir::new("transactional-bad");
        let combos = parse_combos_from_html(FIXTURE, "Steve").unwrap();
        set_cached_combos(tmp.path(), "Steve", &combos, 1).unwrap();
        let original = std::fs::read_to_string(cache_path(tmp.path())).unwrap();

        let mut updates = HashMap::new();
        updates.insert("Jin".to_string(), (Vec::new(), now_ms()));
        assert!(replace_cache_entries(tmp.path(), &updates).is_err());
        assert_eq!(
            std::fs::read_to_string(cache_path(tmp.path())).unwrap(),
            original
        );
    }

    #[test]
    fn paginacion_acepta_indices_superiores_a_diez() {
        let html = r#"<a href="https://tekken8combo.kagewebsite.com/all-combos/?&page=11" rel="next">Next</a>"#;
        assert_eq!(
            next_page_url(
                html,
                "https://tekken8combo.kagewebsite.com/all-combos/?&page=10"
            ),
            Some("https://tekken8combo.kagewebsite.com/all-combos/?&page=11".to_string())
        );
    }

    #[test]
    fn estados_de_biblioteca() {
        let tmp = TempDir::new("states");
        assert_eq!(
            library_state(tmp.path(), "Steve").unwrap(),
            LibraryState::NotLoaded
        );
        let combos = parse_combos_from_html(FIXTURE, "Steve").unwrap();
        set_cached_combos(tmp.path(), "Steve", &combos, now_ms()).unwrap();
        assert_eq!(
            library_state(tmp.path(), "Steve").unwrap(),
            LibraryState::LoadedCache
        );
        set_cached_combos(tmp.path(), "Steve", &combos, 1).unwrap();
        assert_eq!(
            library_state(tmp.path(), "Steve").unwrap(),
            LibraryState::Stale
        );
    }

    #[test]
    fn character_combos_url_acepta_slug_valido_y_rechaza_el_resto() {
        assert_eq!(
            character_combos_url("steve").unwrap(),
            "https://tekken8combo.kagewebsite.com/combos-steve/"
        );
        assert!(character_combos_url("roger-jr").is_ok());
        assert!(character_combos_url("").is_err());
        assert!(character_combos_url("../all-combos").is_err());
        assert!(character_combos_url("Steve").is_err());
        assert!(character_combos_url("a/b").is_err());
    }

    #[test]
    fn clear_cached_combos_borra_personaje_especifico() {
        let tmp = TempDir::new("clear-specific");
        let combos = parse_combos_from_html(FIXTURE, "Steve").unwrap();
        let now = now_ms();
        set_cached_combos(tmp.path(), "Steve", &combos, now).unwrap();
        set_cached_combos(tmp.path(), "Jin", &combos, now + 1).unwrap();

        clear_cached_combos(tmp.path(), Some("Steve")).unwrap();

        let cache = load_cache(tmp.path()).unwrap();
        assert!(!cache.combos.contains_key("Steve"));
        assert!(cache.combos.contains_key("Jin"));
    }

    #[test]
    fn clear_cached_combos_borra_todo_si_sin_argumento() {
        let tmp = TempDir::new("clear-all");
        let combos = parse_combos_from_html(FIXTURE, "Steve").unwrap();
        let now = now_ms();
        set_cached_combos(tmp.path(), "Steve", &combos, now).unwrap();
        set_cached_combos(tmp.path(), "Jin", &combos, now + 1).unwrap();

        clear_cached_combos(tmp.path(), None).unwrap();

        let cache = load_cache(tmp.path()).unwrap();
        assert!(cache.combos.is_empty());
    }

    #[test]
    fn clear_cached_combos_personaje_inexistente_no_falla() {
        let tmp = TempDir::new("clear-missing");
        let combos = parse_combos_from_html(FIXTURE, "Steve").unwrap();
        let now = now_ms();
        set_cached_combos(tmp.path(), "Steve", &combos, now).unwrap();

        clear_cached_combos(tmp.path(), Some("Jin")).unwrap();

        let cache = load_cache(tmp.path()).unwrap();
        assert!(cache.combos.contains_key("Steve"));
    }

    // -----------------------------------------------------------------------
    // M1-A — Huellas de contenido y detección de novedades reales
    // -----------------------------------------------------------------------

    fn combo_de_prueba(notation: &str) -> Combo {
        Combo {
            id: "jin-prueba".to_string(),
            character: "Jin".to_string(),
            notation: notation.to_string(),
            damage: 60,
            hits: 3,
            version: "v1.0".to_string(),
            creator: "comunidad".to_string(),
            ..Combo::default()
        }
    }

    #[test]
    fn combo_fingerprint_estable_y_sensible_al_contenido() {
        let combo = combo_de_prueba("df+2 ► b+2,1");
        let repetida = combo.clone();
        assert_eq!(combo_fingerprint(&combo), combo_fingerprint(&repetida));

        let mut editada = combo.clone();
        editada.notation = "df+2 ► b+2,1 ► 2".to_string();
        assert_ne!(combo_fingerprint(&combo), combo_fingerprint(&editada));

        let mut con_dificultad = combo.clone();
        con_dificultad.difficulty = Some(crate::models::Difficulty::Dificil);
        assert_ne!(
            combo_fingerprint(&combo),
            combo_fingerprint(&con_dificultad)
        );
    }

    #[test]
    fn new_fingerprints_primera_sync_todo_nuevo_y_repetida_ninguna() {
        let catalogo = vec![
            combo_de_prueba("df+2 ► b+2,1"),
            combo_de_prueba("f,F+2 ► d+1"),
        ];

        // Primera sincronización: la caché previa está vacía, todo es novedad.
        let detectadas = new_fingerprints(&HashSet::new(), &catalogo);
        assert_eq!(detectadas.len(), catalogo.len());

        // Sincronización repetida del mismo contenido: ninguna novedad.
        let previas: HashSet<String> = detectadas.into_iter().collect();
        assert!(new_fingerprints(&previas, &catalogo).is_empty());
    }

    #[test]
    fn new_fingerprints_solo_detecta_el_combo_anadido() {
        let previo = vec![combo_de_prueba("df+2 ► b+2,1")];
        let previas: HashSet<String> = previo.iter().map(combo_fingerprint).collect();

        let mut catalogo = previo.clone();
        catalogo.push(combo_de_prueba("df+2 ► b+2,1 ► 2"));

        let detectadas = new_fingerprints(&previas, &catalogo);
        assert_eq!(detectadas.len(), 1);
        assert_eq!(
            detectadas[0],
            combo_fingerprint(&combo_de_prueba("df+2 ► b+2,1 ► 2"))
        );
    }

    #[test]
    fn new_fingerprints_ignora_el_orden_del_catalogo() {
        let a = combo_de_prueba("df+2 ► b+2,1");
        let b = combo_de_prueba("f,F+2 ► d+1");
        let previas: HashSet<String> = [combo_fingerprint(&a), combo_fingerprint(&b)]
            .into_iter()
            .collect();

        // Mismos combos en distinto orden: no hay novedades.
        assert!(new_fingerprints(&previas, &[b, a]).is_empty());
    }
}
