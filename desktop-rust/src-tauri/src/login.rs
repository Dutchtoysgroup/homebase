//! Inloggen via de gewone browser, zoals desktop/src/browser-login.ts in de Electron-app (zie daar en
//! src/lib/desktop-login.ts in de web-app voor het hele verhaal):
//!
//!   1. de app maakt een PKCE-verifier en een state en luistert op 127.0.0.1 op een willekeurige poort;
//!   2. de browser opent <HOME>/desktop/login?poort=…&state=…&challenge=SHA256(verifier);
//!   3. Homebase stuurt de browser terug naar http://127.0.0.1:<poort>/homebase-login?code=…&state=…;
//!   4. de app wisselt de code in het eigen venster in (POST /desktop/login/inwisselen, met de verifier);
//!   5. de browser gaat naar <HOME>/desktop/login/klaar.

use base64::{engine::general_purpose::URL_SAFE_NO_PAD, Engine as _};
use rand::RngCore;
use sha2::{Digest, Sha256};
use std::time::Duration;
use tauri::{AppHandle, Manager};
use tokio::io::{AsyncReadExt, AsyncWriteExt};
use tokio::net::{TcpListener, TcpStream};

use crate::{config, focus_main, open_external, AppState};

const LOOPBACK_PATH: &str = "/homebase-login";
const WAIT: Duration = Duration::from_secs(10 * 60);

pub struct Pending {
    url: String,
    task: tauri::async_runtime::JoinHandle<()>,
}

fn random(n: usize) -> String {
    let mut b = vec![0u8; n];
    rand::thread_rng().fill_bytes(&mut b);
    URL_SAFE_NO_PAD.encode(b)
}

/// Vergelijkt in constante tijd, zodat de state niet stukje voor stukje te raden is.
fn same(a: &str, b: &str) -> bool {
    a.len() == b.len() && a.bytes().zip(b.bytes()).fold(0u8, |acc, (x, y)| acc | (x ^ y)) == 0
}

/// Start het inloggen, of opent de browser opnieuw voor een inlog die al loopt.
pub async fn start(app: AppHandle) -> Result<(), String> {
    let state = app.state::<AppState>();
    let mut pending = state.login.lock().await;
    if let Some(p) = pending.as_ref() {
        if !p.task.inner().is_finished() {
            open_external(&app, &p.url);
            return Ok(());
        }
    }

    let verifier = random(32);
    let challenge = URL_SAFE_NO_PAD.encode(Sha256::digest(verifier.as_bytes()));
    let login_state = random(24);
    // Alleen de eigen computer, nooit het netwerk.
    let listener = TcpListener::bind("127.0.0.1:0").await.map_err(|_| "De app kon het inloggen via de browser niet starten.".to_string())?;
    let port = listener.local_addr().map_err(|e| e.to_string())?.port();
    let mut url = config().home.join("/desktop/login").map_err(|e| e.to_string())?;
    url.query_pairs_mut()
        .append_pair("poort", &port.to_string())
        .append_pair("state", &login_state)
        .append_pair("challenge", &challenge);
    let url = url.to_string();

    let app2 = app.clone();
    let task = tauri::async_runtime::spawn(async move {
        let _ = tokio::time::timeout(WAIT, serve(app2, listener, port, login_state, verifier)).await;
    });
    *pending = Some(Pending { url: url.clone(), task });
    drop(pending);
    open_external(&app, &url);
    Ok(())
}

/// Luistert tot er een geldige terugkoppeling is geweest (of de tijd om is).
async fn serve(app: AppHandle, listener: TcpListener, port: u16, login_state: String, verifier: String) {
    loop {
        let Ok((mut stream, _)) = listener.accept().await else { return };
        let Some((method, target, host)) = read_request(&mut stream).await else { continue };
        // Alleen ons eigen adres (tegen DNS-rebinding: een website die een eigen domeinnaam naar 127.0.0.1 laat wijzen).
        if method != "GET" || host != format!("127.0.0.1:{port}") {
            respond(&mut stream, 404, None).await;
            continue;
        }
        let Ok(u) = url::Url::parse(&format!("http://127.0.0.1:{port}{target}")) else {
            respond(&mut stream, 404, None).await;
            continue;
        };
        if u.path() != LOOPBACK_PATH {
            respond(&mut stream, 404, None).await;
            continue;
        }
        let get = |k: &str| u.query_pairs().find(|(n, _)| n == k).map(|(_, v)| v.into_owned()).unwrap_or_default();
        let (code, st) = (get("code"), get("state"));
        let klaar = |q: &str| format!("{}desktop/login/klaar?{q}", config().home_slash());
        // Een verzoek dat niet bij deze inlog hoort, stopt de echte inlog niet.
        if code.is_empty() || !same(&st, &login_state) {
            respond(&mut stream, 303, Some(&klaar("fout=state"))).await;
            continue;
        }
        let ok = crate::exchange_in_window(&app, &code, &verifier).await;
        // Geen knop "Naar de Homebase-app": deze testversie registreert homebase:// bewust niet (dat is van de echte app).
        respond(&mut stream, 303, Some(&klaar(if ok { "" } else { "fout=app" }))).await;
        focus_main(&app);
        return; // eenmalig
    }
}

async fn read_request(stream: &mut TcpStream) -> Option<(String, String, String)> {
    let mut buf = vec![0u8; 8192];
    let mut len = 0;
    loop {
        let n = tokio::time::timeout(Duration::from_secs(5), stream.read(&mut buf[len..])).await.ok()?.ok()?;
        if n == 0 {
            return None;
        }
        len += n;
        if buf[..len].windows(4).any(|w| w == b"\r\n\r\n") {
            break;
        }
        if len == buf.len() {
            return None;
        }
    }
    let text = String::from_utf8_lossy(&buf[..len]);
    let mut lines = text.split("\r\n");
    let mut first = lines.next()?.split(' ');
    let (method, target) = (first.next()?.to_string(), first.next()?.to_string());
    let host = lines
        .filter_map(|l| l.split_once(':'))
        .find(|(k, _)| k.trim().eq_ignore_ascii_case("host"))
        .map(|(_, v)| v.trim().to_string())
        .unwrap_or_default();
    Some((method, target, host))
}

async fn respond(stream: &mut TcpStream, status: u16, location: Option<&str>) {
    let reason = if status == 303 { "See Other" } else { "Not Found" };
    let body = if status == 404 { "Niet gevonden" } else { "" };
    let loc = location.map(|l| format!("Location: {l}\r\n")).unwrap_or_default();
    let res = format!(
        "HTTP/1.1 {status} {reason}\r\n{loc}Cache-Control: no-store\r\nReferrer-Policy: no-referrer\r\nContent-Type: text/plain; charset=utf-8\r\nContent-Length: {}\r\nConnection: close\r\n\r\n{body}",
        body.len()
    );
    let _ = stream.write_all(res.as_bytes()).await;
    let _ = stream.shutdown().await;
}
