//! Modelos Rust para la migración Electron → Tauri v2.
//! Reference: contrato-ipc-tauri-v2-4.0.0.md §2/§5 + auditoria4_4.txt.
//! Nota: nombres conservados para paridad con Electron (ver F4.3.7).

use serde::{Deserialize, Serialize};

/// Ficheros: Combo — definición real de `src/renderer/types/combo.ts:1-20`.
#[derive(Debug, Clone, Default, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Combo {
    /// ID estable (deprecated en Electron; reemplazable por makeComboId en F4.3)
    pub id: String,
    /// Notación con flips (ej. `df+2 ► f,N,d,d/f+2`)
    pub notation: String,
    /// Arrays de strings (nombres de imágenes)
    #[serde(default, alias = "notation_images")]
    pub notation_images: Vec<String>,
    #[serde(default)]
    pub damage: i64,
    #[serde(default)]
    pub hits: i64,
    #[serde(default)]
    pub version: String,
    #[serde(default)]
    pub creator: String,
    /// Enlace a videos (YouTube) — `src/renderer/types/combo.ts:9`
    #[serde(default)]
    pub source: Option<String>,
    /// Nota del sistema
    #[serde(default)]
    pub notes: String,
    /// Etiquetas del combo
    #[serde(default)]
    pub tags: Vec<String>,
    pub character: String,
    /// Difficulty del combo — verificado `src/renderer/types/combo.ts:14`
    #[serde(default)]
    pub difficulty: Option<Difficulty>,
    /// Hash djb2 (comboHash.ts) — conservado (F2.3.1 §4)
    #[serde(default)]
    pub hash: Option<String>,
    #[serde(default, alias = "is_new")]
    pub is_new: bool,
    #[serde(default, alias = "is_custom")]
    pub is_custom: bool,
    #[serde(default, alias = "is_learned")]
    pub is_learned: bool,
    #[serde(default, alias = "created_at")]
    pub created_at: Option<String>,
    /// Nota personalizada del usuario (`customNotes[comboId]`). No forma parte
    /// del DTO base: se inyecta al construir rutina/busqueda global (F4.7.2),
    /// igual que el spread `{ ...c, customNote }` de Electron. Se omite al
    /// serializar cuando es `None`.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub custom_note: Option<String>,
    /// Rótulo de separador en listas mixtas (p. ej. "Mi rutina"). No forma
    /// parte de un combo real: solo lo emite `get_routine_combos` para que el
    /// renderer muestre el nombre del personaje (`ComboList.tsx`). Se omite al
    /// serializar cuando es `None`.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub label: Option<String>,
}

/// Difficulty del combo — serde renombra a 'facil'|'media'|'dificil' (types/combo.ts:14).
/// Valores conservados exactamente en minúsculas y español.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum Difficulty {
    Facil,
    Media,
    Dificil,
}

/// Datos recibidos por fetch-combos — `src/renderer/types/combo.ts:46-51`.
#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct FetchResult {
    pub combos: Vec<Combo>,
    pub from_cache: bool,
    pub fetched_at: u64,
    #[serde(default)]
    pub nuevos: Option<i64>,
}

/// Contenido de `favorites.json` en Electron (`favorites.ts:7-17`).
/// El archivo es un objeto `{ "ids": [...] }`, no un array desnudo.
#[derive(Debug, Clone, Default, Serialize, Deserialize)]
pub struct FavoritesStore {
    #[serde(default)]
    pub ids: Vec<String>,
}

/// Preferencias del usuario — `src/main/userPrefs.ts` (UserPrefsSchema, líneas 9–51 + DEFAULTS 53–75).
/// Los nombres JSON son camelCase, igual que en Electron (F4.5.2).
#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct UserPrefs {
    #[serde(default = "default_theme")]
    pub theme: String,
    #[serde(default = "default_language")]
    pub language: String,
    #[serde(default)]
    pub tekken_id: String,
    #[serde(default)]
    pub recent_combos: Vec<serde_json::Value>,
    #[serde(default)]
    pub rank_data: Option<RankData>,
    #[serde(default = "default_one")]
    pub ui_scale: f64,
    #[serde(default)]
    pub hotkeys: std::collections::HashMap<String, String>,
    #[serde(default)]
    pub custom_banner_url: String,
    #[serde(default = "default_position")]
    pub practice_position: String,
    #[serde(default)]
    pub discord_client_id: String,
    #[serde(default)]
    pub discovered_characters: std::collections::HashMap<String, String>,
    #[serde(default)]
    pub practice_mini: bool,
    /// Electron devuelve siempre un objeto (`DEFAULTS.practiceMiniPos = {x:0,y:0}`)
    /// y convierte `null` en ese valor por defecto (`userPrefs.ts:96`).
    #[serde(default, deserialize_with = "deserialize_practice_mini_pos")]
    pub practice_mini_pos: PracticeMiniPos,
    #[serde(default)]
    pub onboarded: bool,
    #[serde(default)]
    pub last_character: String,
    #[serde(default = "default_restore")]
    pub restore_last_view: bool,
    #[serde(default)]
    pub always_show_actions: bool,
    #[serde(default)]
    pub oled: bool,
    #[serde(default)]
    pub compact_list: bool,
    #[serde(default)]
    pub sound_feedback: bool,
    #[serde(default)]
    pub practice_stats: PracticeStats,
}

impl Default for UserPrefs {
    /// Réplica de `DEFAULTS` (`src/main/userPrefs.ts:53-75`).
    fn default() -> Self {
        Self {
            theme: default_theme(),
            language: default_language(),
            tekken_id: String::new(),
            recent_combos: Vec::new(),
            rank_data: None,
            ui_scale: default_one(),
            hotkeys: std::collections::HashMap::new(),
            custom_banner_url: String::new(),
            practice_position: default_position(),
            discord_client_id: String::new(),
            discovered_characters: std::collections::HashMap::new(),
            practice_mini: false,
            practice_mini_pos: PracticeMiniPos::default(),
            onboarded: false,
            last_character: String::new(),
            restore_last_view: default_restore(),
            always_show_actions: false,
            oled: false,
            compact_list: false,
            sound_feedback: false,
            practice_stats: PracticeStats::default(),
        }
    }
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", default)]
pub struct RankData {
    pub player_name: String,
    pub tekken_id_code: String,
    pub rank: String,
    pub points: String,
    pub glicko: String,
    pub prowess: String,
    pub region: String,
    pub main_char: String,
    pub wins: i64,
    pub losses: i64,
    pub platform: String,
    pub language: String,
    pub message: String,
    pub last_seen: String,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub background: Option<String>,
    /// F4.20-F: usuario de Steam introducido a mano (no se conecta a Steam).
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub steam_user: Option<String>,
    /// SteamID64 (17 dígitos) introducido a mano; sin este campo serde lo descartaba al guardar.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub steam_id: Option<String>,
    /// Enlace https al perfil público del jugador (lo pega el usuario; la app no lo consulta).
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub profile_url: Option<String>,
    /// Clave de API de ewgf.gg que genera el propio usuario (opcional). Solo se usa para partidas.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub ewgf_api_key: Option<String>,
}

impl Default for RankData {
    /// Réplica de `DEFAULT_PROFILE` (`src/renderer/types/rank.ts:20-35`).
    fn default() -> Self {
        Self {
            player_name: String::new(),
            tekken_id_code: String::new(),
            rank: "Beginner".to_string(),
            points: "0".to_string(),
            glicko: String::new(),
            prowess: String::new(),
            region: String::new(),
            main_char: "Jin".to_string(),
            wins: 0,
            losses: 0,
            platform: "Steam".to_string(),
            language: "Spanish (Español)".to_string(),
            message: String::new(),
            last_seen: String::new(),
            background: None,
            steam_user: None,
            steam_id: None,
            profile_url: None,
            ewgf_api_key: None,
        }
    }
}

#[derive(Debug, Clone, Default, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct PracticeStats {
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub last_date: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub streak: Option<i64>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub today_seconds: Option<i64>,
}

#[derive(Debug, Clone, Default, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct PracticeMiniPos {
    pub x: i64,
    pub y: i64,
}

/// Estados de Discord Presence — `src/main/discordPresence.ts:30`.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
pub enum DiscordStatus {
    #[serde(rename = "disabled")]
    Disabled,
    #[serde(rename = "not-running")]
    NotRunning,
    #[serde(rename = "connected")]
    Connected,
}

/// Client ID de Discord por defecto — `discordPresence.ts:28`.
pub const DEFAULT_DISCORD_CLIENT_ID: &str = "1573748294792777819";

/// Payload de emisión E01–E10 — EstrUCTURAS VERIFICADAS.
#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct SyncProgress {
    pub done: i64,
    pub total: i64,
    pub current: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct NewCharactersFound {
    pub names: Vec<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct PracticeCombo {
    pub combo: Option<Combo>,
    pub index: i64,
    pub total: i64,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct PracticeMini {
    pub mini: bool,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct VideoUrl {
    pub url: String,
}

// ---- defaults (paridad con DEFAULTS de userPrefs.ts:53-75) ----
fn default_theme() -> String {
    "dorado".to_string()
}
fn default_language() -> String {
    "es".to_string()
}
fn default_position() -> String {
    "top".to_string()
}
fn default_one() -> f64 {
    1.0
}
fn default_restore() -> bool {
    true
}

/// Acepta `{x, y}` y también `null`, que Electron sustituye por `{x:0,y:0}`
/// (`getUserPrefs`: `store.get('practiceMiniPos') ?? DEFAULTS.practiceMiniPos`).
fn deserialize_practice_mini_pos<'de, D>(deserializer: D) -> Result<PracticeMiniPos, D::Error>
where
    D: serde::Deserializer<'de>,
{
    Ok(Option::<PracticeMiniPos>::deserialize(deserializer)?.unwrap_or_default())
}

/// DTO de preferencias para el frontend (camelCase), compatible con `UserPrefsDto`
/// de `src/renderer/electron.d.ts`. Índice abierto para preservar claves futuras.
#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct UserPrefsDto {
    pub theme: String,
    pub language: String,
    pub tekken_id: String,
    pub recent_combos: Vec<serde_json::Value>,
    #[serde(default)]
    pub rank_data: Option<RankData>,
    pub ui_scale: f64,
    #[serde(default)]
    pub hotkeys: std::collections::HashMap<String, String>,
    pub custom_banner_url: String,
    pub practice_position: String,
    pub discord_client_id: String,
    #[serde(default)]
    pub discovered_characters: std::collections::HashMap<String, String>,
    pub practice_mini: bool,
    pub practice_mini_pos: PracticeMiniPos,
    pub onboarded: bool,
    pub last_character: String,
    pub restore_last_view: bool,
    pub always_show_actions: bool,
    pub oled: bool,
    pub compact_list: bool,
    pub sound_feedback: bool,
    pub practice_stats: PracticeStats,
    #[serde(flatten)]
    pub extra: std::collections::HashMap<String, serde_json::Value>,
}

impl From<UserPrefs> for UserPrefsDto {
    fn from(prefs: UserPrefs) -> Self {
        Self {
            theme: prefs.theme,
            language: prefs.language,
            tekken_id: prefs.tekken_id,
            recent_combos: prefs.recent_combos,
            rank_data: prefs.rank_data,
            ui_scale: prefs.ui_scale,
            hotkeys: prefs.hotkeys,
            custom_banner_url: prefs.custom_banner_url,
            practice_position: prefs.practice_position,
            discord_client_id: prefs.discord_client_id,
            discovered_characters: prefs.discovered_characters,
            practice_mini: prefs.practice_mini,
            practice_mini_pos: prefs.practice_mini_pos,
            onboarded: prefs.onboarded,
            last_character: prefs.last_character,
            restore_last_view: prefs.restore_last_view,
            always_show_actions: prefs.always_show_actions,
            oled: prefs.oled,
            compact_list: prefs.compact_list,
            sound_feedback: prefs.sound_feedback,
            practice_stats: prefs.practice_stats,
            extra: std::collections::HashMap::new(),
        }
    }
}

#[cfg(test)]
mod combo_dto_tests {
    use super::Combo;
    use serde_json::json;

    #[test]
    fn combo_serializa_camel_case() {
        let combo = Combo {
            id: "jin-abc".to_string(),
            notation: "f,N,d,d/f+2".to_string(),
            notation_images: vec!["f.svg".to_string()],
            damage: 55,
            hits: 6,
            version: "v3.03".to_string(),
            creator: "Febrir".to_string(),
            source: None,
            notes: String::new(),
            tags: vec!["Heat".to_string()],
            character: "Jin".to_string(),
            difficulty: None,
            hash: None,
            is_new: true,
            is_custom: false,
            is_learned: true,
            created_at: Some("2026-11-27".to_string()),
            custom_note: None,
            label: None,
        };

        let value = serde_json::to_value(&combo).unwrap();
        assert_eq!(value["notationImages"], json!(["f.svg"]));
        assert_eq!(value["isNew"], json!(true));
        assert_eq!(value["isLearned"], json!(true));
        assert_eq!(value["createdAt"], json!("2026-11-27"));
        assert!(value.get("notation_images").is_none());
        assert!(value.get("is_new").is_none());
    }

    #[test]
    fn combo_lee_camel_case_y_snake_case_historico() {
        let modern = json!({
            "id": "jin-abc", "notation": "f,N,d,d/f+2", "character": "Jin",
            "notationImages": ["f.svg"], "isNew": true, "createdAt": "2026-11-27"
        });
        let legacy = json!({
            "id": "jin-abc", "notation": "f,N,d,d/f+2", "character": "Jin",
            "notation_images": ["f.svg"], "is_new": true, "created_at": "2026-11-27"
        });

        for value in [modern, legacy] {
            let combo: Combo = serde_json::from_value(value).unwrap();
            assert_eq!(combo.notation_images, vec!["f.svg"]);
            assert!(combo.is_new);
            assert_eq!(combo.created_at.as_deref(), Some("2026-11-27"));
        }
    }
}
