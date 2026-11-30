//! Meldingen, zoals desktop/src/meldingen.ts in de Electron-app: elke 45 seconden /api/desktop/notifications ophalen
//! met de inlogcookie van het venster, nieuwe ongelezen meldingen als systeemmelding tonen, de teller op het
//! Dock-icoon (macOS) of een stip op de taakbalk (Windows) zetten en het menubalk-icoon bijwerken.
//!
//! Verschil met Electron: op een systeemmelding klikken haalt Homebase naar voren, maar opent de pagina niet (de
//! notificatie-plugin van Tauri kent op desktop geen klik-afhandeling). De pagina staat wel in het menubalk-icoon.

use serde::{Deserialize, Serialize};
use std::sync::atomic::Ordering;
use std::time::Duration;
use tauri::{AppHandle, Manager};
use tauri_plugin_notification::NotificationExt;

use crate::{config, main_window, AppState};

const POLL: Duration = Duration::from_secs(45);
/// Meer nieuwe meldingen tegelijk dan dit worden één samenvattende melding.
const MAX_LOS: usize = 3;
const KEEP_SEEN: usize = 500;

#[derive(Clone, Debug, Deserialize, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Melding {
    pub id: String,
    pub read: bool,
    pub created_at: String,
    pub title: String,
    pub body: String,
    pub line: String,
    pub href: Option<String>,
}

#[derive(Clone, Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Feed {
    pub user_id: String,
    pub unread: i64,
    pub items: Vec<Melding>,
}

/// Nog niet bekend, niet ingelogd, of een feed.
#[derive(Clone, Debug, Default)]
pub enum FeedState {
    #[default]
    Onbekend,
    Uit,
    Feed(Feed),
}

impl FeedState {
    pub fn unread(&self) -> i64 {
        match self {
            FeedState::Feed(f) => f.unread,
            _ => 0,
        }
    }
}

#[derive(Default, Deserialize, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Seen {
    user_id: String,
    ids: Vec<String>,
}

fn seen_file(app: &AppHandle) -> Option<std::path::PathBuf> {
    app.path().app_data_dir().ok().map(|d| d.join("meldingen.json"))
}

fn load_seen(app: &AppHandle) -> Option<Seen> {
    serde_json::from_slice(&std::fs::read(seen_file(app)?).ok()?).ok()
}

fn save_seen(app: &AppHandle, seen: &Seen) {
    let Some(file) = seen_file(app) else { return };
    let _ = std::fs::create_dir_all(file.parent().unwrap());
    let keep = Seen { user_id: seen.user_id.clone(), ids: seen.ids.iter().rev().take(KEEP_SEEN).rev().cloned().collect() };
    let _ = std::fs::write(file, serde_json::to_vec(&keep).unwrap_or_default());
}

pub fn start(app: AppHandle) {
    tauri::async_runtime::spawn(async move {
        loop {
            refresh(&app).await;
            tokio::time::sleep(POLL).await;
        }
    });
}

/// Een verzoek aan Homebase met de cookies van het venster: dezelfde ingelogde gebruiker.
async fn api(app: &AppHandle, method: reqwest::Method, path: &str, body: Option<&str>) -> Option<reqwest::Response> {
    let win = main_window(app)?;
    let home = config().home.clone();
    // Niet op de hoofdthread: dat loopt op Windows vast (zie de documentatie van cookies_for_url).
    let cookies = tauri::async_runtime::spawn_blocking(move || win.cookies_for_url(home)).await.ok()?.ok()?;
    let cookie = cookies.iter().map(|c| format!("{}={}", c.name(), c.value())).collect::<Vec<_>>().join("; ");
    let state = app.state::<AppState>();
    let mut req = state
        .http
        .request(method, config().home.join(path).ok()?)
        .header("Accept", "application/json")
        .header("Cookie", cookie);
    if let Some(b) = body {
        req = req.header("Content-Type", "application/json").body(b.to_string());
    }
    req.send().await.ok()
}

/// Meldingen ophalen; tegelijke aanvragen worden er één (met nog een ronde erna als dat nodig is).
pub async fn refresh(app: &AppHandle) {
    let state = app.state::<AppState>();
    if state.busy.swap(true, Ordering::SeqCst) {
        state.again.store(true, Ordering::SeqCst);
        return;
    }
    loop {
        once(app).await;
        if !state.again.swap(false, Ordering::SeqCst) {
            break;
        }
    }
    state.busy.store(false, Ordering::SeqCst);
}

async fn once(app: &AppHandle) {
    let Some(r) = api(app, reqwest::Method::GET, "/api/desktop/notifications", None).await else { return };
    if r.status() == reqwest::StatusCode::UNAUTHORIZED {
        return update(app, FeedState::Uit);
    }
    if !r.status().is_success() {
        return; // server even weg: de vorige stand laten staan
    }
    let Ok(feed) = r.json::<Feed>().await else { return };
    announce(app, &feed);
    update(app, FeedState::Feed(feed));
}

fn announce(app: &AppHandle, feed: &Feed) {
    let state = app.state::<AppState>();
    let mut guard = state.seen.lock().unwrap();
    if guard.is_none() {
        *guard = load_seen(app);
    }
    // Andere (of eerste) gebruiker: wat er nu staat is "gezien", anders krijg je bij inloggen een stapel oude meldingen.
    let seen = match guard.as_mut() {
        Some(s) if s.user_id == feed.user_id => s,
        _ => {
            let s = Seen { user_id: feed.user_id.clone(), ids: feed.items.iter().map(|m| m.id.clone()).collect() };
            save_seen(app, &s);
            *guard = Some(s);
            return;
        }
    };
    let fresh: Vec<&Melding> = feed.items.iter().filter(|m| !seen.ids.contains(&m.id)).collect();
    if fresh.is_empty() {
        return;
    }
    seen.ids.extend(fresh.iter().map(|m| m.id.clone()));
    save_seen(app, seen);
    drop(guard);

    // Al gelezen (bijvoorbeeld in de browser) of je zit er net met je neus op: geen systeemmelding.
    let mut nieuw: Vec<&Melding> = fresh.into_iter().filter(|m| !m.read).collect();
    nieuw.sort_by(|a, b| a.created_at.cmp(&b.created_at));
    if nieuw.is_empty() {
        return;
    }
    if let Some(w) = main_window(app) {
        if w.is_visible().unwrap_or(false) && w.is_focused().unwrap_or(false) {
            return;
        }
    }
    let show = |title: &str, body: &str| {
        if crate::dev() {
            println!("Melding: {title} | {body}");
        }
        let _ = app.notification().builder().title(title).body(body).show();
    };
    if nieuw.len() > MAX_LOS {
        show(&format!("{} nieuwe meldingen", nieuw.len()), &nieuw.last().unwrap().line);
    } else {
        for m in nieuw {
            show(&m.title, &m.body);
        }
    }
}

fn update(app: &AppHandle, next: FeedState) {
    let unread = next.unread();
    *app.state::<AppState>().feed.lock().unwrap() = next;
    set_badge(app, unread);
    if let Some(w) = main_window(app) {
        let _ = w.eval(format!("window.__homebaseEmit && window.__homebaseEmit('notifications', {{ unread: {unread} }})"));
    }
    crate::tray::update(app);
}

/// Teller op het Dock-icoon (macOS) of een rode stip op de taakbalk (Windows).
pub fn set_badge(app: &AppHandle, unread: i64) {
    let Some(w) = main_window(app) else { return };
    #[cfg(target_os = "windows")]
    {
        let icon = if unread > 0 { tauri::image::Image::from_bytes(include_bytes!("../../../desktop/resources/badge.png")).ok() } else { None };
        let _ = w.set_overlay_icon(icon);
    }
    #[cfg(not(target_os = "windows"))]
    {
        let label = if unread > 99 { Some("99+".to_string()) } else if unread > 0 { Some(unread.to_string()) } else { None };
        let _ = w.set_badge_label(label);
    }
}

/// Gelezen markeren (alles als ids ontbreekt) en de teller meteen bijwerken.
pub async fn mark_read(app: &AppHandle, ids: Option<Vec<String>>) {
    let body = match ids {
        Some(ids) => serde_json::json!({ "ids": ids }).to_string(),
        None => "{}".to_string(),
    };
    let _ = api(app, reqwest::Method::POST, "/api/desktop/notifications", Some(&body)).await;
    refresh(app).await;
}

/// Lege pagina in je privé-ruimte; het adres, of None als dat niet lukte (niet ingelogd, offline).
pub async fn new_page(app: &AppHandle) -> Option<String> {
    let r = api(app, reqwest::Method::POST, "/api/desktop/new-page", Some("{}")).await?;
    if !r.status().is_success() {
        return None;
    }
    let v: serde_json::Value = r.json().await.ok()?;
    let href = v.get("href")?.as_str()?;
    href.starts_with('/').then(|| href.to_string())
}
