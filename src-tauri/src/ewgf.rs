//! Consulta de partidas recientes en la API de ewgf.gg.
//!
//! La clave la genera cada usuario en su cuenta de ewgf.gg y la pega en la app.
//! Solo se usa en esta petición; nunca se escribe en logs ni se devuelve al frontend.

use std::time::Duration;

const API_BASE: &str = "https://api.ewgf.gg/external/battles";
const PROFILE_BASE: &str = "https://api.ewgf.gg/external/profile";
const TIMEOUT: Duration = Duration::from_secs(15);

/// Valida el ID de Tekken y la clave antes de salir a la red.
pub fn validate_inputs(tekken_id: &str, api_key: &str) -> Result<(), String> {
    let id_ok = !tekken_id.is_empty()
        && tekken_id.len() <= 32
        && tekken_id.chars().all(|c| c.is_ascii_alphanumeric() || c == '-');
    if !id_ok {
        return Err("EWGF_ID_INVALID".to_string());
    }
    let key_ok = (8..=200).contains(&api_key.len())
        && api_key.chars().all(|c| c.is_ascii_alphanumeric() || c == '-' || c == '_' || c == '.');
    if !key_ok {
        return Err("EWGF_KEY_INVALID".to_string());
    }
    Ok(())
}

/// Traduce un código HTTP de la API a un código estable para el frontend.
pub fn map_status(status: u16) -> Option<&'static str> {
    match status {
        200..=299 => None,
        401 | 403 => Some("EWGF_KEY_INVALID"),
        404 => Some("EWGF_NOT_FOUND"),
        429 => Some("EWGF_RATE_LIMIT"),
        _ => Some("EWGF_HTTP_ERROR"),
    }
}

/// Pide las partidas recientes del jugador. Devuelve el JSON tal cual lo envía ewgf.
pub async fn fetch_battles(tekken_id: &str, api_key: &str) -> Result<serde_json::Value, String> {
    validate_inputs(tekken_id, api_key)?;
    get_json(&format!("{API_BASE}/{tekken_id}"), api_key).await
}

/// Perfil del jugador (metadatos). ewgf lo reserva al plan Pro: sin él responde `pro_subscription_required`.
pub async fn fetch_profile(player_code: &str, api_key: &str) -> Result<serde_json::Value, String> {
    validate_inputs(player_code, api_key)?;
    get_json(&format!("{PROFILE_BASE}/{player_code}"), api_key).await
}

async fn get_json(url: &str, api_key: &str) -> Result<serde_json::Value, String> {
    let client = reqwest::Client::builder()
        .timeout(TIMEOUT)
        .build()
        .map_err(|_| "EWGF_NETWORK_ERROR".to_string())?;
    let response = client
        .get(url)
        .bearer_auth(api_key)
        .send()
        .await
        .map_err(|_| "EWGF_NETWORK_ERROR".to_string())?;
    let status = response.status().as_u16();
    let body = response
        .text()
        .await
        .map_err(|_| "EWGF_NETWORK_ERROR".to_string())?;
    if body.contains("pro_subscription_required") {
        return Err("EWGF_PRO_REQUIRED".to_string());
    }
    if let Some(code) = map_status(status) {
        return Err(code.to_string());
    }
    serde_json::from_str(&body).map_err(|_| "EWGF_BAD_RESPONSE".to_string())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn acepta_id_y_clave_razonables() {
        assert!(validate_inputs("6548-9874-9845", "abcd1234EFGH").is_ok());
    }

    #[test]
    fn rechaza_id_con_caracteres_de_ruta() {
        assert_eq!(validate_inputs("../x", "abcd1234EFGH").unwrap_err(), "EWGF_ID_INVALID");
        assert_eq!(validate_inputs("", "abcd1234EFGH").unwrap_err(), "EWGF_ID_INVALID");
    }

    #[test]
    fn rechaza_clave_corta_o_con_espacios() {
        assert_eq!(validate_inputs("6548", "corta").unwrap_err(), "EWGF_KEY_INVALID");
        assert_eq!(validate_inputs("6548", "clave con espacios").unwrap_err(), "EWGF_KEY_INVALID");
    }

    #[test]
    fn mapea_estados_http() {
        assert_eq!(map_status(200), None);
        assert_eq!(map_status(401), Some("EWGF_KEY_INVALID"));
        assert_eq!(map_status(404), Some("EWGF_NOT_FOUND"));
        assert_eq!(map_status(429), Some("EWGF_RATE_LIMIT"));
        assert_eq!(map_status(500), Some("EWGF_HTTP_ERROR"));
    }
}
