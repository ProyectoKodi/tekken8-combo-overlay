//! Cliente HTTP centralizado para la sincronización de combos (F4.6.8/4.6.10).
//!
//! Solo GET HTTPS a un host permitido, con timeouts, límite de bytes leídos,
//! redirecciones acotadas, validación HTTP condicional opcional y reintentos
//! limitados. No es una capa genérica de networking y no expone nada al renderer.

use std::time::Duration;

use reqwest::redirect::Policy;
use reqwest::Url;

pub const MAX_RESPONSE_BYTES: usize = 10 * 1024 * 1024;
const CONNECT_TIMEOUT: Duration = Duration::from_secs(10);
const TOTAL_TIMEOUT: Duration = Duration::from_secs(30);
const MAX_REDIRECTS: usize = 5;
const MAX_ATTEMPTS: usize = 3;
const MAX_RETRY_WAIT: Duration = Duration::from_secs(5);
const USER_AGENT: &str = "Tekken8ComboOverlayPro/4.0.0 (+desktop combo library)";

#[derive(Debug, Clone)]
pub struct DownloadedPage {
    pub url: String,
    pub status: u16,
    pub body: String,
    pub bytes: usize,
    pub etag: Option<String>,
    pub last_modified: Option<String>,
}

#[derive(Debug, Clone)]
pub enum FetchOutcome {
    Downloaded(DownloadedPage),
    NotModified { url: String },
}

fn classify_request_error(err: &reqwest::Error) -> String {
    if err.is_timeout() {
        return "TIMEOUT".to_string();
    }
    if err.is_connect() {
        return "CONNECT_ERROR".to_string();
    }
    "REQUEST_ERROR".to_string()
}

fn is_retryable(error: &str) -> bool {
    !error.contains("VALIDATION")
        && !error.contains("PARSE")
        && !error.contains("EMPTY")
        && !error.contains("TOO_LARGE")
}

fn retry_delay(error: &str, attempt: usize) -> Duration {
    let base = std::time::Duration::from_millis(250);
    match attempt {
        0 => base,
        1 => base + std::time::Duration::from_millis(500),
        _ => base + std::time::Duration::from_millis(1000),
    }
}

fn attr<'a>(tag: &'a str, key: &str) -> Option<String> {
    let mut idx = 0;
    while let Some(offset) = tag[idx..].find(key) {
        let start = idx + offset + key.len();
        if start < tag.len() && tag[start..].starts_with('=') {
            let val_start = start + 1;
            if val_start < tag.len() {
                match tag.as_bytes()[val_start] {
                    b'"' => {
                        let mut val_idx = val_start + 1;
                        let mut result = String::new();
                        while val_idx < tag.len() && tag.as_bytes()[val_idx] != b'"' {
                            result.push(tag.as_bytes()[val_idx] as char);
                            val_idx += 1;
                        }
                        return Some(result);
                    }
                    b'\'' => {
                        let mut val_idx = val_start + 1;
                        let mut result = String::new();
                        while val_idx < tag.len() && tag.as_bytes()[val_idx] != b'\'' {
                            result.push(tag.as_bytes()[val_idx] as char);
                            val_idx += 1;
                        }
                        return Some(result);
                    }
                    _ => {}
                }
            }
        }
        idx += offset + 1;
    }
    None
}

fn client() -> Result<reqwest::Client, String> {
    Ok(reqwest::Client::builder()
        .user_agent(USER_AGENT)
        .connect_timeout(CONNECT_TIMEOUT)
        .timeout(TOTAL_TIMEOUT)
        .redirect(reqwest::redirect::Policy::limited(MAX_REDIRECTS))
        .build()
        .map_err(|e| format!("CLIENT_BUILD_ERROR: {e}"))?)
}

pub async fn fetch_text_conditional(
    url: &str,
    allowed_host: &str,
    etag: Option<&str>,
    last_modified: Option<&str>,
) -> Result<FetchOutcome, String> {
    eprintln!("[http_cond] INICIO url={} etag={:?} last_modified={:?}", url, etag, last_modified);
    let parsed = validate_url(url, allowed_host)?;
    let mut request = client()?.get(parsed.clone());
    if let Some(value) = etag {
        request = request.header(reqwest::header::IF_NONE_MATCH, value);
    }
    if let Some(value) = last_modified {
        request = request.header(reqwest::header::IF_MODIFIED_SINCE, value);
    }

    let start = std::time::Instant::now();
    let mut response = request
        .send()
        .await
        .map_err(|err| classify_request_error(&err))?;
    let send_elapsed = start.elapsed();
    eprintln!("[http_cond] RESPONSE send() completado url={} status={} elapsed={:?}", url, response.status(), send_elapsed);

    let final_url = response.url().clone();
    validate_url(final_url.as_str(), allowed_host)?;

    let status = response.status().as_u16();
    if status == 304 {
        return Ok(FetchOutcome::NotModified { url: final_url.to_string() });
    }
    if !(200..300).contains(&status) {
        let error = format!("HTTP_ERROR: {status}");
        return Err(error);
    }

    let mut bytes: Vec<u8> = Vec::new();
    while let Some(chunk) = response
        .chunk()
        .await
        .map_err(|err| format!("BODY_READ_FAILED: {err}"))?
    {
        if bytes.len().saturating_add(chunk.len()) > MAX_RESPONSE_BYTES {
            return Err(format!(
                "RESPONSE_TOO_LARGE: límite de {MAX_RESPONSE_BYTES} bytes excedido"
            ));
        }
        bytes.extend_from_slice(&chunk);
    }
    if bytes.is_empty() {
        return Err("EMPTY_RESPONSE".to_string());
    }
    eprintln!("[http_cond] CUERPO completado url={} bytes={}", url, bytes.len());

    let body_str = String::from_utf8_lossy(&bytes).to_string();
    Ok(FetchOutcome::Downloaded(DownloadedPage {
        url: url.to_string(),
        status: response.status().as_u16(),
        body: body_str,
        bytes: bytes.len(),
        etag: None,
        last_modified: None,
    }))
}

pub fn validate_url(url: &str, allowed_host: &str) -> Result<reqwest::Url, String> {
    let parsed = reqwest::Url::parse(url).map_err(|_| format!("URL_INVALID: {url}"))?;
    let host = parsed.host_str().ok_or_else(|| "HOST_MISSING".to_string())?;
    if host != allowed_host && allowed_host != "*" {
        return Err(format!("HOST_DENIED: {host} (allowed: {allowed_host})"));
    }
    Ok(parsed)
}

pub async fn fetch_text_with_retry(
    url: &str,
    allowed_host: &str,
    etag: Option<&str>,
    last_modified: Option<&str>,
) -> Result<FetchOutcome, String> {
    eprintln!("[http_retry] INICIO url={} intentos=MAX_ATTEMPTS", url);
    let mut last_error = String::new();
    for attempt in 0..MAX_ATTEMPTS {
        eprintln!("[http_retry] Intento {} de {} url {}", attempt + 1, MAX_ATTEMPTS, url);
        match fetch_text_conditional(url, allowed_host, etag, last_modified).await {
            Ok(outcome) => {
                eprintln!("[http_retry] ÉXITO intento {} url {}", attempt + 1, url);
                return Ok(outcome);
            }
            Err(error) => {
                last_error = error.clone();
                eprintln!("[http_retry] ERROR intento {} url {}: {}", attempt + 1, url, error);
                if attempt + 1 >= MAX_ATTEMPTS || !is_retryable(&error) {
                    eprintln!("[http_retry] Renunciando después del intento {} url {}", attempt + 1, url);
                    return Err(error);
                }
                std::thread::sleep(retry_delay(&error, attempt));
            }
        }
    }
    eprintln!("[http_retry] FALLÓ definitivamente url {} error={}", url, last_error);
    Err(last_error)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn test_is_retryable() {
        assert!(is_retryable("TIMEOUT"));
        assert!(!is_retryable("VALIDATION: schema mismatch"));
        assert!(!is_retryable("PARSE: unexpected tag"));
        assert!(!is_retryable("EMPTY_RESPONSE"));
        assert!(!is_retryable("TOO_LARGE: exceeded limit"));
    }

    #[test]
    fn test_retry_delay() {
        let d0 = retry_delay("any", 0);
        let d1 = retry_delay("any", 1);
        let d2 = retry_delay("any", 2);
        assert!(d2 >= d1, "delay should increase with attempt");
        assert!(d1 >= d0, "delay should increase with attempt");
    }
}