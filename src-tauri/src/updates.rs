//! V3.10 — Comprobación manual de actualizaciones (sin descarga automática).
//!
//! Consulta la API pública de GitHub Releases para comparar la versión
//! instalada con la última publicada. No descarga ni instala nada.
//!
//! Fuente verificada en `electron-builder.yml`:
//!   owner: ProyectoKodi  repo: tekken8-combo-overlay  provider: github
//!
//! URL de la API: https://api.github.com/repos/ProyectoKodi/tekken8-combo-overlay/releases/latest

use serde::Serialize;

use crate::http_client;

const GITHUB_API_HOST: &str = "api.github.com";
const RELEASES_URL: &str =
    "https://api.github.com/repos/ProyectoKodi/tekken8-combo-overlay/releases/latest";

/// Resultado devuelto al renderer vía `invoke('check_for_updates')`.
#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct UpdateCheckResult {
    /// Estado de la comprobación: "up_to_date" | "update_available" | "error"
    pub status: String,
    /// Versión instalada actualmente (leída de la constante de compilación).
    pub current: String,
    /// Versión más reciente encontrada en GitHub, si la consulta tuvo éxito.
    pub latest: Option<String>,
    /// URL de la página de releases para descargar manualmente.
    pub url: Option<String>,
    /// Mensaje de error legible cuando status == "error".
    pub message: Option<String>,
}

/// Extrae el `tag_name` y el `html_url` de la respuesta JSON de GitHub.
///
/// No depende de serde_json para evitar panic si el formato es inesperado.
/// Busca literalmente `"tag_name":"<valor>"` y `"html_url":"<valor>"`.
pub fn parse_github_response(json: &str) -> Option<(String, String)> {
    let tag = extract_string_field(json, "tag_name")?;
    let url = extract_string_field(json, "html_url")?;
    Some((tag, url))
}

fn extract_string_field(json: &str, field: &str) -> Option<String> {
    let key = format!("\"{}\"", field);
    let start = json.find(&key)?;
    let after_key = &json[start + key.len()..];
    // Avanzar por espacios/blancos y luego ':'
    let after_colon = after_key.trim_start_matches(|c: char| c == ':' || c.is_ascii_whitespace());
    if !after_colon.starts_with('"') {
        return None;
    }
    let content = &after_colon[1..]; // saltar la comilla de apertura
    let end = content.find('"')?;
    Some(content[..end].to_string())
}

/// Convierte una cadena de versión en una tupla `(mayor, menor, parche)`.
///
/// Acepta prefijo "v" o "V". Componentes no numéricos se interpretan como 0.
/// Si la cadena está vacía o no tiene formato reconocible, devuelve `(0, 0, 0)`.
pub fn parse_version(v: &str) -> (u32, u32, u32) {
    let stripped = v.trim().trim_start_matches(|c: char| c == 'v' || c == 'V');
    // Ignorar sufijos como "-beta.1" o "+build.123"
    let base = stripped
        .split(['-', '+'])
        .next()
        .unwrap_or("");
    let parts: Vec<u32> = base
        .split('.')
        .map(|s| s.parse::<u32>().unwrap_or(0))
        .collect();
    (
        parts.first().copied().unwrap_or(0),
        parts.get(1).copied().unwrap_or(0),
        parts.get(2).copied().unwrap_or(0),
    )
}

/// Devuelve `true` si `latest` es estrictamente mayor que `current`.
pub fn is_newer(current: &str, latest: &str) -> bool {
    parse_version(latest) > parse_version(current)
}

/// Comando Tauri: comprueba si hay una versión más reciente publicada en GitHub.
///
/// No lanza error aunque la red falle: devuelve siempre `UpdateCheckResult`
/// con `status = "error"` para que el componente muestre un aviso limpio.
#[tauri::command]
pub async fn check_for_updates() -> UpdateCheckResult {
    let current = env!("CARGO_PKG_VERSION").to_string();

    let outcome = http_client::fetch_text_conditional(
        RELEASES_URL,
        GITHUB_API_HOST,
        None,
        None,
    )
    .await;

    match outcome {
        Err(err) => UpdateCheckResult {
            status: "error".to_string(),
            current,
            latest: None,
            url: None,
            message: Some(format!("No se pudo conectar: {err}")),
        },
        Ok(http_client::FetchOutcome::NotModified { .. }) => {
            // La API de GitHub no debería devolver 304 sin etag, pero lo manejamos.
            UpdateCheckResult {
                status: "up_to_date".to_string(),
                current,
                latest: None,
                url: None,
                message: None,
            }
        }
        Ok(http_client::FetchOutcome::Downloaded(page)) => {
            match parse_github_response(&page.body) {
                None => UpdateCheckResult {
                    status: "error".to_string(),
                    current,
                    latest: None,
                    url: None,
                    message: Some("Respuesta de GitHub con formato inesperado".to_string()),
                },
                Some((tag, html_url)) => {
                    let clean_tag = tag.trim_start_matches(|c: char| c == 'v' || c == 'V').to_string();
                    if is_newer(&current, &tag) {
                        UpdateCheckResult {
                            status: "update_available".to_string(),
                            current,
                            latest: Some(clean_tag),
                            url: Some(html_url),
                            message: None,
                        }
                    } else {
                        UpdateCheckResult {
                            status: "up_to_date".to_string(),
                            current,
                            latest: Some(clean_tag),
                            url: None,
                            message: None,
                        }
                    }
                }
            }
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    // --- parse_version ---

    #[test]
    fn parse_version_plain() {
        assert_eq!(parse_version("4.0.0"), (4, 0, 0));
    }

    #[test]
    fn parse_version_with_v_prefix() {
        assert_eq!(parse_version("v4.1.2"), (4, 1, 2));
    }

    #[test]
    fn parse_version_uppercase_v() {
        assert_eq!(parse_version("V2.10.3"), (2, 10, 3));
    }

    #[test]
    fn parse_version_with_prerelease_suffix() {
        assert_eq!(parse_version("v4.2.0-beta.1"), (4, 2, 0));
    }

    #[test]
    fn parse_version_with_build_metadata() {
        assert_eq!(parse_version("4.0.1+build.5"), (4, 0, 1));
    }

    #[test]
    fn parse_version_partial_two_components() {
        assert_eq!(parse_version("4.1"), (4, 1, 0));
    }

    #[test]
    fn parse_version_partial_one_component() {
        assert_eq!(parse_version("5"), (5, 0, 0));
    }

    #[test]
    fn parse_version_empty() {
        assert_eq!(parse_version(""), (0, 0, 0));
    }

    #[test]
    fn parse_version_non_numeric() {
        assert_eq!(parse_version("abc"), (0, 0, 0));
    }

    // --- is_newer ---

    #[test]
    fn is_newer_same_version() {
        assert!(!is_newer("4.0.0", "4.0.0"));
    }

    #[test]
    fn is_newer_same_with_v_prefix() {
        assert!(!is_newer("4.0.0", "v4.0.0"));
    }

    #[test]
    fn is_newer_patch_increment() {
        assert!(is_newer("4.0.0", "v4.0.1"));
    }

    #[test]
    fn is_newer_minor_increment() {
        assert!(is_newer("4.0.0", "v4.1.0"));
    }

    #[test]
    fn is_newer_major_increment() {
        assert!(is_newer("4.0.0", "v5.0.0"));
    }

    #[test]
    fn is_newer_older_version() {
        assert!(!is_newer("4.1.0", "v4.0.9"));
    }

    #[test]
    fn is_newer_multi_digit_minor() {
        // v4.10.0 > v4.9.0 (comparación numérica, no lexicográfica)
        assert!(is_newer("4.9.0", "v4.10.0"));
        assert!(!is_newer("4.10.0", "v4.9.0"));
    }

    // --- parse_github_response ---

    #[test]
    fn parse_github_response_valid() {
        let json = r#"{"tag_name":"v4.1.0","html_url":"https://github.com/ProyectoKodi/tekken8-combo-overlay/releases/tag/v4.1.0","name":"4.1.0"}"#;
        let result = parse_github_response(json);
        assert!(result.is_some());
        let (tag, url) = result.unwrap();
        assert_eq!(tag, "v4.1.0");
        assert!(url.contains("releases/tag"));
    }

    #[test]
    fn parse_github_response_missing_tag() {
        let json = r#"{"html_url":"https://github.com/example"}"#;
        assert!(parse_github_response(json).is_none());
    }

    #[test]
    fn parse_github_response_missing_url() {
        let json = r#"{"tag_name":"v4.1.0"}"#;
        assert!(parse_github_response(json).is_none());
    }

    #[test]
    fn parse_github_response_empty() {
        assert!(parse_github_response("").is_none());
    }

    #[test]
    fn parse_github_response_invalid_json() {
        assert!(parse_github_response("not json at all").is_none());
    }

    #[test]
    fn parse_github_response_with_spaces_around_colon() {
        let json = r#"{"tag_name" : "v4.2.0","html_url":"https://github.com/example/releases"}"#;
        let result = parse_github_response(json);
        assert!(result.is_some());
        let (tag, _) = result.unwrap();
        assert_eq!(tag, "v4.2.0");
    }
}
