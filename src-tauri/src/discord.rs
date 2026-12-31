//! F4.21-B — Autenticación opcional con Discord (OAuth 2.0 + PKCE).
//!
//! Toda la parte sensible vive aquí (Rust):
//! - PKCE (SHA-256 + base64url propios, sin dependencias nuevas).
//! - `state` aleatorio y su validación.
//! - Listener loopback en `127.0.0.1:<puerto dinámico>` con timeout.
//! - Canje del código y consulta de identidad (reqwest, ya presente).
//! - Sesión cifrada con DPAPI (crypt32 por FFI, como `win32.rs`).
//!
//! El renderer solo recibe la identidad pública (`user_id`, `username`,
//! `avatar_url`); nunca tokens. Sin Client ID OAuth configurado el flujo real
//! no se inicia: no se simula una autenticación exitosa.

use std::io::{Read, Write};
use std::net::{TcpListener, TcpStream};
use std::path::{Path, PathBuf};
use std::time::{Duration, Instant};

use serde::{Deserialize, Serialize};

use crate::storage::{self, StorageError};

// ---------------------------------------------------------------------------
// Base64url y SHA-256 (RFC 7636 exige S256; sin dependencias nuevas)
// ---------------------------------------------------------------------------

const BASE64URL: &[u8; 64] = b"ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_";

/// Codifica bytes como base64url sin relleno.
pub fn base64url(bytes: &[u8]) -> String {
    let mut out = String::with_capacity((bytes.len() * 4 + 2) / 3);
    for chunk in bytes.chunks(3) {
        let b = [chunk[0], *chunk.get(1).unwrap_or(&0), *chunk.get(2).unwrap_or(&0)];
        let n = ((b[0] as u32) << 16) | ((b[1] as u32) << 8) | b[2] as u32;
        out.push(BASE64URL[(n >> 18) as usize & 63] as char);
        out.push(BASE64URL[(n >> 12) as usize & 63] as char);
        if chunk.len() > 1 {
            out.push(BASE64URL[(n >> 6) as usize & 63] as char);
        }
        if chunk.len() > 2 {
            out.push(BASE64URL[n as usize & 63] as char);
        }
    }
    out
}

const SHA256_K: [u32; 64] = [
    0x428a2f98, 0x71374491, 0xb5c0fbcf, 0xe9b5dba5, 0x3956c25b, 0x59f111f1, 0x923f82a4, 0xab1c5ed5,
    0xd807aa98, 0x12835b01, 0x243185be, 0x550c7dc3, 0x72be5d74, 0x80deb1fe, 0x9bdc06a7, 0xc19bf174,
    0xe49b69c1, 0xefbe4786, 0x0fc19dc6, 0x240ca1cc, 0x2de92c6f, 0x4a7484aa, 0x5cb0a9dc, 0x76f988da,
    0x983e5152, 0xa831c66d, 0xb00327c8, 0xbf597fc7, 0xc6e00bf3, 0xd5a79147, 0x06ca6351, 0x14292967,
    0x27b70a85, 0x2e1b2138, 0x4d2c6dfc, 0x53380d13, 0x650a7354, 0x766a0abb, 0x81c2c92e, 0x92722c85,
    0xa2bfe8a1, 0xa81a664b, 0xc24b8b70, 0xc76c51a3, 0xd192e819, 0xd6990624, 0xf40e3585, 0x106aa070,
    0x19a4c116, 0x1e376c08, 0x2748774c, 0x34b0bcb5, 0x391c0cb3, 0x4ed8aa4a, 0x5b9cca4f, 0x682e6ff3,
    0x748f82ee, 0x78a5636f, 0x84c87814, 0x8cc70208, 0x90befffa, 0xa4506ceb, 0xbef9a3f7, 0xc67178f2,
];

/// SHA-256 estándar (FIPS 180-4).
pub fn sha256(input: &[u8]) -> [u8; 32] {
    let mut h: [u32; 8] = [
        0x6a09e667, 0xbb67ae85, 0x3c6ef372, 0xa54ff53a, 0x510e527f, 0x9b05688c, 0x1f83d9ab, 0x5be0cd19,
    ];
    let mut msg = input.to_vec();
    let bit_len = (input.len() as u64).wrapping_mul(8);
    msg.push(0x80);
    while msg.len() % 64 != 56 {
        msg.push(0);
    }
    msg.extend_from_slice(&bit_len.to_be_bytes());

    for block in msg.chunks_exact(64) {
        let mut w = [0u32; 64];
        for (i, word) in block.chunks_exact(4).enumerate() {
            w[i] = u32::from_be_bytes([word[0], word[1], word[2], word[3]]);
        }
        for i in 16..64 {
            let s0 = w[i - 15].rotate_right(7) ^ w[i - 15].rotate_right(18) ^ (w[i - 15] >> 3);
            let s1 = w[i - 2].rotate_right(17) ^ w[i - 2].rotate_right(19) ^ (w[i - 2] >> 10);
            w[i] = w[i - 16].wrapping_add(s0).wrapping_add(w[i - 7]).wrapping_add(s1);
        }
        let [mut a, mut b, mut c, mut d, mut e, mut f, mut g, mut hh] = h;
        for i in 0..64 {
            let s1 = e.rotate_right(6) ^ e.rotate_right(11) ^ e.rotate_right(25);
            let ch = (e & f) ^ (!e & g);
            let temp1 = hh.wrapping_add(s1).wrapping_add(ch).wrapping_add(SHA256_K[i]).wrapping_add(w[i]);
            let s0 = a.rotate_right(2) ^ a.rotate_right(13) ^ a.rotate_right(22);
            let maj = (a & b) ^ (a & c) ^ (b & c);
            let temp2 = s0.wrapping_add(maj);
            hh = g; g = f; f = e; e = d.wrapping_add(temp1);
            d = c; c = b; b = a; a = temp1.wrapping_add(temp2);
        }
        for (slot, value) in h.iter_mut().zip([a, b, c, d, e, f, g, hh]) {
            *slot = slot.wrapping_add(value);
        }
    }

    let mut out = [0u8; 32];
    for (i, word) in h.iter().enumerate() {
        out[i * 4..i * 4 + 4].copy_from_slice(&word.to_be_bytes());
    }
    out
}

// ---------------------------------------------------------------------------
// Aleatoriedad del sistema
// ---------------------------------------------------------------------------

#[cfg(windows)]
#[link(name = "bcrypt")]
extern "system" {
    fn BCryptGenRandom(algorithm: *mut core::ffi::c_void, buffer: *mut u8, len: u32, flags: u32) -> i32;
}

/// Rellena `len` bytes con el generador criptográfico del sistema.
pub fn random_bytes(len: usize) -> Vec<u8> {
    let mut buf = vec![0u8; len];
    #[cfg(windows)]
    {
        const BCRYPT_USE_SYSTEM_PREFERRED_RNG: u32 = 0x0000_0002;
        let status = unsafe {
            BCryptGenRandom(std::ptr::null_mut(), buf.as_mut_ptr(), len as u32, BCRYPT_USE_SYSTEM_PREFERRED_RNG)
        };
        assert_eq!(status, 0, "BCryptGenRandom falló");
    }
    #[cfg(not(windows))]
    {
        // Stub portable (solo compilación): mezcla tiempo y dirección de memoria.
        let mut seed = Instant::now().elapsed().subsec_nanos() as u64 ^ (&buf as *const _ as u64);
        for byte in buf.iter_mut() {
            seed ^= seed << 13;
            seed ^= seed >> 7;
            seed ^= seed << 17;
            *byte = seed as u8;
        }
    }
    buf
}

// ---------------------------------------------------------------------------
// PKCE y state
// ---------------------------------------------------------------------------

/// Caracteres «unreserved» permitidos por RFC 7636 para el verifier.
const VERIFIER_CHARS: &[u8] = b"ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-._~";

pub struct Pkce {
    pub verifier: String,
    pub challenge: String,
}

/// Calcula el challenge S256 para un verifier dado.
pub fn pkce_from_verifier(verifier: &str) -> Pkce {
    Pkce {
        verifier: verifier.to_string(),
        challenge: base64url(&sha256(verifier.as_bytes())),
    }
}

/// Genera un par PKCE nuevo (verifier de 64 caracteres).
pub fn pkce() -> Pkce {
    let verifier: String = random_bytes(64)
        .into_iter()
        .map(|b| VERIFIER_CHARS[b as usize % VERIFIER_CHARS.len()] as char)
        .collect();
    pkce_from_verifier(&verifier)
}

/// `state` anti-CSRF: 64 caracteres hexadecimales.
pub fn random_state() -> String {
    random_bytes(32).iter().map(|b| format!("{b:02x}")).collect()
}

/// Epoch actual en segundos (0 si el reloj del sistema no es válido).
pub fn now_secs() -> u64 {
    std::time::SystemTime::now()
        .duration_since(std::time::UNIX_EPOCH)
        .map(|d| d.as_secs())
        .unwrap_or(0)
}

// ---------------------------------------------------------------------------
// Callback loopback
// ---------------------------------------------------------------------------

#[derive(Debug, Clone, PartialEq, Eq)]
pub enum CallbackError {
    /// Petición malformada o ruta inesperada.
    InvalidRequest,
    /// El `state` no coincide con el generado al iniciar el flujo.
    StateMismatch,
    /// Discord devolvió un error OAuth (`error=...`).
    OAuthError(String),
    /// Falta el código de autorización.
    MissingCode,
    /// No llegó el callback dentro del tiempo límite.
    Timeout,
}

impl std::fmt::Display for CallbackError {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        match self {
            CallbackError::InvalidRequest => write!(f, "callback inválido"),
            CallbackError::StateMismatch => write!(f, "state no coincide"),
            CallbackError::OAuthError(detail) => write!(f, "Discord devolvió un error: {detail}"),
            CallbackError::MissingCode => write!(f, "falta el código de autorización"),
            CallbackError::Timeout => write!(f, "tiempo de espera agotado"),
        }
    }
}

fn query_param(query: &str, key: &str) -> Option<String> {
    query.split('&').filter_map(|pair| {
        let (k, v) = pair.split_once('=')?;
        if k == key {
            Some(percent_decode(v))
        } else {
            None
        }
    }).next()
}

fn percent_decode(value: &str) -> String {
    let bytes = value.as_bytes();
    let mut out = Vec::with_capacity(bytes.len());
    let mut i = 0;
    while i < bytes.len() {
        if bytes[i] == b'%' && i + 2 < bytes.len() {
            if let Ok(byte) = u8::from_str_radix(&value[i + 1..i + 3], 16) {
                out.push(byte);
                i += 3;
                continue;
            }
        }
        out.push(if bytes[i] == b'+' { b' ' } else { bytes[i] });
        i += 1;
    }
    String::from_utf8_lossy(&out).into_owned()
}

/// Valida la primera línea de la petición HTTP del callback.
///
/// Solo se acepta una petición GET sobre `/callback`; cualquier otra ruta,
/// método o parámetro inesperado se rechaza sin continuar el flujo.
pub fn parse_callback_request(request: &str, expected_state: &str) -> Result<String, CallbackError> {
    let mut parts = request.lines().next().unwrap_or("").split_whitespace();
    let method = parts.next().unwrap_or("");
    let target = parts.next().unwrap_or("");
    let version = parts.next().unwrap_or("");
    if method != "GET" || !version.starts_with("HTTP/") {
        return Err(CallbackError::InvalidRequest);
    }
    let (path, query) = match target.split_once('?') {
        Some((path, query)) => (path, query),
        None => (target, ""),
    };
    if path != "/callback" {
        return Err(CallbackError::InvalidRequest);
    }
    if let Some(error) = query_param(query, "error") {
        return Err(CallbackError::OAuthError(error));
    }
    match query_param(query, "state") {
        Some(state) if state == expected_state => {}
        _ => return Err(CallbackError::StateMismatch),
    }
    query_param(query, "code").ok_or(CallbackError::MissingCode)
}

/// Listener loopback con puerto dinámico del sistema.
pub struct Loopback {
    pub listener: TcpListener,
    pub redirect_uri: String,
}

/// Redirect URI registrado en Discord Developer Portal (F4.21-C).
/// Discord lo exige idéntico en la autorización y en el canje.
pub const REDIRECT_URI: &str = "http://127.0.0.1/callback";
/// Puerto implícito del redirect registrado (sin `:puerto`).
pub const REDIRECT_PORT: u16 = 80;

/// Client ID de la aplicación OAuth (público; el flujo es PKCE sin secret).
///
/// Es un concepto independiente del Client ID de Rich Presence
/// (`models::DEFAULT_DISCORD_CLIENT_ID`), aunque el valor coincida.
pub const DISCORD_OAUTH_CLIENT_ID: &str = "1573748294792777819";

/// Client ID efectivo: una preferencia explícita manda; si no, el de la app.
pub fn oauth_client_id(configured: &str) -> String {
    let configured = configured.trim();
    if configured.is_empty() {
        DISCORD_OAUTH_CLIENT_ID.to_string()
    } else {
        configured.to_string()
    }
}

/// Enlaza `127.0.0.1` en `port` (0 = puerto libre) y fija el redirect URI.
pub fn bind_loopback_on(port: u16) -> std::io::Result<Loopback> {
    let listener = TcpListener::bind(("127.0.0.1", port))?;
    let actual = listener.local_addr()?.port();
    Ok(Loopback { listener, redirect_uri: format!("http://127.0.0.1:{actual}/callback") })
}

/// Enlaza el puerto del redirect registrado y usa su URI exacto.
pub fn bind_loopback() -> std::io::Result<Loopback> {
    let listener = TcpListener::bind(("127.0.0.1", REDIRECT_PORT))?;
    Ok(Loopback { listener, redirect_uri: REDIRECT_URI.to_string() })
}

const OK_PAGE: &str = "<!doctype html><meta charset=\"utf-8\"><title>Tekken 8 Combo Overlay</title><body style=\"background:#101114;color:#F3F1ED;font-family:sans-serif;display:grid;place-items:center;height:100vh;margin:0\"><div style=\"text-align:center\"><h2 style=\"color:#D52B24\">Tekken 8 Combo Overlay</h2><p>Ya puedes cerrar esta pestaña y volver a la aplicación.</p></div></body>";
const FAIL_PAGE: &str = "<!doctype html><meta charset=\"utf-8\"><title>Tekken 8 Combo Overlay</title><body style=\"background:#101114;color:#F3F1ED;font-family:sans-serif;display:grid;place-items:center;height:100vh;margin:0\"><div style=\"text-align:center\"><h2 style=\"color:#E5484D\">No se pudo iniciar sesión</h2><p>Vuelve a la aplicación e inténtalo de nuevo.</p></div></body>";

/// Espera una única petición de callback y devuelve el código.
///
/// - No bloqueante con sondeo: respeta `timeout` sin depender de hilos.
/// - Limita la lectura (8 KiB) y responde siempre con una página propia.
/// - Cierra la conexión tras responder.
pub fn wait_for_callback(listener: &TcpListener, expected_state: &str, timeout: Duration) -> Result<String, CallbackError> {
    let start = Instant::now();
    if listener.set_nonblocking(true).is_err() {
        return Err(CallbackError::InvalidRequest);
    }
    loop {
        if start.elapsed() > timeout {
            return Err(CallbackError::Timeout);
        }
        match listener.accept() {
            Ok((mut stream, _addr)) => {
                let _ = stream.set_read_timeout(Some(Duration::from_secs(3)));
                let request = read_request(&mut stream);
                let result = parse_callback_request(&request, expected_state);
                let page = if result.is_ok() { OK_PAGE } else { FAIL_PAGE };
                let response = format!(
                    "HTTP/1.1 200 OK\r\nContent-Type: text/html; charset=utf-8\r\nContent-Length: {}\r\nConnection: close\r\n\r\n{}",
                    page.len(),
                    page
                );
                let _ = stream.write_all(response.as_bytes());
                let _ = stream.flush();
                return result;
            }
            Err(err) if err.kind() == std::io::ErrorKind::WouldBlock => {
                std::thread::sleep(Duration::from_millis(25));
            }
            Err(_) => return Err(CallbackError::InvalidRequest),
        }
    }
}

fn read_request(stream: &mut TcpStream) -> String {
    let mut buf = Vec::with_capacity(512);
    let mut chunk = [0u8; 512];
    while buf.len() < 8192 {
        match stream.read(&mut chunk) {
            Ok(0) => break,
            Ok(n) => {
                buf.extend_from_slice(&chunk[..n]);
                if buf.windows(4).any(|w| w == b"\r\n\r\n") {
                    break;
                }
            }
            Err(_) => break,
        }
    }
    String::from_utf8_lossy(&buf).into_owned()
}

// ---------------------------------------------------------------------------
// DPAPI (cifrado ligado al usuario de Windows)
// ---------------------------------------------------------------------------

#[repr(C)]
struct DataBlob {
    cb_data: u32,
    pb_data: *mut u8,
}

#[cfg(windows)]
#[link(name = "crypt32")]
extern "system" {
    fn CryptProtectData(
        data_in: *const DataBlob,
        description: *const u16,
        entropy: *const DataBlob,
        reserved: *mut core::ffi::c_void,
        prompt: *mut core::ffi::c_void,
        flags: u32,
        data_out: *mut DataBlob,
    ) -> i32;
    fn CryptUnprotectData(
        data_in: *const DataBlob,
        description: *mut *mut u16,
        entropy: *const DataBlob,
        reserved: *mut core::ffi::c_void,
        prompt: *mut core::ffi::c_void,
        flags: u32,
        data_out: *mut DataBlob,
    ) -> i32;
}

#[cfg(windows)]
#[link(name = "kernel32")]
extern "system" {
    fn LocalFree(mem: *mut core::ffi::c_void) -> *mut core::ffi::c_void;
}

const CRYPTPROTECT_UI_FORBIDDEN: u32 = 0x1;

fn to_blob(buf: &mut [u8]) -> DataBlob {
    DataBlob { cb_data: buf.len() as u32, pb_data: buf.as_mut_ptr() }
}

/// Cifra con DPAPI (solo el usuario actual puede descifrarlo).
#[cfg(windows)]
pub fn dpapi_protect(plain: &[u8]) -> Result<Vec<u8>, String> {
    let mut input = plain.to_vec();
    let blob_in = to_blob(&mut input);
    let mut blob_out = DataBlob { cb_data: 0, pb_data: std::ptr::null_mut() };
    let ok = unsafe {
        CryptProtectData(&blob_in, std::ptr::null(), std::ptr::null(), std::ptr::null_mut(), std::ptr::null_mut(), CRYPTPROTECT_UI_FORBIDDEN, &mut blob_out)
    };
    if ok == 0 || blob_out.pb_data.is_null() {
        return Err("DPAPI: no se pudo cifrar".to_string());
    }
    let out = unsafe { std::slice::from_raw_parts(blob_out.pb_data, blob_out.cb_data as usize).to_vec() };
    unsafe { LocalFree(blob_out.pb_data as *mut core::ffi::c_void) };
    Ok(out)
}

/// Descifra un blob DPAPI del usuario actual.
#[cfg(windows)]
pub fn dpapi_unprotect(blob: &[u8]) -> Result<Vec<u8>, String> {
    let mut input = blob.to_vec();
    let blob_in = to_blob(&mut input);
    let mut blob_out = DataBlob { cb_data: 0, pb_data: std::ptr::null_mut() };
    let ok = unsafe {
        CryptUnprotectData(&blob_in, std::ptr::null_mut(), std::ptr::null(), std::ptr::null_mut(), std::ptr::null_mut(), CRYPTPROTECT_UI_FORBIDDEN, &mut blob_out)
    };
    if ok == 0 || blob_out.pb_data.is_null() {
        return Err("DPAPI: no se pudo descifrar".to_string());
    }
    let out = unsafe { std::slice::from_raw_parts(blob_out.pb_data, blob_out.cb_data as usize).to_vec() };
    unsafe { LocalFree(blob_out.pb_data as *mut core::ffi::c_void) };
    Ok(out)
}

#[cfg(not(windows))]
pub fn dpapi_protect(plain: &[u8]) -> Result<Vec<u8>, String> {
    Ok(plain.to_vec())
}

#[cfg(not(windows))]
pub fn dpapi_unprotect(blob: &[u8]) -> Result<Vec<u8>, String> {
    Ok(blob.to_vec())
}

// ---------------------------------------------------------------------------
// Sesión Discord (archivo aparte, cifrado, nunca en user-prefs.json)
// ---------------------------------------------------------------------------

pub const SESSION_FILE: &str = "discord-session.bin";

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct DiscordSession {
    pub access_token: String,
    #[serde(default)]
    pub refresh_token: Option<String>,
    /// Epoch en segundos en que caduca el access token (0 = desconocido).
    #[serde(default)]
    pub expires_at: u64,
    pub user_id: String,
    pub username: String,
    #[serde(default)]
    pub avatar: Option<String>,
}

/// Identidad pública que sí puede ver el renderer.
#[derive(Debug, Clone, Serialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct PublicIdentity {
    pub user_id: String,
    pub username: String,
    pub avatar_url: Option<String>,
}

impl DiscordSession {
    pub fn public_identity(&self) -> PublicIdentity {
        PublicIdentity {
            user_id: self.user_id.clone(),
            username: self.username.clone(),
            avatar_url: self.avatar.as_ref().map(|hash| {
                format!("https://cdn.discordapp.com/avatars/{}/{}.png?size=64", self.user_id, hash)
            }),
        }
    }

    /// ¿El access token ya caducó? (margen de 60 s)
    pub fn is_expired(&self, now_secs: u64) -> bool {
        self.expires_at != 0 && now_secs + 60 >= self.expires_at
    }

    /// Aplica el resultado de una renovación sin tocar la identidad.
    pub fn apply_refresh(&mut self, tokens: TokenResponse, now_secs: u64) {
        self.access_token = tokens.access_token;
        if let Some(rotated) = tokens.refresh_token {
            self.refresh_token = Some(rotated);
        }
        self.expires_at = if tokens.expires_in > 0 { now_secs + tokens.expires_in } else { 0 };
    }
}

pub fn session_path(dir: &Path) -> PathBuf {
    dir.join(SESSION_FILE)
}

/// Guarda la sesión cifrada con DPAPI en su propio archivo.
pub fn save_session_in(dir: &Path, session: &DiscordSession) -> Result<(), StorageError> {
    let json = serde_json::to_vec(session).map_err(|err| StorageError::InvalidInput(err.to_string()))?;
    let sealed = dpapi_protect(&json).map_err(StorageError::InvalidInput)?;
    storage::with_lock(|| storage::write_bytes_atomic(&session_path(dir), &sealed))
}

/// Carga la sesión; un archivo corrupto o ilegible se trata como ausente.
pub fn load_session_in(dir: &Path) -> Result<Option<DiscordSession>, StorageError> {
    let path = session_path(dir);
    let blob = match std::fs::read(&path) {
        Ok(blob) => blob,
        Err(err) if err.kind() == std::io::ErrorKind::NotFound => return Ok(None),
        Err(err) => return Err(StorageError::Io { file: SESSION_FILE.to_string(), detail: err.to_string() }),
    };
    let Ok(plain) = dpapi_unprotect(&blob) else { return Ok(None) };
    Ok(serde_json::from_slice(&plain).ok())
}

/// Cierra la sesión: borra SOLO el archivo de sesión (el perfil local intacto).
pub fn clear_session_in(dir: &Path) -> Result<(), StorageError> {
    match std::fs::remove_file(session_path(dir)) {
        Ok(()) => Ok(()),
        Err(err) if err.kind() == std::io::ErrorKind::NotFound => Ok(()),
        Err(err) => Err(StorageError::Io { file: SESSION_FILE.to_string(), detail: err.to_string() }),
    }
}

// ---------------------------------------------------------------------------
// OAuth real (solo con Client ID configurado)
// ---------------------------------------------------------------------------

pub const AUTHORIZE_URL: &str = "https://discord.com/oauth2/authorize";
pub const TOKEN_URL: &str = "https://discord.com/api/oauth2/token";
pub const USER_URL: &str = "https://discord.com/api/users/@me";
/// Único permiso solicitado: identidad básica.
pub const SCOPE: &str = "identify";

/// URL de autorización (Authorization Code + PKCE, cliente público).
pub fn authorize_url(client_id: &str, redirect_uri: &str, challenge: &str, state: &str) -> String {
    format!(
        "{AUTHORIZE_URL}?client_id={client_id}&response_type=code&redirect_uri={}&scope={SCOPE}&state={state}&code_challenge={challenge}&code_challenge_method=S256&prompt=consent",
        url_encode(redirect_uri)
    )
}

fn url_encode(value: &str) -> String {
    value.bytes().map(|b| match b {
        b'A'..=b'Z' | b'a'..=b'z' | b'0'..=b'9' | b'-' | b'.' | b'_' | b'~' => (b as char).to_string(),
        _ => format!("%{b:02X}"),
    }).collect()
}

#[derive(Debug, Clone, Deserialize)]
pub struct TokenResponse {
    pub access_token: String,
    #[serde(default)]
    pub refresh_token: Option<String>,
    #[serde(default)]
    pub expires_in: u64,
}

#[derive(Debug, Clone, Deserialize)]
pub struct DiscordUser {
    pub id: String,
    pub username: String,
    #[serde(default)]
    pub avatar: Option<String>,
}

/// Canjea el código por tokens (sin Client Secret: cliente público + PKCE).
///
/// Se envía el formulario a mano y se parsea con `serde_json` porque la
/// dependencia `reqwest` del proyecto no compila las features `form`/`json`.
pub async fn exchange_code(client_id: &str, redirect_uri: &str, code: &str, verifier: &str) -> Result<TokenResponse, String> {
    let body = format!(
        "client_id={}&grant_type=authorization_code&code={}&redirect_uri={}&code_verifier={}",
        url_encode(client_id),
        url_encode(code),
        url_encode(redirect_uri),
        url_encode(verifier)
    );
    let response = reqwest::Client::new()
        .post(TOKEN_URL)
        .header(reqwest::header::CONTENT_TYPE, "application/x-www-form-urlencoded")
        .body(body)
        .send()
        .await
        .map_err(|err| format!("red: {err}"))?;
    if !response.status().is_success() {
        return Err(format!("Discord rechazó el canje: HTTP {}", response.status()));
    }
    let text = response.text().await.map_err(|err| format!("respuesta ilegible: {err}"))?;
    parse_token_response(&text)
}

/// Parsea la respuesta de token de Discord (canje o renovación).
///
/// Función pura para poder probar respuestas válidas e inválidas sin red.
pub fn parse_token_response(text: &str) -> Result<TokenResponse, String> {
    let tokens = serde_json::from_str::<TokenResponse>(text).map_err(|err| format!("respuesta inválida: {err}"))?;
    if tokens.access_token.trim().is_empty() {
        return Err("respuesta inválida: access_token vacío".to_string());
    }
    Ok(tokens)
}

/// Renueva el access token con el refresh token guardado.
///
/// Discord puede rotar el refresh token: si viene uno nuevo, la sesión debe
/// quedarse con él (`DiscordSession::apply_refresh`).
pub async fn refresh_access_token(client_id: &str, refresh_token: &str) -> Result<TokenResponse, String> {
    let body = format!(
        "client_id={}&grant_type=refresh_token&refresh_token={}",
        url_encode(client_id),
        url_encode(refresh_token)
    );
    let response = reqwest::Client::new()
        .post(TOKEN_URL)
        .header(reqwest::header::CONTENT_TYPE, "application/x-www-form-urlencoded")
        .body(body)
        .send()
        .await
        .map_err(|err| format!("red: {err}"))?;
    if !response.status().is_success() {
        return Err(format!("Discord rechazó la renovación: HTTP {}", response.status()));
    }
    let text = response.text().await.map_err(|err| format!("respuesta ilegible: {err}"))?;
    parse_token_response(&text)
}

/// Consulta la identidad básica del usuario autenticado.
pub async fn fetch_user(access_token: &str) -> Result<DiscordUser, String> {
    let response = reqwest::Client::new()
        .get(USER_URL)
        .bearer_auth(access_token)
        .send()
        .await
        .map_err(|err| format!("red: {err}"))?;
    if !response.status().is_success() {
        return Err(format!("Discord rechazó la identidad: HTTP {}", response.status()));
    }
    let text = response.text().await.map_err(|err| format!("respuesta ilegible: {err}"))?;
    serde_json::from_str::<DiscordUser>(&text).map_err(|err| format!("respuesta inválida: {err}"))
}

// ---------------------------------------------------------------------------
// Pruebas
// ---------------------------------------------------------------------------

#[cfg(test)]
mod tests {
    use super::*;
    use std::io::Write as _;

    struct TempDir(PathBuf);
    impl TempDir {
        fn new(tag: &str) -> Self {
            use std::sync::atomic::{AtomicU64, Ordering};
            static COUNTER: AtomicU64 = AtomicU64::new(0);
            let path = std::env::temp_dir().join(format!(
                "t8co-discord-{tag}-{}-{}",
                std::process::id(),
                COUNTER.fetch_add(1, Ordering::Relaxed)
            ));
            std::fs::create_dir_all(&path).unwrap();
            TempDir(path)
        }
        fn path(&self) -> &Path { &self.0 }
    }
    impl Drop for TempDir {
        fn drop(&mut self) { let _ = std::fs::remove_dir_all(&self.0); }
    }

    #[test]
    fn sha256_coincide_con_vectores_conocidos() {
        assert_eq!(
            sha256(b"abc").iter().map(|b| format!("{b:02x}")).collect::<String>(),
            "ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad"
        );
        assert_eq!(
            sha256(b"").iter().map(|b| format!("{b:02x}")).collect::<String>(),
            "e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855"
        );
    }

    #[test]
    fn base64url_sin_relleno() {
        assert_eq!(base64url(b""), "");
        assert_eq!(base64url(b"f"), "Zg");
        assert_eq!(base64url(b"fo"), "Zm8");
        assert_eq!(base64url(b"foo"), "Zm9v");
        assert_eq!(base64url(b"hello"), "aGVsbG8");
    }

    #[test]
    fn pkce_coincide_con_el_vector_rfc7636() {
        // Apéndice B de RFC 7636
        let pkce = pkce_from_verifier("dBjftJeZ4CVP-mB92K27uhbUJU1p1r_wW1gFWFOEjXk");
        assert_eq!(pkce.challenge, "E9Melhoa2OwvFrEMTJguCHaoeK1t8URWbuGJSstw-cM");
    }

    #[test]
    fn pkce_generado_es_valido() {
        let a = pkce();
        let b = pkce();
        assert!((43..=128).contains(&a.verifier.len()));
        assert_eq!(a.challenge, pkce_from_verifier(&a.verifier).challenge);
        assert_ne!(a.verifier, b.verifier, "cada flujo usa un verifier distinto");
        assert!(a.verifier.bytes().all(|b| b.is_ascii_alphanumeric() || b"-._~".contains(&b)));
    }

    #[test]
    fn state_aleatorio_es_unico() {
        let a = random_state();
        let b = random_state();
        assert_eq!(a.len(), 64);
        assert!(a.chars().all(|c| c.is_ascii_hexdigit()));
        assert_ne!(a, b);
    }

    #[test]
    fn callback_valido_devuelve_el_codigo() {
        let state = random_state();
        let request = format!("GET /callback?code=ABC123&state={state} HTTP/1.1\r\nHost: 127.0.0.1\r\n\r\n");
        assert_eq!(parse_callback_request(&request, &state), Ok("ABC123".to_string()));
    }

    #[test]
    fn callback_con_state_distinto_se_rechaza() {
        let request = "GET /callback?code=ABC123&state=otro HTTP/1.1\r\n\r\n";
        assert_eq!(parse_callback_request(request, "esperado"), Err(CallbackError::StateMismatch));
        // Sin state también se rechaza
        assert_eq!(parse_callback_request("GET /callback?code=ABC HTTP/1.1\r\n\r\n", "esperado"), Err(CallbackError::StateMismatch));
    }

    #[test]
    fn callback_invalido_se_rechaza() {
        let state = "s";
        // Ruta inesperada
        assert_eq!(parse_callback_request(&format!("GET /otra?code=A&state={state} HTTP/1.1"), state), Err(CallbackError::InvalidRequest));
        // Método no GET
        assert_eq!(parse_callback_request(&format!("POST /callback?code=A&state={state} HTTP/1.1"), state), Err(CallbackError::InvalidRequest));
        // Basura
        assert_eq!(parse_callback_request("basura", state), Err(CallbackError::InvalidRequest));
        // Error OAuth de Discord
        assert_eq!(parse_callback_request(&format!("GET /callback?error=access_denied&state={state} HTTP/1.1"), state), Err(CallbackError::OAuthError("access_denied".to_string())));
        // Falta el código
        assert_eq!(parse_callback_request(&format!("GET /callback?state={state} HTTP/1.1"), state), Err(CallbackError::MissingCode));
    }

    #[test]
    fn listener_recibe_el_callback_real() {
        // Puerto dinámico para que la prueba no dependa del 80.
        let loopback = bind_loopback_on(0).unwrap();
        let state = random_state();
        let url = loopback.redirect_uri.clone();
        let expected = state.clone();
        let handle = std::thread::spawn(move || {
            let mut stream = TcpStream::connect(url.replace("http://", "").replace("/callback", "")).unwrap();
            write!(stream, "GET /callback?code=XYZ&state={expected} HTTP/1.1\r\nHost: 127.0.0.1\r\n\r\n").unwrap();
            let mut reply = String::new();
            let _ = stream.read_to_string(&mut reply);
            reply
        });
        let code = wait_for_callback(&loopback.listener, &state, Duration::from_secs(5)).unwrap();
        let reply = handle.join().unwrap();
        assert_eq!(code, "XYZ");
        assert!(reply.contains("200 OK"));
        assert!(reply.contains("Tekken 8 Combo Overlay"));
    }

    #[test]
    fn listener_agota_el_tiempo_sin_callback() {
        let loopback = bind_loopback_on(0).unwrap();
        let start = Instant::now();
        let result = wait_for_callback(&loopback.listener, "s", Duration::from_millis(200));
        assert_eq!(result, Err(CallbackError::Timeout));
        assert!(start.elapsed() < Duration::from_secs(2));
    }

    #[cfg(windows)]
    #[test]
    fn dpapi_cifra_y_descifra() {
        let plain = b"token-secreto-de-prueba";
        let sealed = dpapi_protect(plain).unwrap();
        assert_ne!(sealed, plain, "el blob cifrado no es el texto plano");
        assert_eq!(dpapi_unprotect(&sealed).unwrap(), plain);
        // Un blob corrupto no descifra.
        assert!(dpapi_unprotect(b"no-es-dpapi").is_err());
    }

    #[cfg(windows)]
    #[test]
    fn sesion_guarda_carga_y_borra_sin_tocar_otras_preferencias() {
        let tmp = TempDir::new("session");
        let prefs = tmp.path().join("user-prefs.json");
        std::fs::write(&prefs, "{\"theme\":\"rojo\"}").unwrap();

        assert!(load_session_in(tmp.path()).unwrap().is_none(), "sesión inexistente");

        let session = DiscordSession {
            access_token: "access-secreto".into(),
            refresh_token: Some("refresh-secreto".into()),
            expires_at: 4_000_000_000,
            user_id: "123".into(),
            username: "lucia".into(),
            avatar: Some("hash".into()),
        };
        save_session_in(tmp.path(), &session).unwrap();

        // El token nunca aparece en claro en disco.
        let raw = std::fs::read(session_path(tmp.path())).unwrap();
        let raw_text = String::from_utf8_lossy(&raw);
        assert!(!raw_text.contains("access-secreto"));
        assert!(!raw_text.contains("refresh-secreto"));

        let loaded = load_session_in(tmp.path()).unwrap().unwrap();
        assert_eq!(loaded.access_token, "access-secreto");
        assert_eq!(loaded.username, "lucia");
        assert_eq!(loaded.public_identity().avatar_url.as_deref(), Some("https://cdn.discordapp.com/avatars/123/hash.png?size=64"));

        // Desconectar solo borra la sesión: las preferencias siguen intactas.
        clear_session_in(tmp.path()).unwrap();
        assert!(load_session_in(tmp.path()).unwrap().is_none());
        assert_eq!(std::fs::read_to_string(&prefs).unwrap(), "{\"theme\":\"rojo\"}");
        // Borrar dos veces no es error.
        clear_session_in(tmp.path()).unwrap();
    }

    #[cfg(windows)]
    #[test]
    fn sesion_corrupta_se_trata_como_ausente() {
        let tmp = TempDir::new("session-corrupt");
        std::fs::write(session_path(tmp.path()), b"no es dpapi").unwrap();
        assert!(load_session_in(tmp.path()).unwrap().is_none());
    }

    #[test]
    fn caducidad_de_sesion() {
        let mut session = DiscordSession {
            access_token: "a".into(), refresh_token: None, expires_at: 1000,
            user_id: "1".into(), username: "u".into(), avatar: None,
        };
        assert!(session.is_expired(940), "dentro del margen de 60 s");
        assert!(!session.is_expired(900));
        session.expires_at = 0;
        assert!(!session.is_expired(u64::MAX), "sin expiración conocida no caduca");
    }

    #[test]
    fn authorize_url_solicita_solo_identify_y_s256() {
        let url = authorize_url("123", REDIRECT_URI, "challenge", "state1");
        assert!(url.starts_with(AUTHORIZE_URL));
        assert!(url.contains("client_id=123"));
        assert!(url.contains("scope=identify"));
        assert!(url.contains("code_challenge_method=S256"));
        assert!(url.contains("code_challenge=challenge"));
        assert!(url.contains("state=state1"));
        // El redirect enviado debe ser exactamente el registrado.
        assert!(url.contains("redirect_uri=http%3A%2F%2F127.0.0.1%2Fcallback"));
        assert!(!url.contains("client_secret"));
        assert!(!url.contains("guilds"));
    }

    #[test]
    fn redirect_registrado_es_exacto_y_sin_puerto() {
        assert_eq!(REDIRECT_URI, "http://127.0.0.1/callback");
        assert_eq!(REDIRECT_PORT, 80);
        // El URI no lleva puerto explícito: debe coincidir carácter a carácter
        // con el registrado en Discord.
        assert!(!REDIRECT_URI.contains(":80"));
    }

    #[test]
    fn client_id_oauth_es_independiente_y_configurable() {
        // Sin preferencia explícita se usa el Client ID público de la app.
        assert_eq!(oauth_client_id(""), DISCORD_OAUTH_CLIENT_ID);
        assert_eq!(oauth_client_id("   "), DISCORD_OAUTH_CLIENT_ID);
        // Una preferencia explícita manda sin tocar la constante.
        assert_eq!(oauth_client_id("999"), "999");
        assert_eq!(DISCORD_OAUTH_CLIENT_ID, "1573748294792777819");
    }

    #[test]
    fn puerto_ocupado_impide_un_segundo_listener() {
        let first = bind_loopback_on(0).unwrap();
        let port = first.listener.local_addr().unwrap().port();
        // Mismo puerto: debe fallar mientras el primero siga abierto.
        assert!(bind_loopback_on(port).is_err());
        drop(first);
        // Liberado el puerto, vuelve a estar disponible.
        assert!(bind_loopback_on(port).is_ok());
    }

    #[test]
    fn respuesta_de_token_valida_e_invalida() {
        let ok = parse_token_response("{\"access_token\":\"abc\",\"refresh_token\":\"r1\",\"expires_in\":604800}");
        let tokens = ok.unwrap();
        assert_eq!(tokens.access_token, "abc");
        assert_eq!(tokens.refresh_token.as_deref(), Some("r1"));
        assert_eq!(tokens.expires_in, 604800);

        assert!(parse_token_response("no es json").is_err());
        assert!(parse_token_response("{\"access_token\":\"\"}").is_err());
        assert!(parse_token_response("{}").is_err());
    }

    #[test]
    fn renovacion_actualiza_tokens_y_rota_refresh() {
        let mut session = DiscordSession {
            access_token: "viejo".into(),
            refresh_token: Some("refresh-viejo".into()),
            expires_at: 100,
            user_id: "1".into(),
            username: "u".into(),
            avatar: None,
        };
        let tokens = parse_token_response("{\"access_token\":\"nuevo\",\"refresh_token\":\"refresh-nuevo\",\"expires_in\":3600}").unwrap();
        session.apply_refresh(tokens, 1000);
        assert_eq!(session.access_token, "nuevo");
        assert_eq!(session.refresh_token.as_deref(), Some("refresh-nuevo"));
        assert_eq!(session.expires_at, 4600);
        // La identidad no se toca al renovar.
        assert_eq!(session.username, "u");

        // Si Discord no rota el refresh token, se conserva el anterior.
        let tokens = parse_token_response("{\"access_token\":\"nuevo2\",\"expires_in\":10}").unwrap();
        session.apply_refresh(tokens, 2000);
        assert_eq!(session.refresh_token.as_deref(), Some("refresh-nuevo"));
        assert_eq!(session.expires_at, 2010);
    }
}
