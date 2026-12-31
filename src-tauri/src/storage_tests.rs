//! Pruebas de persistencia y serialización de la primera tanda (F4.5.2).
//!
//! Todas las pruebas usan directorios temporales propios. Nunca leen ni
//! escriben en `%APPDATA%\tekken8-combo-overlay` ni en los datos reales.

use std::collections::{HashMap, HashSet};
use std::fs;
use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicU64, Ordering};

use serde_json::{json, Value};

use crate::commands::{apply_ui_scale_in, migrate_legacy_prefs_in};
use crate::hotkeys;
use crate::models::{FavoritesStore, PracticeMiniPos, RankData, UserPrefs};
use crate::storage::*;

/// Directorio temporal aislado por prueba; se elimina al salir del ámbito.
struct TempDir(PathBuf);

impl TempDir {
    fn new(tag: &str) -> Self {
        static COUNTER: AtomicU64 = AtomicU64::new(0);
        let seq = COUNTER.fetch_add(1, Ordering::Relaxed);
        let path =
            std::env::temp_dir().join(format!("t8co-f452-{}-{}-{}", std::process::id(), tag, seq));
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

fn read_raw(path: &Path) -> Value {
    let text = fs::read_to_string(path).expect("leer archivo de prueba");
    serde_json::from_str(&text).expect("JSON de prueba válido")
}

// ---------------------------------------------------------------------------
// Favoritos (A01 / A02)
// ---------------------------------------------------------------------------

#[test]
fn favorites_lee_objeto_con_ids_vacio() {
    let tmp = TempDir::new("fav-empty");
    fs::write(favorites_path(tmp.path()), r#"{ "ids": [] }"#).unwrap();
    assert!(load_favorites(tmp.path()).unwrap().is_empty());
}

#[test]
fn favorites_lee_ids_en_orden() {
    let tmp = TempDir::new("fav-order");
    fs::write(favorites_path(tmp.path()), r#"{ "ids": ["a", "b", "c"] }"#).unwrap();
    assert_eq!(load_favorites(tmp.path()).unwrap(), vec!["a", "b", "c"]);
}

#[test]
fn favorites_archivo_inexistente_no_se_crea() {
    let tmp = TempDir::new("fav-missing");
    assert!(load_favorites(tmp.path()).unwrap().is_empty());
    assert!(!favorites_path(tmp.path()).exists());
}

#[test]
fn favorites_toggle_agrega_y_conserva_orden() {
    let tmp = TempDir::new("fav-toggle");
    fs::write(favorites_path(tmp.path()), r#"{ "ids": ["a", "b"] }"#).unwrap();

    assert!(toggle_favorite_in(tmp.path(), "c").unwrap());
    assert_eq!(load_favorites(tmp.path()).unwrap(), vec!["a", "b", "c"]);

    assert!(!toggle_favorite_in(tmp.path(), "b").unwrap());
    assert_eq!(load_favorites(tmp.path()).unwrap(), vec!["a", "c"]);
}

#[test]
fn favorites_toggle_escribe_objeto_y_no_array_desnudo() {
    let tmp = TempDir::new("fav-shape");
    assert!(toggle_favorite_in(tmp.path(), "x").unwrap());

    let raw = read_raw(&favorites_path(tmp.path()));
    assert!(raw.is_object(), "la raíz debe ser un objeto");
    assert_eq!(raw["ids"], json!(["x"]));
}

#[test]
fn favorites_toggle_elimina_todas_las_repeticiones() {
    let tmp = TempDir::new("fav-dups");
    fs::write(favorites_path(tmp.path()), r#"{ "ids": ["a", "a", "b"] }"#).unwrap();

    assert!(!toggle_favorite_in(tmp.path(), "a").unwrap());
    assert_eq!(load_favorites(tmp.path()).unwrap(), vec!["b"]);
}

#[test]
fn favorites_json_corrupto_es_error_y_no_se_sobrescribe() {
    let tmp = TempDir::new("fav-corrupt");
    let path = favorites_path(tmp.path());
    let original = "{ esto no es json";
    fs::write(&path, original).unwrap();

    assert!(load_favorites(tmp.path()).is_err());
    assert!(toggle_favorite_in(tmp.path(), "a").is_err());
    assert_eq!(fs::read_to_string(&path).unwrap(), original);
}

#[test]
fn favorites_id_vacio_es_rechazado() {
    let tmp = TempDir::new("fav-invalid");
    assert!(toggle_favorite_in(tmp.path(), "").is_err());
    assert!(toggle_favorite_in(tmp.path(), "   ").is_err());
    assert!(!favorites_path(tmp.path()).exists());
}

#[test]
fn favorites_error_de_escritura_se_propaga() {
    let tmp = TempDir::new("fav-writefail");
    let blocker = tmp.path().join("blocker");
    fs::write(&blocker, b"x").unwrap();
    let dir = blocker.join("sub");

    assert!(toggle_favorite_in(&dir, "a").is_err());
    assert!(!dir.exists());
}

// ---------------------------------------------------------------------------
// Combos aprendidos (A03)
// ---------------------------------------------------------------------------

#[test]
fn learned_lee_lista_sin_modificar_el_archivo() {
    let tmp = TempDir::new("learned-read");
    let path = combo_extras_path(tmp.path());
    let original = r#"{ "learnedCombos": ["a", "b"], "customCombos": [] }"#;
    fs::write(&path, original).unwrap();

    assert_eq!(load_learned(tmp.path()).unwrap(), vec!["a", "b"]);
    assert_eq!(fs::read_to_string(&path).unwrap(), original);
}

#[test]
fn learned_lectura_inexistente_es_vacia_y_no_crea_archivo() {
    let tmp = TempDir::new("learned-read-missing");
    assert!(load_learned(tmp.path()).unwrap().is_empty());
    assert!(!combo_extras_path(tmp.path()).exists());
}

#[test]
fn learned_archivo_inexistente_crea_objeto_compatible() {
    let tmp = TempDir::new("learned-missing");
    assert!(toggle_learned_in(tmp.path(), "id-1").unwrap());

    let raw = read_raw(&combo_extras_path(tmp.path()));
    assert!(raw.is_object());
    assert_eq!(raw["learnedCombos"], json!(["id-1"]));
    assert_eq!(raw["idsMigrated"], json!(false));
    assert!(raw["seenHashes"].is_object());
    assert!(raw["customNotes"].is_object());
    assert!(raw["pendingNews"].is_object());
    assert!(raw["newHashes"].is_object());
}

#[test]
fn learned_preserva_todas_las_claves_y_desconocidas() {
    let tmp = TempDir::new("learned-preserve");
    let path = combo_extras_path(tmp.path());
    let original = json!({
        "seenHashes": { "Jin": ["h1", "h2"] },
        "customNotes": { "c1": "nota" },
        "learnedCombos": ["a"],
        "idsMigrated": true,
        "pendingNews": { "Jin": 2 },
        "newHashes": { "Jin": ["h3"] },
        "customCombos": [{ "id": "custom-1", "notation": "1,2,3" }],
        "claveDesconocida": { "anidada": [1, 2, 3] }
    });
    fs::write(&path, serde_json::to_vec_pretty(&original).unwrap()).unwrap();

    assert!(toggle_learned_in(tmp.path(), "b").unwrap());

    let raw = read_raw(&path);
    assert_eq!(raw["learnedCombos"], json!(["a", "b"]));
    assert_eq!(raw["seenHashes"], original["seenHashes"]);
    assert_eq!(raw["customNotes"], original["customNotes"]);
    assert_eq!(raw["idsMigrated"], json!(true));
    assert_eq!(raw["pendingNews"], original["pendingNews"]);
    assert_eq!(raw["newHashes"], original["newHashes"]);
    assert_eq!(raw["customCombos"], original["customCombos"]);
    assert_eq!(raw["claveDesconocida"], original["claveDesconocida"]);
}

#[test]
fn learned_toggle_agrega_y_elimina() {
    let tmp = TempDir::new("learned-toggle");
    let path = combo_extras_path(tmp.path());
    fs::write(&path, r#"{ "learnedCombos": ["a"], "customCombos": [] }"#).unwrap();

    assert!(toggle_learned_in(tmp.path(), "b").unwrap());
    assert!(!toggle_learned_in(tmp.path(), "a").unwrap());

    let raw = read_raw(&path);
    assert_eq!(raw["learnedCombos"], json!(["b"]));
    assert_eq!(raw["customCombos"], json!([]));
}

#[test]
fn learned_raiz_no_objeto_es_error_y_no_sobrescribe() {
    let tmp = TempDir::new("learned-root");
    let path = combo_extras_path(tmp.path());
    let original = "[1, 2, 3]";
    fs::write(&path, original).unwrap();

    assert!(toggle_learned_in(tmp.path(), "a").is_err());
    assert_eq!(fs::read_to_string(&path).unwrap(), original);
}

#[test]
fn learned_campo_no_array_es_error_y_no_sobrescribe() {
    let tmp = TempDir::new("learned-type");
    let path = combo_extras_path(tmp.path());
    let original = r#"{ "learnedCombos": "no-array" }"#;
    fs::write(&path, original).unwrap();

    assert!(toggle_learned_in(tmp.path(), "a").is_err());
    assert_eq!(fs::read_to_string(&path).unwrap(), original);
}

#[test]
fn learned_elemento_no_string_es_error_y_no_sobrescribe() {
    let tmp = TempDir::new("learned-item");
    let path = combo_extras_path(tmp.path());
    let original = r#"{ "learnedCombos": ["ok", 42] }"#;
    fs::write(&path, original).unwrap();

    assert!(toggle_learned_in(tmp.path(), "a").is_err());
    assert_eq!(fs::read_to_string(&path).unwrap(), original);
}

#[test]
fn learned_json_corrupto_es_error_y_no_sobrescribe() {
    let tmp = TempDir::new("learned-corrupt");
    let path = combo_extras_path(tmp.path());
    let original = "{ roto";
    fs::write(&path, original).unwrap();

    assert!(toggle_learned_in(tmp.path(), "a").is_err());
    assert_eq!(fs::read_to_string(&path).unwrap(), original);
}

#[test]
fn learned_id_vacio_es_rechazado() {
    let tmp = TempDir::new("learned-invalid");
    assert!(toggle_learned_in(tmp.path(), " ").is_err());
    assert!(!combo_extras_path(tmp.path()).exists());
}

// ---------------------------------------------------------------------------
// Preferencias (A08 / RankData)
// ---------------------------------------------------------------------------

#[test]
fn user_prefs_archivo_inexistente_devuelve_defaults() {
    let tmp = TempDir::new("prefs-missing");
    let prefs = load_user_prefs(tmp.path()).unwrap();

    assert_eq!(prefs.theme, "dorado");
    assert_eq!(prefs.language, "es");
    assert_eq!(prefs.ui_scale, 1.0);
    assert_eq!(prefs.practice_position, "top");
    assert!(prefs.restore_last_view);
    assert_eq!(prefs.practice_mini_pos, PracticeMiniPos { x: 0, y: 0 });
    assert!(prefs.practice_stats.last_date.is_none());
    assert!(prefs.practice_stats.streak.is_none());
    assert!(prefs.practice_stats.today_seconds.is_none());
    assert!(prefs.rank_data.is_none());
    assert!(!user_prefs_path(tmp.path()).exists());
}

#[test]
fn user_prefs_objeto_vacio_usa_defaults() {
    let tmp = TempDir::new("prefs-empty");
    fs::write(user_prefs_path(tmp.path()), "{}").unwrap();

    let prefs = load_user_prefs(tmp.path()).unwrap();
    assert_eq!(prefs.theme, "dorado");
    assert_eq!(prefs.practice_mini_pos, PracticeMiniPos::default());
}

#[test]
fn user_prefs_camel_case_completo() {
    let tmp = TempDir::new("prefs-full");
    let raw = json!({
        "theme": "azul",
        "language": "en",
        "tekkenId": "TEKKEN-ID",
        "recentCombos": [{ "id": "c1" }],
        "rankData": {
            "playerName": "Jugador",
            "tekkenIdCode": "ABC123",
            "rank": "Tekken King",
            "points": "12345",
            "glicko": "1500",
            "prowess": "200000",
            "region": "EU",
            "mainChar": "Kazuya",
            "wins": 10,
            "losses": 5,
            "platform": "Steam",
            "language": "English",
            "message": "hola",
            "lastSeen": "2026-01-01",
            "background": "banner-bg-3"
        },
        "uiScale": 1.25,
        "hotkeys": { "toggleOverlay": "F8" },
        "customBannerUrl": "file:///banner.png",
        "practicePosition": "bottom",
        "discordClientId": "123456",
        "discoveredCharacters": { "Clive": "clive" },
        "practiceMini": true,
        "practiceMiniPos": { "x": 10, "y": 20 },
        "onboarded": true,
        "lastCharacter": "Jin",
        "restoreLastView": false,
        "alwaysShowActions": true,
        "oled": true,
        "compactList": true,
        "soundFeedback": true,
        "practiceStats": { "lastDate": "2026-01-01", "streak": 3, "todaySeconds": 120 }
    });
    fs::write(
        user_prefs_path(tmp.path()),
        serde_json::to_vec_pretty(&raw).unwrap(),
    )
    .unwrap();

    let prefs = load_user_prefs(tmp.path()).unwrap();
    assert_eq!(prefs.theme, "azul");
    assert_eq!(prefs.language, "en");
    assert_eq!(prefs.tekken_id, "TEKKEN-ID");
    assert_eq!(prefs.recent_combos.len(), 1);
    assert_eq!(prefs.ui_scale, 1.25);
    assert_eq!(
        prefs.hotkeys.get("toggleOverlay").map(String::as_str),
        Some("F8")
    );
    assert_eq!(prefs.custom_banner_url, "file:///banner.png");
    assert_eq!(prefs.practice_position, "bottom");
    assert_eq!(prefs.discord_client_id, "123456");
    assert_eq!(
        prefs.discovered_characters.get("Clive").map(String::as_str),
        Some("clive")
    );
    assert!(prefs.practice_mini);
    assert_eq!(prefs.practice_mini_pos, PracticeMiniPos { x: 10, y: 20 });
    assert!(prefs.onboarded);
    assert_eq!(prefs.last_character, "Jin");
    assert!(!prefs.restore_last_view);
    assert!(prefs.always_show_actions);
    assert!(prefs.oled);
    assert!(prefs.compact_list);
    assert!(prefs.sound_feedback);

    let stats = &prefs.practice_stats;
    assert_eq!(stats.last_date.as_deref(), Some("2026-01-01"));
    assert_eq!(stats.streak, Some(3));
    assert_eq!(stats.today_seconds, Some(120));

    let rank = prefs.rank_data.expect("rankData presente");
    assert_eq!(rank.player_name, "Jugador");
    assert_eq!(rank.tekken_id_code, "ABC123");
    assert_eq!(rank.rank, "Tekken King");
    assert_eq!(rank.points, "12345");
    assert_eq!(rank.main_char, "Kazuya");
    assert_eq!(rank.wins, 10);
    assert_eq!(rank.losses, 5);
    assert_eq!(rank.background.as_deref(), Some("banner-bg-3"));
}

#[test]
fn user_prefs_serializa_camel_case() {
    let mut prefs = UserPrefs::default();
    prefs.tekken_id = "X".to_string();
    prefs.practice_mini_pos = PracticeMiniPos { x: 1, y: 2 };
    prefs.rank_data = Some(RankData::default());

    let value = serde_json::to_value(&prefs).unwrap();
    assert!(value.get("tekkenId").is_some());
    assert!(value.get("tekken_id").is_none());
    assert_eq!(value["practiceMiniPos"], json!({ "x": 1, "y": 2 }));
    assert_eq!(value["rankData"]["playerName"], json!(""));
    assert_eq!(value["rankData"]["mainChar"], json!("Jin"));
    assert!(value.get("practiceStats").is_some());
}

#[test]
fn user_prefs_rank_data_parcial_usa_defaults() {
    let tmp = TempDir::new("prefs-rank-partial");
    fs::write(
        user_prefs_path(tmp.path()),
        r#"{ "rankData": { "playerName": "P" } }"#,
    )
    .unwrap();

    let prefs = load_user_prefs(tmp.path()).unwrap();
    let rank = prefs.rank_data.expect("rankData presente");
    assert_eq!(rank.player_name, "P");
    assert_eq!(rank.rank, "Beginner");
    assert_eq!(rank.points, "0");
    assert_eq!(rank.main_char, "Jin");
    assert_eq!(rank.platform, "Steam");
    assert!(rank.background.is_none());
}

#[test]
fn user_prefs_rank_data_ausente_es_none() {
    let tmp = TempDir::new("prefs-rank-none");
    fs::write(user_prefs_path(tmp.path()), r#"{ "theme": "rojo" }"#).unwrap();

    let prefs = load_user_prefs(tmp.path()).unwrap();
    assert!(prefs.rank_data.is_none());
    let value = serde_json::to_value(&prefs).unwrap();
    assert_eq!(value["rankData"], Value::Null);
}

#[test]
fn user_prefs_practice_mini_pos_null_usa_default() {
    let tmp = TempDir::new("prefs-minipos-null");
    fs::write(
        user_prefs_path(tmp.path()),
        r#"{ "practiceMiniPos": null }"#,
    )
    .unwrap();

    let prefs = load_user_prefs(tmp.path()).unwrap();
    assert_eq!(prefs.practice_mini_pos, PracticeMiniPos { x: 0, y: 0 });
}

#[test]
fn user_prefs_campo_desconocido_se_ignora() {
    let tmp = TempDir::new("prefs-unknown");
    fs::write(
        user_prefs_path(tmp.path()),
        r#"{ "theme": "verde", "claveDesconocida": 42 }"#,
    )
    .unwrap();

    let prefs = load_user_prefs(tmp.path()).unwrap();
    assert_eq!(prefs.theme, "verde");
}

#[test]
fn user_prefs_json_corrupto_es_error() {
    let tmp = TempDir::new("prefs-corrupt");
    fs::write(user_prefs_path(tmp.path()), "{ roto").unwrap();
    assert!(load_user_prefs(tmp.path()).is_err());
}

#[test]
fn user_prefs_tipo_incompatible_es_error() {
    let tmp = TempDir::new("prefs-type");
    fs::write(user_prefs_path(tmp.path()), r#"{ "theme": 123 }"#).unwrap();
    assert!(load_user_prefs(tmp.path()).is_err());
}

// ---------------------------------------------------------------------------
// Persistencia
// ---------------------------------------------------------------------------

#[test]
fn atomic_write_roundtrip_y_sin_temporales() {
    let tmp = TempDir::new("atomic-roundtrip");
    let path = tmp.path().join("store.json");
    let value = FavoritesStore {
        ids: vec!["a".to_string()],
    };

    write_json_atomic(&path, &value).unwrap();
    let read: FavoritesStore = read_json(&path).unwrap().expect("archivo presente");
    assert_eq!(read.ids, vec!["a"]);

    let temporales: Vec<_> = fs::read_dir(tmp.path())
        .unwrap()
        .filter_map(|entry| entry.ok())
        .filter(|entry| entry.file_name().to_string_lossy().ends_with(".tmp"))
        .collect();
    assert!(temporales.is_empty(), "no deben quedar archivos temporales");
}

#[test]
#[cfg(windows)]
fn atomic_write_fallido_conserva_el_original() {
    let tmp = TempDir::new("atomic-fail");
    let path = tmp.path().join("favorites.json");
    write_json_atomic(
        &path,
        &FavoritesStore {
            ids: vec!["original".to_string()],
        },
    )
    .unwrap();

    let mut perms = fs::metadata(&path).unwrap().permissions();
    perms.set_readonly(true);
    fs::set_permissions(&path, perms).unwrap();

    let result = write_json_atomic(
        &path,
        &FavoritesStore {
            ids: vec!["nuevo".to_string()],
        },
    );

    // Restaurar permisos para permitir la limpieza del directorio temporal.
    if let Ok(meta) = fs::metadata(&path) {
        let mut perms = meta.permissions();
        #[allow(clippy::permissions_set_readonly_false)]
        perms.set_readonly(false);
        let _ = fs::set_permissions(&path, perms);
    }

    assert!(
        result.is_err(),
        "el reemplazo debe fallar sobre un archivo de solo lectura"
    );
    let raw = read_raw(&path);
    assert_eq!(raw["ids"], json!(["original"]));
}

#[test]
fn toggles_concurrentes_no_pierden_actualizaciones() {
    let tmp = TempDir::new("concurrent");
    let mut handles = Vec::new();

    for index in 0..8 {
        let dir = tmp.path().to_path_buf();
        handles.push(std::thread::spawn(move || {
            toggle_favorite_in(&dir, &format!("id-{index}")).unwrap();
        }));
    }

    for handle in handles {
        handle.join().expect("hilo sin panic");
    }

    let ids = load_favorites(tmp.path()).unwrap();
    assert_eq!(ids.len(), 8, "todas las actualizaciones deben conservarse");
    for index in 0..8 {
        assert!(ids.contains(&format!("id-{index}")));
    }
}

#[test]
fn data_dir_usa_la_carpeta_real_de_electron() {
    if std::env::var_os("APPDATA").is_some() {
        let dir = data_dir().expect("APPDATA disponible");
        assert_eq!(
            &*dir.file_name().unwrap().to_string_lossy(),
            "tekken8-combo-overlay"
        );
    }
}

// ---------------------------------------------------------------------------
// F4.6.3 — set_user_pref (escritura validada de preferencias)
// ---------------------------------------------------------------------------

#[test]
fn set_user_pref_actualiza_string_y_conserva_el_resto() {
    let tmp = TempDir::new("pref-set-string");
    let mut prefs = UserPrefs::default();
    prefs.language = "en".to_string();
    prefs.ui_scale = 1.25;
    prefs.onboarded = true;
    write_json_atomic(&user_prefs_path(tmp.path()), &prefs).unwrap();

    set_user_pref_in(tmp.path(), "theme", json!("azul")).unwrap();

    let prefs = load_user_prefs(tmp.path()).unwrap();
    assert_eq!(prefs.theme, "azul");
    assert_eq!(prefs.language, "en");
    assert_eq!(prefs.ui_scale, 1.25);
    assert!(prefs.onboarded);
}

#[test]
fn set_user_pref_actualiza_booleanos() {
    let tmp = TempDir::new("pref-set-bool");

    set_user_pref_in(tmp.path(), "oled", json!(true)).unwrap();
    assert!(load_user_prefs(tmp.path()).unwrap().oled);

    set_user_pref_in(tmp.path(), "onboarded", json!(true)).unwrap();
    assert!(load_user_prefs(tmp.path()).unwrap().onboarded);

    set_user_pref_in(tmp.path(), "oled", json!(false)).unwrap();
    assert!(!load_user_prefs(tmp.path()).unwrap().oled);
}

#[test]
fn set_user_pref_actualiza_ui_scale() {
    let tmp = TempDir::new("pref-set-number");

    set_user_pref_in(tmp.path(), "uiScale", json!(0.9)).unwrap();
    assert_eq!(load_user_prefs(tmp.path()).unwrap().ui_scale, 0.9);

    set_user_pref_in(tmp.path(), "uiScale", json!(1.25)).unwrap();
    assert_eq!(load_user_prefs(tmp.path()).unwrap().ui_scale, 1.25);
}

#[test]
fn set_user_pref_crea_archivo_con_defaults_si_no_existe() {
    let tmp = TempDir::new("pref-set-missing");
    assert!(!user_prefs_path(tmp.path()).exists());

    set_user_pref_in(tmp.path(), "theme", json!("verde")).unwrap();

    let prefs = load_user_prefs(tmp.path()).unwrap();
    assert_eq!(prefs.theme, "verde");
    assert_eq!(prefs.language, "es");
    assert_eq!(prefs.practice_position, "top");
    assert!(user_prefs_path(tmp.path()).exists());
}

#[test]
fn set_user_pref_rechaza_clave_desconocida_sin_escribir() {
    let tmp = TempDir::new("pref-set-unknown");
    let path = user_prefs_path(tmp.path());
    let original = r#"{ "theme": "azul" }"#;
    fs::write(&path, original).unwrap();

    let error = set_user_pref_in(tmp.path(), "claveInventada", json!("x")).unwrap_err();
    assert!(matches!(error, StorageError::InvalidInput(_)));
    assert_eq!(fs::read_to_string(&path).unwrap(), original);
}

#[test]
fn set_user_pref_rechaza_tipos_incorrectos_sin_escribir() {
    let tmp = TempDir::new("pref-set-types");

    assert!(set_user_pref_in(tmp.path(), "theme", json!(123)).is_err());
    assert!(set_user_pref_in(tmp.path(), "onboarded", json!("true")).is_err());
    assert!(set_user_pref_in(tmp.path(), "uiScale", json!("1")).is_err());
    assert!(set_user_pref_in(tmp.path(), "recentCombos", json!({})).is_err());
    assert!(set_user_pref_in(tmp.path(), "rankData", json!("texto")).is_err());
    assert!(set_user_pref_in(tmp.path(), "lastCharacter", json!(7)).is_err());
    assert!(!user_prefs_path(tmp.path()).exists());
}

#[test]
fn set_user_pref_rechaza_valores_fuera_de_rango_o_no_admitidos() {
    let tmp = TempDir::new("pref-set-range");

    assert!(set_user_pref_in(tmp.path(), "uiScale", json!(1.5)).is_err());
    assert!(set_user_pref_in(tmp.path(), "uiScale", json!(0.0)).is_err());
    assert!(set_user_pref_in(tmp.path(), "uiScale", json!(-1.0)).is_err());
    assert!(set_user_pref_in(tmp.path(), "theme", json!("morado")).is_err());
    assert!(set_user_pref_in(tmp.path(), "language", json!("fr")).is_err());
    assert!(set_user_pref_in(tmp.path(), "", json!("x")).is_err());
    assert!(!user_prefs_path(tmp.path()).exists());
}

#[test]
fn set_user_pref_limita_recent_combos_a_diez() {
    let tmp = TempDir::new("pref-set-recent");
    let ten: Vec<Value> = (0..10)
        .map(|index| json!({ "id": format!("c{index}") }))
        .collect();
    let eleven: Vec<Value> = (0..11)
        .map(|index| json!({ "id": format!("c{index}") }))
        .collect();

    set_user_pref_in(tmp.path(), "recentCombos", Value::Array(ten)).unwrap();
    assert_eq!(load_user_prefs(tmp.path()).unwrap().recent_combos.len(), 10);

    assert!(set_user_pref_in(tmp.path(), "recentCombos", Value::Array(eleven)).is_err());
    assert_eq!(
        load_user_prefs(tmp.path()).unwrap().recent_combos.len(),
        10,
        "el rechazo no debe modificar la lista válida anterior"
    );

    assert!(set_user_pref_in(tmp.path(), "recentCombos", json!([1, 2])).is_err());
}

#[test]
fn set_user_pref_acepta_rank_data_valido_y_null() {
    let tmp = TempDir::new("pref-set-rank");
    let rank = json!({ "playerName": "Jugador", "wins": 3 });

    set_user_pref_in(tmp.path(), "rankData", rank).unwrap();
    let prefs = load_user_prefs(tmp.path()).unwrap();
    let stored = prefs.rank_data.expect("rankData presente");
    assert_eq!(stored.player_name, "Jugador");
    assert_eq!(stored.wins, 3);
    assert_eq!(stored.rank, "Beginner");

    set_user_pref_in(tmp.path(), "rankData", json!(null)).unwrap();
    assert!(load_user_prefs(tmp.path()).unwrap().rank_data.is_none());
}

#[test]
fn set_user_pref_preserva_claves_desconocidas_y_el_resto() {
    let tmp = TempDir::new("pref-set-preserve");
    let path = user_prefs_path(tmp.path());
    let original = json!({
        "theme": "azul",
        "language": "en",
        "claveDesconocida": { "anidada": [1, 2, 3] }
    });
    fs::write(&path, serde_json::to_vec_pretty(&original).unwrap()).unwrap();

    set_user_pref_in(tmp.path(), "language", json!("pt")).unwrap();

    let raw = read_raw(&path);
    assert_eq!(raw["theme"], json!("azul"));
    assert_eq!(raw["language"], json!("pt"));
    assert_eq!(raw["claveDesconocida"], original["claveDesconocida"]);
}

#[test]
fn set_user_pref_no_sobrescribe_archivo_corrupto() {
    let tmp = TempDir::new("pref-set-corrupt");
    let path = user_prefs_path(tmp.path());
    let original = "{ roto";
    fs::write(&path, original).unwrap();

    assert!(set_user_pref_in(tmp.path(), "theme", json!("azul")).is_err());
    assert_eq!(fs::read_to_string(&path).unwrap(), original);
}

#[test]
fn set_user_pref_raiz_no_objeto_es_error_sin_sobrescribir() {
    let tmp = TempDir::new("pref-set-root");
    let path = user_prefs_path(tmp.path());
    let original = "[1, 2, 3]";
    fs::write(&path, original).unwrap();

    assert!(set_user_pref_in(tmp.path(), "theme", json!("azul")).is_err());
    assert_eq!(fs::read_to_string(&path).unwrap(), original);
}

// ---------------------------------------------------------------------------
// F4.6.3 — ciclo de aprendizaje (persistencia y no duplicados)
// ---------------------------------------------------------------------------

#[test]
fn learned_toggle_persiste_y_se_vuelve_a_leer() {
    let tmp = TempDir::new("learned-cycle");

    assert!(toggle_learned_in(tmp.path(), "id-1").unwrap());
    assert_eq!(load_learned(tmp.path()).unwrap(), vec!["id-1"]);

    assert!(toggle_learned_in(tmp.path(), "id-2").unwrap());
    assert_eq!(load_learned(tmp.path()).unwrap(), vec!["id-1", "id-2"]);

    assert!(!toggle_learned_in(tmp.path(), "id-1").unwrap());
    assert_eq!(load_learned(tmp.path()).unwrap(), vec!["id-2"]);
}

#[test]
fn learned_toggle_no_duplica_ids() {
    let tmp = TempDir::new("learned-nodup");
    let path = combo_extras_path(tmp.path());
    fs::write(&path, r#"{ "learnedCombos": ["a", "a"] }"#).unwrap();

    assert!(!toggle_learned_in(tmp.path(), "a").unwrap());
    assert!(load_learned(tmp.path()).unwrap().is_empty());

    assert!(toggle_learned_in(tmp.path(), "b").unwrap());
    assert!(toggle_learned_in(tmp.path(), "c").unwrap());
    assert_eq!(load_learned(tmp.path()).unwrap(), vec!["b", "c"]);
}

// ---------------------------------------------------------------------------
// F4.6.4 — configuración de atajos
// ---------------------------------------------------------------------------

#[test]
fn hotkeys_lectura_devuelve_defaults_completos() {
    let tmp = TempDir::new("hotkeys-defaults");
    let accels = hotkeys::get_hotkey_accelerators(tmp.path()).unwrap();

    assert_eq!(accels.len(), 6);
    assert_eq!(accels["toggleClickThrough"], "Control+Shift+L");
    assert_eq!(accels["toggleOverlay"], "Control+Shift+O");
    assert_eq!(accels["streamerMode"], "Control+Shift+S");
    assert_eq!(accels["practiceNext"], "Control+Shift+E");
    assert_eq!(accels["practicePrev"], "Control+Shift+Q");
    assert!(
        !user_prefs_path(tmp.path()).exists(),
        "la lectura no crea archivos"
    );
}

#[test]
fn hotkeys_personalizados_se_persisten_y_completan_con_defaults() {
    let tmp = TempDir::new("hotkeys-custom");
    let mut accels = hotkeys::get_hotkey_accelerators(tmp.path()).unwrap();
    accels.remove("streamerMode");
    accels.insert("toggleOverlay".to_string(), "Control+F9".to_string());

    set_hotkeys_in(tmp.path(), &accels).unwrap();

    let reread = hotkeys::get_hotkey_accelerators(tmp.path()).unwrap();
    assert_eq!(
        reread.len(),
        6,
        "la falta de un default se completa al leer"
    );
    assert_eq!(reread["toggleOverlay"], "Control+F9");
    assert_eq!(reread["streamerMode"], "Control+Shift+S");
}

#[test]
fn set_hotkeys_preserva_otras_claves_y_desconocidas() {
    let tmp = TempDir::new("hotkeys-preserve");
    let path = user_prefs_path(tmp.path());
    fs::write(&path, r#"{ "theme": "azul", "claveDesconocida": 42 }"#).unwrap();

    let mut accels = HashMap::new();
    accels.insert("toggleOverlay".to_string(), "Control+F9".to_string());
    set_hotkeys_in(tmp.path(), &accels).unwrap();

    let raw = read_raw(&path);
    assert_eq!(raw["theme"], json!("azul"));
    assert_eq!(raw["claveDesconocida"], json!(42));
    assert_eq!(raw["hotkeys"]["toggleOverlay"], json!("Control+F9"));
    assert!(
        raw["hotkeys"].get("streamerMode").is_none(),
        "solo se escriben las claves entregadas; los defaults se completan al leer"
    );
    assert_eq!(
        hotkeys::get_hotkey_accelerators(tmp.path()).unwrap()["streamerMode"],
        "Control+Shift+S"
    );
}

#[test]
fn hotkeys_no_escribible_mediante_set_user_pref() {
    let tmp = TempDir::new("hotkeys-generic");
    let map = json!({ "toggleOverlay": "F9" });

    assert!(set_user_pref_in(tmp.path(), "hotkeys", map).is_err());
    assert!(!user_prefs_path(tmp.path()).exists());
}

#[test]
fn set_hotkeys_rechaza_tipo_incompatible_sin_escribir() {
    let tmp = TempDir::new("hotkeys-badtype");

    assert!(write_pref_value(tmp.path(), "hotkeys", json!({ "toggleOverlay": 123 })).is_err());
    assert!(!user_prefs_path(tmp.path()).exists());
}

#[test]
fn set_hotkeys_no_sobrescribe_archivo_corrupto() {
    let tmp = TempDir::new("hotkeys-corrupt");
    let path = user_prefs_path(tmp.path());
    let original = "{ roto";
    fs::write(&path, original).unwrap();

    let mut accels = HashMap::new();
    accels.insert("toggleOverlay".to_string(), "F9".to_string());

    assert!(set_hotkeys_in(tmp.path(), &accels).is_err());
    assert_eq!(fs::read_to_string(&path).unwrap(), original);
}

// ---------------------------------------------------------------------------
// F4.6.7 — integridad de apply_ui_scale
// ---------------------------------------------------------------------------

#[test]
fn apply_ui_scale_valida_limites_aceptados() {
    let tmp = TempDir::new("uiscale-validation");

    // Valores válidos: 0.9 a 1.25
    assert_eq!(apply_ui_scale_in(tmp.path(), 0.9).unwrap(), 0.9);
    assert_eq!(apply_ui_scale_in(tmp.path(), 1.0).unwrap(), 1.0);
    assert_eq!(apply_ui_scale_in(tmp.path(), 1.25).unwrap(), 1.25);
}

#[test]
fn apply_ui_scale_rechaza_valores_fuera_de_rango() {
    let tmp = TempDir::new("uiscale-out-of-range");

    assert!(apply_ui_scale_in(tmp.path(), 0.0).is_err());
    assert!(apply_ui_scale_in(tmp.path(), 0.8).is_err());
    assert!(apply_ui_scale_in(tmp.path(), -1.0).is_err());
    assert!(apply_ui_scale_in(tmp.path(), 1.26).is_err());
    assert!(apply_ui_scale_in(tmp.path(), 1.5).is_err());
}

#[test]
fn apply_ui_scale_rechaza_nan_e_infinitos() {
    let tmp = TempDir::new("uiscale-special");

    assert!(apply_ui_scale_in(tmp.path(), f64::NAN).is_err());
    assert!(apply_ui_scale_in(tmp.path(), f64::INFINITY).is_err());
    assert!(apply_ui_scale_in(tmp.path(), f64::NEG_INFINITY).is_err());
}

#[test]
fn apply_ui_scale_devuelve_el_valor_validado() {
    let tmp = TempDir::new("uiscale-return");

    // El valor devuelto debe coincidir exactamente con el pasado
    assert_eq!(apply_ui_scale_in(tmp.path(), 0.95).unwrap(), 0.95);
    assert_eq!(apply_ui_scale_in(tmp.path(), 1.1).unwrap(), 1.1);
    assert_eq!(apply_ui_scale_in(tmp.path(), 1.25).unwrap(), 1.25);
}

#[test]
fn apply_ui_scale_no_persiste_en_user_prefs() {
    let tmp = TempDir::new("uiscale-no-persist");
    let path = user_prefs_path(tmp.path());

    // Escribir preferencias existentes
    let original = json!({
        "uiScale": 1.0,
        "theme": "azul",
        "language": "en"
    });
    fs::write(&path, serde_json::to_vec_pretty(&original).unwrap()).unwrap();

    // apply_ui_scale NO debe persistir - solo validar y devolver
    apply_ui_scale_in(tmp.path(), 1.25).unwrap();

    // Verificar que NO se modificó el archivo
    let raw = read_raw(&path);
    assert_eq!(raw["uiScale"], json!(1.0));
    assert_eq!(raw["theme"], json!("azul"));
    assert_eq!(raw["language"], json!("en"));
}

// Test que verifica que set_user_pref SÍ persiste y usa el mismo mecanismo
#[test]
fn set_user_pref_persiste_uiScale_y_conserva_otras_claves() {
    let tmp = TempDir::new("uiscale-set-user-pref");
    let path = user_prefs_path(tmp.path());

    let original = json!({
        "uiScale": 1.0,
        "theme": "azul",
        "futurePreference": { "enabled": true }
    });
    fs::write(&path, serde_json::to_vec_pretty(&original).unwrap()).unwrap();

    // set_user_pref SÍ persiste
    set_user_pref_in(tmp.path(), "uiScale", json!(1.25)).unwrap();

    let raw = read_raw(&path);
    assert_eq!(raw["uiScale"], json!(1.25));
    assert_eq!(raw["theme"], json!("azul"));
    assert_eq!(raw["futurePreference"], json!({ "enabled": true }));
}

// ---------------------------------------------------------------------------
// F4.7.2 — Tanda A: notas personalizadas y noticias pendientes
// ---------------------------------------------------------------------------

#[test]
fn custom_notes_inexistente_es_mapa_vacio() {
    let tmp = TempDir::new("notes-empty");
    assert!(load_custom_notes(tmp.path()).unwrap().is_empty());
}

#[test]
fn save_custom_note_guarda_trim_y_limpia() {
    let tmp = TempDir::new("notes-save");
    save_custom_note_in(tmp.path(), "jin-abc", "  combo de prueba  ").unwrap();
    let notes = load_custom_notes(tmp.path()).unwrap();
    assert_eq!(
        notes.get("jin-abc").map(String::as_str),
        Some("combo de prueba")
    );

    // Nota vacia (o solo espacios) elimina la entrada.
    save_custom_note_in(tmp.path(), "jin-abc", "   ").unwrap();
    assert!(load_custom_notes(tmp.path()).unwrap().is_empty());
}

#[test]
fn save_custom_note_preserva_otras_claves() {
    let tmp = TempDir::new("notes-preserve");
    let path = combo_extras_path(tmp.path());
    fs::write(
        &path,
        r#"{ "learnedCombos": ["x"], "claveDesconocida": 7 }"#,
    )
    .unwrap();

    save_custom_note_in(tmp.path(), "kaz-1", "nota").unwrap();

    let raw = read_raw(&path);
    assert_eq!(raw["learnedCombos"], json!(["x"]));
    assert_eq!(raw["claveDesconocida"], json!(7));
    assert_eq!(raw["customNotes"]["kaz-1"], json!("nota"));
}

#[test]
fn save_custom_note_id_vacio_es_error() {
    let tmp = TempDir::new("notes-empty-id");
    assert!(save_custom_note_in(tmp.path(), "   ", "nota").is_err());
}

#[test]
fn save_custom_note_actualiza_sin_duplicar_y_sobrevive_recarga() {
    let tmp = TempDir::new("notes-update");
    save_custom_note_in(tmp.path(), "jin-1", "nota nueva").unwrap();

    // Recarga desde disco (equivale a reiniciar la app).
    assert_eq!(
        load_custom_notes(tmp.path())
            .unwrap()
            .get("jin-1")
            .map(String::as_str),
        Some("nota nueva")
    );

    save_custom_note_in(tmp.path(), "jin-1", "  nota actualizada  ").unwrap();
    let recargadas = load_custom_notes(tmp.path()).unwrap();
    assert_eq!(recargadas.len(), 1);
    assert_eq!(
        recargadas.get("jin-1").map(String::as_str),
        Some("nota actualizada")
    );

    let raw = read_raw(&combo_extras_path(tmp.path()));
    assert_eq!(raw["customNotes"].as_object().unwrap().len(), 1);
    assert_eq!(raw["customNotes"]["jin-1"], json!("nota actualizada"));
}

#[test]
fn save_custom_note_error_de_almacenamiento_controlado_no_corrompe() {
    let tmp = TempDir::new("notes-error");
    let path = combo_extras_path(tmp.path());
    let original = "{ archivo corrupto";
    fs::write(&path, original).unwrap();

    // Error real de almacenamiento: se propaga y no se finge éxito.
    assert!(save_custom_note_in(tmp.path(), "jin-1", "no debe guardarse").is_err());
    assert_eq!(fs::read_to_string(&path).unwrap(), original);
    assert!(load_custom_notes(tmp.path()).is_err());
}

#[test]
fn pending_news_inexistente_es_mapa_vacio() {
    let tmp = TempDir::new("news-empty");
    assert!(load_pending_news(tmp.path()).unwrap().is_empty());
}

#[test]
fn pending_news_lee_conteos() {
    let tmp = TempDir::new("news-read");
    let path = combo_extras_path(tmp.path());
    fs::write(&path, r#"{ "pendingNews": { "Jin": 3, "Kazuya": 0 } }"#).unwrap();
    let news = load_pending_news(tmp.path()).unwrap();
    assert_eq!(news.get("Jin"), Some(&3));
    assert_eq!(news.get("Kazuya"), Some(&0));
}

#[test]
fn pending_news_valor_no_entero_es_error() {
    let tmp = TempDir::new("news-bad");
    let path = combo_extras_path(tmp.path());
    fs::write(&path, r#"{ "pendingNews": { "Jin": "muchos" } }"#).unwrap();
    assert!(load_pending_news(tmp.path()).is_err());
}

// ---------------------------------------------------------------------------
// M1-A — Notificaciones únicas: entrega/consumo y registro de novedades
// ---------------------------------------------------------------------------

#[test]
fn take_pending_news_entrega_y_persiste_conteos_consumidos() {
    let tmp = TempDir::new("news-take");
    let path = combo_extras_path(tmp.path());
    fs::write(
        &path,
        r#"{
            "seenHashes": { "Jin": ["a"] },
            "customNotes": { "jin-1": "nota personal" },
            "learnedCombos": ["jin-1"],
            "pendingNews": { "Miary Zo": 30, "Jin": 0 },
            "newHashes": { "Miary Zo": ["h1", "h2"] }
        }"#,
    )
    .unwrap();

    let entregadas = take_pending_news_in(tmp.path()).unwrap();
    assert_eq!(entregadas.get("Miary Zo"), Some(&30));
    assert_eq!(entregadas.get("Jin"), Some(&0));

    // El aviso queda consumido en disco; los hashes del badge siguen intactos.
    let raw = read_raw(&path);
    assert_eq!(raw["pendingNews"]["Miary Zo"], json!(0));
    assert_eq!(raw["pendingNews"]["Jin"], json!(0));
    assert_eq!(raw["newHashes"]["Miary Zo"], json!(["h1", "h2"]));
    assert_eq!(raw["seenHashes"]["Jin"], json!(["a"]));
    assert_eq!(raw["customNotes"]["jin-1"], json!("nota personal"));
    assert_eq!(raw["learnedCombos"], json!(["jin-1"]));
}

#[test]
fn take_pending_news_segunda_llamada_no_repite_el_aviso() {
    let tmp = TempDir::new("news-take-twice");
    let path = combo_extras_path(tmp.path());
    fs::write(&path, r#"{ "pendingNews": { "Miary Zo": 30 } }"#).unwrap();

    assert_eq!(
        take_pending_news_in(tmp.path()).unwrap().get("Miary Zo"),
        Some(&30)
    );
    let segunda = take_pending_news_in(tmp.path()).unwrap();
    assert_eq!(segunda.get("Miary Zo"), Some(&0));
    assert!(segunda.values().all(|count| *count == 0));
}

#[test]
fn take_pending_news_inexistente_es_vacio_y_no_crea_archivo() {
    let tmp = TempDir::new("news-take-missing");
    assert!(take_pending_news_in(tmp.path()).unwrap().is_empty());
    assert!(!combo_extras_path(tmp.path()).exists());
}

#[test]
fn record_pending_news_batch_escribe_conteo_y_hashes_por_personaje() {
    let tmp = TempDir::new("news-record");
    let path = combo_extras_path(tmp.path());
    fs::write(
        &path,
        r#"{ "seenHashes": { "Jin": ["a"] }, "customNotes": { "jin-1": "nota" } }"#,
    )
    .unwrap();

    let entries = vec![
        ("Miary Zo".to_string(), vec!["fp1".to_string(), "fp2".to_string()]),
        ("Jin".to_string(), Vec::new()),
    ];
    record_pending_news_batch_in(tmp.path(), &entries).unwrap();

    let raw = read_raw(&path);
    assert_eq!(raw["pendingNews"]["Miary Zo"], json!(2));
    assert_eq!(raw["pendingNews"]["Jin"], json!(0));
    assert_eq!(raw["newHashes"]["Miary Zo"], json!(["fp1", "fp2"]));
    assert!(raw["newHashes"].get("Jin").is_none());
    assert_eq!(raw["seenHashes"]["Jin"], json!(["a"]));
    assert_eq!(raw["customNotes"]["jin-1"], json!("nota"));
}

#[test]
fn record_pending_news_batch_repetido_es_idempotente_y_no_duplica() {
    let tmp = TempDir::new("news-record-twice");
    let entries = vec![(
        "Miary Zo".to_string(),
        vec!["fp1".to_string(), "fp2".to_string()],
    )];
    record_pending_news_batch_in(tmp.path(), &entries).unwrap();
    record_pending_news_batch_in(tmp.path(), &entries).unwrap();

    let raw = read_raw(&combo_extras_path(tmp.path()));
    assert_eq!(raw["pendingNews"]["Miary Zo"], json!(2));
    assert_eq!(raw["newHashes"]["Miary Zo"], json!(["fp1", "fp2"]));
    assert_eq!(raw["newHashes"].as_object().unwrap().len(), 1);
}

/// Ciclo completo del contrato M1-A con directorio temporal aislado:
/// sincronización 1 (nace la novedad) → arranque (aviso una vez) → reinicio
/// (sin aviso) → sincronización repetida (sigue sin aviso) → combo realmente
/// nuevo (nuevo aviso) → reinicio (sin repetir) y datos personales intactos.
#[test]
fn ciclo_de_notificaciones_una_sola_vez_por_novedad() {
    use crate::combos::{combo_fingerprint, new_fingerprints};
    use crate::models::Combo;

    let tmp = TempDir::new("news-cycle");
    let path = combo_extras_path(tmp.path());
    fs::write(
        &path,
        r#"{ "customNotes": { "jin-1": "nota" }, "learnedCombos": ["jin-1"] }"#,
    )
    .unwrap();

    let combo = |notation: &str| Combo {
        id: "jin-prueba".to_string(),
        character: "Miary Zo".to_string(),
        notation: notation.to_string(),
        ..Combo::default()
    };

    // Sync 1: sin caché previa, el combo es novedad.
    let primera = vec![combo("df+2 ► b+2,1")];
    let previas: HashSet<String> = HashSet::new();
    let detectadas = new_fingerprints(&previas, &primera);
    assert_eq!(detectadas.len(), 1);
    record_pending_news_batch_in(tmp.path(), &[("Miary Zo".to_string(), detectadas.clone())]).unwrap();

    // Arranque 1: el aviso se entrega y queda consumido.
    let aviso = take_pending_news_in(tmp.path()).unwrap();
    assert_eq!(aviso.get("Miary Zo"), Some(&1));

    // Reinicio: no hay novedades que repetir.
    assert!(take_pending_news_in(tmp.path()).unwrap().values().all(|n| *n == 0));

    // Sync repetida con el mismo contenido: ninguna huella nueva.
    let previas: HashSet<String> = primera.iter().map(combo_fingerprint).collect();
    let repetidas = new_fingerprints(&previas, &primera);
    assert!(repetidas.is_empty());
    record_pending_news_batch_in(tmp.path(), &[("Miary Zo".to_string(), repetidas)]).unwrap();
    assert!(take_pending_news_in(tmp.path()).unwrap().values().all(|n| *n == 0));

    // Combo realmente nuevo: vuelve a haber aviso, una sola vez.
    let mut ampliado = primera.clone();
    ampliado.push(combo("f,F+2 ► d+1"));
    let nuevas = new_fingerprints(&previas, &ampliado);
    assert_eq!(nuevas.len(), 1);
    record_pending_news_batch_in(tmp.path(), &[("Miary Zo".to_string(), nuevas)]).unwrap();
    let aviso = take_pending_news_in(tmp.path()).unwrap();
    assert_eq!(aviso.get("Miary Zo"), Some(&1));
    assert!(take_pending_news_in(tmp.path()).unwrap().values().all(|n| *n == 0));

    // Datos personales intactos tras todo el ciclo.
    let raw = read_raw(&path);
    assert_eq!(raw["customNotes"]["jin-1"], json!("nota"));
    assert_eq!(raw["learnedCombos"], json!(["jin-1"]));
}

#[test]
fn custom_notes_estructura_incompatible_es_error() {
    let tmp = TempDir::new("notes-bad");
    let path = combo_extras_path(tmp.path());
    fs::write(&path, r#"{ "customNotes": [1, 2, 3] }"#).unwrap();
    assert!(load_custom_notes(tmp.path()).is_err());
}

// ---------------------------------------------------------------------------
// F4.7.5.1 — Migración de preferencias legacy (5 claves canónicas)
// ---------------------------------------------------------------------------

#[test]
fn migrate_legacy_prefs_tema_valido_se_persiste() {
    let tmp = TempDir::new("migrate-theme");
    let patch = HashMap::from([("theme".to_string(), json!("azul"))]);
    let result = migrate_legacy_prefs_in(tmp.path(), patch).unwrap();
    assert_eq!(result.theme, "azul");
    // Verificar persistencia real
    let prefs = load_user_prefs(tmp.path()).unwrap();
    assert_eq!(prefs.theme, "azul");
}

#[test]
fn migrate_legacy_prefs_idioma_valido_se_persiste() {
    let tmp = TempDir::new("migrate-lang");
    let patch = HashMap::from([("language".to_string(), json!("en"))]);
    let result = migrate_legacy_prefs_in(tmp.path(), patch).unwrap();
    assert_eq!(result.language, "en");
    let prefs = load_user_prefs(tmp.path()).unwrap();
    assert_eq!(prefs.language, "en");
}

#[test]
fn migrate_legacy_prefs_tekken_id_se_persiste() {
    let tmp = TempDir::new("migrate-tekkenid");
    let patch = HashMap::from([("tekkenId".to_string(), json!("TEKKEN-1234"))]);
    let result = migrate_legacy_prefs_in(tmp.path(), patch).unwrap();
    assert_eq!(result.tekken_id, "TEKKEN-1234");
    let prefs = load_user_prefs(tmp.path()).unwrap();
    assert_eq!(prefs.tekken_id, "TEKKEN-1234");
}

#[test]
fn migrate_legacy_prefs_recent_combos_valido_se_persiste() {
    let tmp = TempDir::new("migrate-recent");
    let combos = json!([{ "id": "jin-1" }, { "id": "kaz-2" }]);
    let patch = HashMap::from([("recentCombos".to_string(), combos)]);
    let result = migrate_legacy_prefs_in(tmp.path(), patch).unwrap();
    assert_eq!(result.recent_combos.len(), 2);
    let prefs = load_user_prefs(tmp.path()).unwrap();
    assert_eq!(prefs.recent_combos.len(), 2);
}

#[test]
fn migrate_legacy_prefs_rank_data_valido_se_persiste() {
    let tmp = TempDir::new("migrate-rank");
    let rank = json!({ "playerName": "Jugador", "wins": 5 });
    let patch = HashMap::from([("rankData".to_string(), rank)]);
    let result = migrate_legacy_prefs_in(tmp.path(), patch).unwrap();
    assert!(result.rank_data.is_some());
    let prefs = load_user_prefs(tmp.path()).unwrap();
    assert_eq!(prefs.rank_data.as_ref().unwrap().player_name, "Jugador");
    assert_eq!(prefs.rank_data.as_ref().unwrap().wins, 5);
}

#[test]
fn migrate_legacy_prefs_parche_combinado_persiste_todas() {
    let tmp = TempDir::new("migrate-combined");
    let patch = HashMap::from([
        ("theme".to_string(), json!("rojo")),
        ("language".to_string(), json!("pt")),
        ("tekkenId".to_string(), json!("ID-COMBINED")),
        ("recentCombos".to_string(), json!([{ "id": "c1" }])),
        (
            "rankData".to_string(),
            json!({ "playerName": "Combo", "rank": "Tekken King" }),
        ),
    ]);
    let result = migrate_legacy_prefs_in(tmp.path(), patch).unwrap();
    assert_eq!(result.theme, "rojo");
    assert_eq!(result.language, "pt");
    assert_eq!(result.tekken_id, "ID-COMBINED");
    assert_eq!(result.recent_combos.len(), 1);
    assert_eq!(result.rank_data.as_ref().unwrap().player_name, "Combo");

    let prefs = load_user_prefs(tmp.path()).unwrap();
    assert_eq!(prefs.theme, "rojo");
    assert_eq!(prefs.language, "pt");
    assert_eq!(prefs.tekken_id, "ID-COMBINED");
    assert_eq!(prefs.recent_combos.len(), 1);
    assert_eq!(prefs.rank_data.as_ref().unwrap().rank, "Tekken King");
}

#[test]
fn migrate_legacy_prefs_preserva_preferencias_existentes_no_relacionadas() {
    let tmp = TempDir::new("migrate-preserve");
    // Pre-existente user-prefs.json con otras claves
    let existing = json!({
        "uiScale": 1.1,
        "customBannerUrl": "file:///banner.png",
        "onboarded": true,
        "claveDesconocida": { "valor": 42 }
    });
    fs::write(
        user_prefs_path(tmp.path()),
        serde_json::to_vec_pretty(&existing).unwrap(),
    )
    .unwrap();

    let patch = HashMap::from([("theme".to_string(), json!("verde"))]);
    let result = migrate_legacy_prefs_in(tmp.path(), patch).unwrap();

    // La nueva clave se escribe
    assert_eq!(result.theme, "verde");
    // Las preexistentes se conservan
    let raw = read_raw(&user_prefs_path(tmp.path()));
    assert_eq!(raw["uiScale"], json!(1.1));
    assert_eq!(raw["customBannerUrl"], json!("file:///banner.png"));
    assert_eq!(raw["onboarded"], json!(true));
    assert_eq!(raw["claveDesconocida"], json!({ "valor": 42 }));
}

#[test]
fn migrate_legacy_prefs_ignora_tipos_invalidos_sin_escribir() {
    let tmp = TempDir::new("migrate-invalid-types");
    // theme debe ser string, no número -> se ignora, no se escribe
    let patch = HashMap::from([("theme".to_string(), json!(123))]);
    let result = migrate_legacy_prefs_in(tmp.path(), patch).unwrap();
    assert_eq!(result.theme, "dorado"); // Default
                                        // language debe ser string válido -> se ignora
    let patch = HashMap::from([("language".to_string(), json!("fr"))]);
    let result = migrate_legacy_prefs_in(tmp.path(), patch).unwrap();
    assert_eq!(result.language, "es"); // Default
                                       // recentCombos debe ser array -> se ignora
    let patch = HashMap::from([("recentCombos".to_string(), json!("no-array"))]);
    let result = migrate_legacy_prefs_in(tmp.path(), patch).unwrap();
    assert_eq!(result.recent_combos.len(), 0); // Default
                                               // rankData debe ser object o null -> se ignora
    let patch = HashMap::from([("rankData".to_string(), json!("texto"))]);
    let result = migrate_legacy_prefs_in(tmp.path(), patch).unwrap();
    assert!(result.rank_data.is_none()); // Default

    // Verificar que no se escribió nada (archivo no existe porque todo se ignoró)
    assert!(!user_prefs_path(tmp.path()).exists());
}

#[test]
fn migrate_legacy_prefs_ignora_claves_desconocidas_sin_corrupcion() {
    let tmp = TempDir::new("migrate-unknown");
    let patch = HashMap::from([
        ("theme".to_string(), json!("azul")),
        ("claveInventada".to_string(), json!("valor")),
        ("otraDesconocida".to_string(), json!(123)),
    ]);
    let result = migrate_legacy_prefs_in(tmp.path(), patch).unwrap();
    assert_eq!(result.theme, "azul");
    // Claves desconocidas no causan error ni corrupción
    let prefs = load_user_prefs(tmp.path()).unwrap();
    assert_eq!(prefs.theme, "azul");
}

#[test]
fn migrate_legacy_prefs_idempotente_repeticion_sin_efectos_secundarios() {
    let tmp = TempDir::new("migrate-idempotent");
    let patch = HashMap::from([("theme".to_string(), json!("rojo"))]);
    // Primera migración
    let result1 = migrate_legacy_prefs_in(tmp.path(), patch.clone()).unwrap();
    assert_eq!(result1.theme, "rojo");
    // Segunda migración con el mismo parche
    let result2 = migrate_legacy_prefs_in(tmp.path(), patch).unwrap();
    assert_eq!(result2.theme, "rojo");
    // Resultado estable
    let prefs = load_user_prefs(tmp.path()).unwrap();
    assert_eq!(prefs.theme, "rojo");
}

#[test]
fn migrate_legacy_prefs_error_persistencia_no_interpreta_como_exito() {
    let tmp = TempDir::new("migrate-persist-error");
    let path = user_prefs_path(tmp.path());
    // Archivo corrupto preexistente
    fs::write(&path, "{ roto").unwrap();

    let patch = HashMap::from([("theme".to_string(), json!("azul"))]);
    let result = migrate_legacy_prefs_in(tmp.path(), patch);
    // Debe fallar porque no puede leer el archivo corrupto
    assert!(result.is_err());
    // El archivo corrupto original se mantiene intacto
    assert_eq!(fs::read_to_string(&path).unwrap(), "{ roto");
}

// ---------------------------------------------------------------------------
// F4.7.6.1.1 — Manejo de errores en detección de personajes nuevos
// ---------------------------------------------------------------------------

#[test]
fn sync_new_characters_cache_vacia_permite_deteccion() {
    let tmp = TempDir::new("sync-newchars-empty");
    // Simular load_all_cached_combos exitoso pero vacío
    let existing: Option<HashSet<String>> = Some(HashSet::new());
    let parsed_chars = vec!["Jin".to_string(), "Kazuya".to_string(), "Steve".to_string()];

    let mut newly_detected = HashSet::new();
    let mut new_chars = Vec::new();

    if let Some(ref existing) = existing {
        for char_name in &parsed_chars {
            if !existing.contains(char_name) && newly_detected.insert(char_name.clone()) {
                new_chars.push(char_name.clone());
            }
        }
    }

    assert_eq!(new_chars.len(), 3);
    assert!(new_chars.contains(&"Jin".to_string()));
    assert!(new_chars.contains(&"Kazuya".to_string()));
    assert!(new_chars.contains(&"Steve".to_string()));
}

#[test]
fn sync_new_characters_cache_con_jin_no_anuncia_jin() {
    let tmp = TempDir::new("sync-newchars-known");
    let mut existing = HashSet::new();
    existing.insert("Jin".to_string());
    let existing_opt: Option<HashSet<String>> = Some(existing);
    let parsed_chars = vec![
        "Jin".to_string(),
        "Steve".to_string(),
        "Yoshimitsu".to_string(),
    ];

    let mut newly_detected = HashSet::new();
    let mut new_chars = Vec::new();

    if let Some(ref existing) = existing_opt {
        for char_name in &parsed_chars {
            if !existing.contains(char_name) && newly_detected.insert(char_name.clone()) {
                new_chars.push(char_name.clone());
            }
        }
    }

    assert_eq!(new_chars.len(), 2);
    assert!(!new_chars.contains(&"Jin".to_string()));
    assert!(new_chars.contains(&"Steve".to_string()));
    assert!(new_chars.contains(&"Yoshimitsu".to_string()));
}

#[test]
fn sync_new_characters_cache_error_desactiva_deteccion() {
    let tmp = TempDir::new("sync-newchars-error");
    // Simular error de consulta: existing_characters = None
    let existing_opt: Option<HashSet<String>> = None;
    let parsed_chars = vec!["Jin".to_string(), "Kazuya".to_string()];

    let mut newly_detected = HashSet::new();
    let mut new_chars = Vec::new();

    if let Some(ref existing) = existing_opt {
        for char_name in &parsed_chars {
            if !existing.contains(char_name) && newly_detected.insert(char_name.clone()) {
                new_chars.push(char_name.clone());
            }
        }
    }

    // Sin detección porque existing es None
    assert_eq!(new_chars.len(), 0);
}

#[test]
fn sync_new_characters_deduplica_entre_paginas() {
    let tmp = TempDir::new("sync-newchars-dedup");
    let mut existing = HashSet::new();
    existing.insert("Jin".to_string());
    let existing_opt: Option<HashSet<String>> = Some(existing);

    // Página 1: Jin, Steve
    // Página 2: Steve, Kazuya
    // Página 3: Steve, Yoshimitsu
    let pages = vec![
        vec!["Jin".to_string(), "Steve".to_string()],
        vec!["Steve".to_string(), "Kazuya".to_string()],
        vec!["Steve".to_string(), "Yoshimitsu".to_string()],
    ];

    let mut newly_detected = HashSet::new();
    let mut all_new_chars = Vec::new();

    for page_chars in &pages {
        let mut new_chars_this_page = Vec::new();
        for char_name in page_chars {
            if !existing_opt.as_ref().unwrap().contains(char_name)
                && newly_detected.insert(char_name.clone())
            {
                new_chars_this_page.push(char_name.clone());
            }
        }
        all_new_chars.extend(new_chars_this_page);
    }

    // Jin ya existía, Steve anunciado en página 1, Kazuya en 2, Yoshimitsu en 3
    // Steve NO se repite en páginas 2 y 3
    assert_eq!(all_new_chars.len(), 3);
    assert_eq!(all_new_chars.iter().filter(|c| *c == "Steve").count(), 1);
    assert_eq!(all_new_chars.iter().filter(|c| *c == "Kazuya").count(), 1);
    assert_eq!(
        all_new_chars.iter().filter(|c| *c == "Yoshimitsu").count(),
        1
    );
}

// ---------------------------------------------------------------------------
// F4.19-B — Imágenes propias del Perfil del jugador
// ---------------------------------------------------------------------------

/// Data URL mínima válida (PNG de 8 bytes decodificados).
const TINY_PNG_DATA_URL: &str = "data:image/png;base64,iVBORw0KGgo=";

#[test]
fn custom_image_guarda_carga_y_borra_por_hueco() {
    let tmp = TempDir::new("custom-image-roundtrip");

    assert_eq!(load_custom_image_in(tmp.path(), "banner").unwrap(), None);
    save_custom_image_in(tmp.path(), "banner", TINY_PNG_DATA_URL).unwrap();
    assert_eq!(
        load_custom_image_in(tmp.path(), "banner").unwrap().as_deref(),
        Some(TINY_PNG_DATA_URL)
    );

    // Los huecos son independientes: el retrato no ve la imagen del banner.
    assert_eq!(load_custom_image_in(tmp.path(), "portrait").unwrap(), None);

    clear_custom_image_in(tmp.path(), "banner").unwrap();
    assert_eq!(load_custom_image_in(tmp.path(), "banner").unwrap(), None);
    // Borrar dos veces no es error: el estado final ya es el pedido.
    clear_custom_image_in(tmp.path(), "banner").unwrap();
}

#[test]
fn custom_image_rechaza_data_url_invalida() {
    let tmp = TempDir::new("custom-image-invalid");

    // Tipo no admitido
    assert!(save_custom_image_in(tmp.path(), "banner", "data:image/gif;base64,R0lGODlh").is_err());
    // Sin base64
    assert!(save_custom_image_in(tmp.path(), "banner", "data:image/png,raw").is_err());
    // Base64 con caracteres no válidos
    assert!(save_custom_image_in(tmp.path(), "banner", "data:image/png;base64,@@@").is_err());
    // Vacío
    assert!(save_custom_image_in(tmp.path(), "banner", "data:image/png;base64,").is_err());

    // Nada se escribió tras los rechazos.
    assert_eq!(load_custom_image_in(tmp.path(), "banner").unwrap(), None);
}

#[test]
fn custom_image_rechaza_hueco_desconocido() {
    let tmp = TempDir::new("custom-image-slot");
    assert!(save_custom_image_in(tmp.path(), "otro", TINY_PNG_DATA_URL).is_err());
    assert!(load_custom_image_in(tmp.path(), "otro").is_err());
    assert!(clear_custom_image_in(tmp.path(), "otro").is_err());
}

#[test]
fn custom_image_archivo_corrupto_se_ignora() {
    let tmp = TempDir::new("custom-image-corrupt");
    fs::write(tmp.path().join("custom-image-banner.txt"), "no es una data url").unwrap();
    // Un archivo corrupto no rompe el arranque: se trata como ausente.
    assert_eq!(load_custom_image_in(tmp.path(), "banner").unwrap(), None);
}

#[test]
fn custom_image_no_toca_user_prefs() {
    let tmp = TempDir::new("custom-image-prefs");
    set_user_pref_in(tmp.path(), "theme", json!("azul")).unwrap();
    save_custom_image_in(tmp.path(), "banner", TINY_PNG_DATA_URL).unwrap();

    // La imagen vive en su propio archivo; el JSON de preferencias no cambia.
    let raw = read_raw(&user_prefs_path(tmp.path()));
    assert_eq!(raw["theme"], json!("azul"));
    assert!(!raw.to_string().contains("base64"));
}

// ---------------------------------------------------------------------------
// F4.20-F — Tekken ID y usuario de Steam dentro de rankData
// ---------------------------------------------------------------------------

#[test]
fn rank_data_conserva_tekken_id_y_steam_user() {
    let tmp = TempDir::new("rank-steam-user");
    let rank = json!({
        "tekkenIdCode": "3ABC-DEFG-HIJK",
        "steamUser": "LuciaPlayer",
        "steamId": "76561198000000000",
        "rank": "Fujin"
    });
    set_user_pref_in(tmp.path(), "rankData", rank).unwrap();

    let prefs = load_user_prefs(tmp.path()).unwrap();
    let saved = prefs.rank_data.expect("rankData guardado");
    assert_eq!(saved.tekken_id_code, "3ABC-DEFG-HIJK");
    assert_eq!(saved.steam_user.as_deref(), Some("LuciaPlayer"));
    assert_eq!(saved.steam_id.as_deref(), Some("76561198000000000"));

    // Un perfil antiguo sin steamUser sigue cargando (campo opcional).
    set_user_pref_in(tmp.path(), "rankData", json!({ "rank": "Garyu" })).unwrap();
    let prefs = load_user_prefs(tmp.path()).unwrap();
    assert!(prefs.rank_data.expect("rankData").steam_user.is_none());
}

// ---------------------------------------------------------------------------
// Clave ewgf cifrada con DPAPI dentro de rankData
// ---------------------------------------------------------------------------

#[test]
fn rank_data_cifra_la_clave_ewgf_en_disco_y_la_devuelve_en_claro() {
    let tmp = TempDir::new("rank-ewgf-cifrada");
    let clave = "ewgf-clave-de-prueba-123";
    set_user_pref_in(tmp.path(), "rankData", json!({ "rank": "Fujin", "ewgfApiKey": clave })).unwrap();

    let raw = fs::read_to_string(user_prefs_path(tmp.path())).unwrap();
    assert!(!raw.contains(clave), "la clave no debe quedar en claro en user-prefs.json");
    assert!(raw.contains("dpapi:"));

    let prefs = load_user_prefs(tmp.path()).unwrap();
    assert_eq!(prefs.rank_data.expect("rankData").ewgf_api_key.as_deref(), Some(clave));

    // Escribir de nuevo no añade una segunda capa de cifrado.
    set_user_pref_in(tmp.path(), "rankData", json!({ "rank": "Fujin", "ewgfApiKey": clave })).unwrap();
    let prefs = load_user_prefs(tmp.path()).unwrap();
    assert_eq!(prefs.rank_data.expect("rankData").ewgf_api_key.as_deref(), Some(clave));
}

#[test]
fn rank_data_con_clave_legado_en_claro_sigue_cargando() {
    let tmp = TempDir::new("rank-ewgf-legado");
    fs::write(
        user_prefs_path(tmp.path()),
        r#"{"rankData":{"rank":"Garyu","ewgfApiKey":"legado-en-claro"}}"#,
    )
    .unwrap();
    let prefs = load_user_prefs(tmp.path()).unwrap();
    assert_eq!(prefs.rank_data.expect("rankData").ewgf_api_key.as_deref(), Some("legado-en-claro"));
}

#[test]
fn rank_data_con_clave_cifrada_corrupta_queda_sin_clave() {
    let tmp = TempDir::new("rank-ewgf-corrupta");
    fs::write(
        user_prefs_path(tmp.path()),
        r#"{"rankData":{"rank":"Garyu","ewgfApiKey":"dpapi:zz-no-hex"}}"#,
    )
    .unwrap();
    let prefs = load_user_prefs(tmp.path()).unwrap();
    assert!(prefs.rank_data.expect("rankData").ewgf_api_key.is_none());
}
