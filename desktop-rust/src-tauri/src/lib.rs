//! Homebase als Rust-app (Tauri): een testversie naast de Electron-app in desktop/. Zelfde idee: een eigen venster
//! om https://homebase.dashboard-exit.com, met het Nederlandse menu, meldingen, het menubalk-icoon, inloggen via de
//! browser en window.homebaseDesktop. Wat (nog) niet meedoet: automatische updates en homebase://. Zie README.md.

mod login;
mod meldingen;
mod tray;

use std::path::PathBuf;
use std::sync::atomic::{AtomicBool, AtomicUsize, Ordering};
use std::sync::{Mutex, OnceLock};
use std::time::Duration;

use serde::Serialize;
use tauri::menu::{AboutMetadata, Menu, MenuItem, PredefinedMenuItem, Submenu};
use tauri::webview::{DownloadEvent, NewWindowResponse, PageLoadEvent};
use tauri::{AppHandle, Manager, RunEvent, Url, WebviewUrl, WebviewWindow, WebviewWindowBuilder, WindowEvent, Wry};
use tauri_plugin_notification::NotificationExt;
use tauri_plugin_opener::OpenerExt;

const MAIN: &str = "main";
/// In het venster inloggen (de knop "Liever hier in het venster inloggen") loopt via admin en het marketing
/// dashboard: die blijven in het venster. Andere adressen gaan naar de gewone browser.
const OTHER_IN_APP_HOSTS: [&str; 3] = ["admin.dashboard-exit.com", "dashboard-exit.com", "www.dashboard-exit.com"];

pub struct Config {
    pub home: Url,
    pub home_host: String,
    pub user_agent: String,
}

impl Config {
    /// Het adres met een schuine streep aan het eind, om er een pad achter te plakken.
    pub fn home_slash(&self) -> String {
        let s = self.home.to_string();
        if s.ends_with('/') { s } else { format!("{s}/") }
    }
}

static CONFIG: OnceLock<Config> = OnceLock::new();
pub fn config() -> &'static Config {
    CONFIG.get().expect("config")
}
pub fn dev() -> bool {
    cfg!(debug_assertions)
}

pub struct AppState {
    pub http: reqwest::Client,
    pub feed: Mutex<meldingen::FeedState>,
    pub busy: AtomicBool,
    pub again: AtomicBool,
    pub login: tokio::sync::Mutex<Option<login::Pending>>,
    /// Wacht op het laden na het inwisselen van de inlogcode: true als de app daarna is ingelogd.
    exchange_wait: Mutex<Option<tokio::sync::oneshot::Sender<bool>>>,
    pub seen: Mutex<Option<meldingen::Seen>>,
    quitting: AtomicBool,
    extra: AtomicUsize,
    zoom: Mutex<f64>,
}

fn host_of(u: &Url) -> String {
    match (u.host_str(), u.port()) {
        (Some(h), Some(p)) => format!("{h}:{p}"),
        (Some(h), None) => h.to_string(),
        _ => String::new(),
    }
}

pub fn is_in_app(u: &Url) -> bool {
    let host = host_of(u);
    let scheme_ok = u.scheme() == "https" || (u.scheme() == "http" && u.host_str() == Some("localhost"));
    scheme_ok && (host == config().home_host || OTHER_IN_APP_HOSTS.contains(&host.as_str()))
}

fn is_home(u: &Url) -> bool {
    host_of(u) == config().home_host && (u.scheme() == "https" || u.host_str() == Some("localhost"))
}

/// Eigen pagina's van de app (het scherm zonder verbinding) en wat de webview zelf nodig heeft.
fn is_local(u: &Url) -> bool {
    matches!(u.scheme(), "tauri" | "about" | "blob" | "data") || (u.scheme() == "http" && u.host_str() == Some("tauri.localhost"))
}

pub fn open_external(app: &AppHandle, url: &str) {
    if let Ok(u) = Url::parse(url) {
        if ["https", "http", "mailto", "tel"].contains(&u.scheme()) {
            let _ = app.opener().open_url(u.as_str(), None::<&str>);
        }
    }
}

pub fn main_window(app: &AppHandle) -> Option<WebviewWindow> {
    app.get_webview_window(MAIN)
}

// --- Vensters -------------------------------------------------------------------------------------

fn build_window(app: &AppHandle, label: &str, path: &str, online: bool) -> tauri::Result<WebviewWindow> {
    let target = format!("{}{}", config().home_slash(), path.trim_start_matches('/'));
    let start = if online {
        WebviewUrl::External(Url::parse(&target).expect("adres"))
    } else {
        WebviewUrl::App(PathBuf::from("index.html"))
    };
    let bg = if dark_light() { tauri::window::Color(0x16, 0x19, 0x1a, 255) } else { tauri::window::Color(0xf6, 0xf8, 0xf2, 255) };

    let bridge = include_str!("bridge.js").replace("__HOST__", &config().home_host);
    // Het scherm zonder verbinding (web/index.html) weet zo waar het heen moet zodra er weer verbinding is.
    let offline_target = format!(
        "if (location.protocol === 'tauri:' || location.host === 'tauri.localhost') window.__homebaseTarget = {};",
        serde_json::to_string(&target).unwrap()
    );

    let app_nav = app.clone();
    let app_new = app.clone();
    let label_new = label.to_string();
    let mut b = WebviewWindowBuilder::new(app, label, start)
        .title("Homebase")
        .inner_size(1320.0, 860.0)
        .min_inner_size(380.0, 500.0)
        .background_color(bg)
        .user_agent(&config().user_agent)
        .initialization_script(offline_target)
        .initialization_script(bridge)
        .on_navigation(move |u| {
            if is_in_app(u) || is_local(u) {
                return true;
            }
            // Links naar buiten (Box, Monday, websites) openen in de gewone browser.
            open_external(&app_nav, u.as_str());
            false
        })
        .on_new_window(move |u, _| {
            if is_in_app(&u) {
                if let Some(w) = app_new.get_webview_window(&label_new) {
                    let _ = w.navigate(u);
                }
            } else {
                open_external(&app_new, u.as_str());
            }
            NewWindowResponse::Deny
        })
        .on_download(|webview, event| on_download(webview.app_handle(), event))
        .on_page_load(|w, payload| {
            if payload.event() != PageLoadEvent::Finished || w.label() != MAIN {
                return;
            }
            let app = w.app_handle().clone();
            let url = payload.url().clone();
            let state = app.state::<AppState>();
            if is_home(&url) && url.path() != "/desktop/login/inwisselen" {
                if let Some(tx) = state.exchange_wait.lock().unwrap().take() {
                    let _ = tx.send(!url.path().starts_with("/login"));
                }
            }
            // Rooktest (HOMEBASE_SMOKE=1): laden, controleren en afsluiten, zoals bij de Electron-app.
            if std::env::var("HOMEBASE_SMOKE").as_deref() == Ok("1") && !url.scheme().starts_with("tauri") {
                let app2 = app.clone();
                let _ = w.eval_with_callback(
                    "({ title: document.title, url: location.href, ua: (navigator.userAgent.match(/HomebaseDesktop\\/[^ ]+ \\(\\w+\\)/) || [null])[0], bridge: typeof window.homebaseDesktop === 'object' ? window.homebaseDesktop.version : null })",
                    move |result| {
                        println!("HOMEBASE_SMOKE {result}");
                        let ok = serde_json::from_str::<serde_json::Value>(&result)
                            .map(|v| v["ua"].is_string() && v["bridge"].as_str().is_some_and(|b| !b.is_empty()))
                            .unwrap_or(false);
                        app2.exit(if ok { 0 } else { 1 });
                    },
                );
                return;
            }
            // Na laden (ook na inloggen): meldingen ophalen en de teller bijwerken.
            meldingen::set_badge(&app, state.feed.lock().unwrap().unread());
            tauri::async_runtime::spawn(async move { meldingen::refresh(&app).await });
        });

    #[cfg(target_os = "macos")]
    {
        b = b
            .title_bar_style(tauri::TitleBarStyle::Overlay)
            .hidden_title(true)
            .traffic_light_position(tauri::LogicalPosition::new(14.0, 20.0));
    }
    #[cfg(not(target_os = "macos"))]
    {
        b = b.menu(app_menu(app)?);
    }
    let _ = &mut b;
    b.build()
}

fn dark_light() -> bool {
    // Alleen voor de achtergrondkleur tijdens het laden; de web-app kiest zelf zijn thema.
    false
}

/// Kijkt kort of Homebase bereikbaar is; zo niet, dan eerst het scherm zonder verbinding.
async fn reachable(app: &AppHandle) -> bool {
    let http = &app.state::<AppState>().http;
    matches!(tokio::time::timeout(Duration::from_secs(4), http.head(config().home.clone()).send()).await, Ok(Ok(_)))
}

pub fn create_main(app: &AppHandle, path: &str) {
    let app = app.clone();
    let path = path.to_string();
    tauri::async_runtime::spawn(async move {
        let online = reachable(&app).await;
        let app2 = app.clone();
        let _ = app.run_on_main_thread(move || {
            if main_window(&app2).is_some() {
                return;
            }
            match build_window(&app2, MAIN, &path, online) {
                Ok(w) => {
                    let _ = w.set_focus();
                }
                Err(e) => eprintln!("Venster maken mislukt: {e}"),
            }
        });
    });
}

/// Extra venster voor één pagina ("Openen in een nieuw venster" in het paginamenu). Gewoon sluiten, geen
/// systeemvak, geen meldingen.
fn open_extra_window(app: &AppHandle, path: &str) {
    // Alleen paden binnen Homebase: één schuine streep vooraan, geen "//" (dat zou een ander domein zijn).
    if !path.starts_with('/') || path.starts_with("//") || path.contains(char::is_whitespace) || path.contains('\\') {
        return;
    }
    let n = app.state::<AppState>().extra.fetch_add(1, Ordering::SeqCst);
    let label = format!("extra-{n}");
    let app = app.clone();
    let path = path.to_string();
    let _ = app.clone().run_on_main_thread(move || {
        if let Ok(w) = build_window(&app, &label, &path, true) {
            let _ = w.set_size(tauri::LogicalSize::new(1100.0, 800.0));
            if let Some(main) = main_window(&app) {
                if let Ok(p) = main.outer_position() {
                    let off = 28 * ((n as i32 % 6) + 1);
                    let _ = w.set_position(tauri::PhysicalPosition::new(p.x + off, p.y + off));
                }
            }
        }
    });
}

/// Venster tonen (of maken) en eventueel een pad openen, bijvoorbeeld vanuit het menubalk-icoon.
pub fn open_in_app(app: &AppHandle, href: Option<&str>) {
    let Some(w) = main_window(app) else {
        return create_main(app, href.unwrap_or("/"));
    };
    if let Some(h) = href {
        if let Ok(u) = Url::parse(&format!("{}{}", config().home_slash(), h.trim_start_matches('/'))) {
            let _ = w.navigate(u);
        }
    }
    focus_main(app);
}

pub fn focus_main(app: &AppHandle) {
    let Some(w) = main_window(app) else { return };
    let _ = w.unminimize();
    let _ = w.show();
    let _ = w.set_focus();
}

/// Snelzoeken openen (Ctrl/Cmd+K in de web-app); zonder ingelogde werkplek de zoekpagina.
fn open_search(app: &AppHandle) {
    let in_workspace = main_window(app)
        .and_then(|w| w.url().ok())
        .map(|u| is_home(&u) && !["/login", "/privacy", "/oauth"].iter().any(|p| u.path().starts_with(p)))
        .unwrap_or(false);
    if !in_workspace {
        return open_in_app(app, Some("/zoeken"));
    }
    focus_main(app);
    if let Some(w) = main_window(app) {
        let _ = w.eval("window.dispatchEvent(new Event('homebase:search'))");
    }
}

fn open_new_page(app: &AppHandle) {
    let app = app.clone();
    tauri::async_runtime::spawn(async move {
        let href = meldingen::new_page(&app).await;
        open_in_app(&app, Some(href.as_deref().unwrap_or("/")));
    });
}

// --- Downloads (export naar Word of Markdown) ------------------------------------------------------

fn on_download(app: &AppHandle, event: DownloadEvent<'_>) -> bool {
    match event {
        DownloadEvent::Requested { destination, .. } => {
            let name = destination.file_name().map(|n| n.to_owned()).unwrap_or_else(|| "download".into());
            if let Ok(dir) = app.path().download_dir() {
                let mut path = dir.join(&name);
                let stem = path.file_stem().map(|s| s.to_string_lossy().into_owned()).unwrap_or_default();
                let ext = path.extension().map(|s| format!(".{}", s.to_string_lossy())).unwrap_or_default();
                let mut i = 1;
                while path.exists() {
                    path = dir.join(format!("{stem} ({i}){ext}"));
                    i += 1;
                }
                *destination = path;
            }
            true
        }
        DownloadEvent::Finished { success, .. } => {
            let (title, body) = if success {
                ("Download klaar", "Het bestand staat in je map Downloads.")
            } else {
                ("Download mislukt", "Probeer het opnieuw.")
            };
            let _ = app.notification().builder().title(title).body(body).show();
            true
        }
        _ => true,
    }
}

// --- Inloggen via de browser: de code in het venster inwisselen -------------------------------------

/// Doet de POST naar /desktop/login/inwisselen vanuit het venster, zodat NextAuth de inlogcookie in de cookie-opslag
/// van de app zet. Electron kan een POST laden; Tauri niet, dus een verborgen formulier op een Homebase-pagina.
pub async fn exchange_in_window(app: &AppHandle, code: &str, verifier: &str) -> bool {
    if main_window(app).is_none() {
        create_main(app, "/login");
    }
    // Het formulier moet vanaf Homebase zelf komen (de server weigert andere herkomst). Eerst daarheen als het venster
    // ergens anders staat, bijvoorbeeld op het scherm zonder verbinding.
    for i in 0..150 {
        if let Some(w) = main_window(app) {
            match w.url() {
                Ok(u) if is_home(&u) => break,
                _ if i == 0 => {
                    let _ = w.navigate(config().home.join("/login").unwrap());
                }
                _ => {}
            }
        }
        tokio::time::sleep(Duration::from_millis(100)).await;
    }
    let Some(w) = main_window(app) else { return false };
    let (tx, rx) = tokio::sync::oneshot::channel();
    *app.state::<AppState>().exchange_wait.lock().unwrap() = Some(tx);
    let js = format!(
        r#"(function () {{
  var f = document.createElement("form");
  f.method = "POST";
  f.action = {action};
  f.style.display = "none";
  [["code", {code}], ["verifier", {verifier}]].forEach(function (p) {{
    var i = document.createElement("input");
    i.type = "hidden"; i.name = p[0]; i.value = p[1];
    f.appendChild(i);
  }});
  document.documentElement.appendChild(f);
  f.submit();
}})();"#,
        action = serde_json::to_string(&format!("{}desktop/login/inwisselen", config().home_slash())).unwrap(),
        code = serde_json::to_string(code).unwrap(),
        verifier = serde_json::to_string(verifier).unwrap(),
    );
    if w.eval(js).is_err() {
        return false;
    }
    matches!(tokio::time::timeout(Duration::from_secs(30), rx).await, Ok(Ok(true)))
}

// --- Commando's voor window.homebaseDesktop (src/bridge.js) -----------------------------------------

/// Alleen vanuit Homebase zelf, niet vanuit een andere pagina die ooit in het venster terechtkomt.
fn from_home(webview: &tauri::Webview) -> bool {
    webview.url().map(|u| is_home(&u)).unwrap_or(false)
}

#[derive(Serialize)]
struct UpdateState {
    status: &'static str,
    version: String,
    message: &'static str,
}

#[tauri::command]
fn update_state(app: AppHandle) -> UpdateState {
    UpdateState {
        status: "none",
        version: app.package_info().version.to_string(),
        message: "Deze testversie (Rust) werkt zichzelf niet bij.",
    }
}

#[tauri::command]
async fn notifications_refresh(app: AppHandle, webview: tauri::Webview) {
    if from_home(&webview) {
        meldingen::refresh(&app).await;
    }
}

#[tauri::command]
fn open_window(app: AppHandle, webview: tauri::Webview, path: String) {
    if from_home(&webview) {
        open_extra_window(&app, &path);
    }
}

#[derive(Serialize)]
struct LoginResult {
    ok: bool,
    #[serde(skip_serializing_if = "Option::is_none")]
    message: Option<String>,
}

#[tauri::command]
async fn login_in_browser(app: AppHandle, webview: tauri::Webview) -> LoginResult {
    if !from_home(&webview) {
        return LoginResult { ok: false, message: None };
    }
    match login::start(app).await {
        Ok(()) => LoginResult { ok: true, message: None },
        Err(m) => LoginResult { ok: false, message: Some(m) },
    }
}

#[tauri::command]
fn start_drag(window: tauri::Window) {
    let _ = window.start_dragging();
}

#[tauri::command]
fn toggle_maximize(window: tauri::Window) {
    if window.is_maximized().unwrap_or(false) {
        let _ = window.unmaximize();
    } else {
        let _ = window.maximize();
    }
}

// --- Menu ------------------------------------------------------------------------------------------

fn item(app: &AppHandle, id: &str, label: &str, accel: Option<&str>) -> tauri::Result<MenuItem<Wry>> {
    MenuItem::with_id(app, id, label, true, accel)
}

fn app_menu(app: &AppHandle) -> tauri::Result<Menu<Wry>> {
    let version = app.package_info().version.to_string();
    let sep = || PredefinedMenuItem::separator(app);
    let menu = Menu::new(app)?;

    #[cfg(target_os = "macos")]
    {
        let about = AboutMetadata { name: Some("Homebase (Rust)".into()), version: Some(version.clone()), ..Default::default() };
        menu.append(&Submenu::with_items(
            app,
            "Homebase",
            true,
            &[
                &PredefinedMenuItem::about(app, Some("Over Homebase"), Some(about))?,
                &sep()?,
                &PredefinedMenuItem::hide(app, Some("Verberg Homebase"))?,
                &PredefinedMenuItem::hide_others(app, Some("Verberg andere"))?,
                &PredefinedMenuItem::show_all(app, Some("Toon alles"))?,
                &sep()?,
                &item(app, "stop", "Stop Homebase", Some("CmdOrCtrl+Q"))?,
            ],
        )?)?;
    }
    #[cfg(not(target_os = "macos"))]
    let _ = AboutMetadata::default();

    menu.append(&Submenu::with_items(
        app,
        "Bewerk",
        true,
        &[
            &PredefinedMenuItem::undo(app, Some("Herstel"))?,
            &PredefinedMenuItem::redo(app, Some("Opnieuw"))?,
            &sep()?,
            &PredefinedMenuItem::cut(app, Some("Knip"))?,
            &PredefinedMenuItem::copy(app, Some("Kopieer"))?,
            &PredefinedMenuItem::paste(app, Some("Plak"))?,
            &PredefinedMenuItem::select_all(app, Some("Alles selecteren"))?,
        ],
    )?)?;
    menu.append(&Submenu::with_items(
        app,
        "Ga",
        true,
        &[
            &item(app, "ga:/", "Werkplek", Some("CmdOrCtrl+Shift+H"))?,
            &item(app, "ga:/overzicht", "Overzicht", None)?,
            &item(app, "ga:/taken", "Mijn taken", None)?,
            &item(app, "nieuwe-pagina", "Nieuwe pagina", Some("CmdOrCtrl+Alt+N"))?,
            &sep()?,
            &item(app, "terug", "Terug", Some("CmdOrCtrl+["))?,
            &item(app, "vooruit", "Vooruit", Some("CmdOrCtrl+]"))?,
        ],
    )?)?;
    menu.append(&Submenu::with_items(
        app,
        "Weergave",
        true,
        &[
            &item(app, "herladen", "Herladen", Some("CmdOrCtrl+R"))?,
            &sep()?,
            &item(app, "zoom-reset", "Ware grootte", Some("CmdOrCtrl+0"))?,
            &item(app, "zoom-in", "Inzoomen", Some("CmdOrCtrl+="))?,
            &item(app, "zoom-uit", "Uitzoomen", Some("CmdOrCtrl+-"))?,
            &sep()?,
            &PredefinedMenuItem::fullscreen(app, Some("Volledig scherm"))?,
        ],
    )?)?;
    menu.append(&Submenu::with_items(
        app,
        "Venster",
        true,
        &[
            &PredefinedMenuItem::minimize(app, Some("Minimaliseer"))?,
            &PredefinedMenuItem::maximize(app, Some("Zoom"))?,
            &PredefinedMenuItem::close_window(app, Some("Sluiten"))?,
        ],
    )?)?;
    menu.append(&Submenu::with_items(
        app,
        "Help",
        true,
        &[
            &MenuItem::new(app, format!("Homebase {version} (Rust-testversie)"), false, None::<&str>)?,
            &item(app, "browser", "Homebase in de browser openen", None)?,
        ],
    )?)?;
    Ok(menu)
}

/// Het venster dat nu voor is (hoofdvenster of extra venster), voor Terug, Herladen en zoomen.
fn front_window(app: &AppHandle) -> Option<WebviewWindow> {
    app.webview_windows().into_values().find(|w| w.is_focused().unwrap_or(false)).or_else(|| main_window(app))
}

pub fn handle_menu(app: &AppHandle, id: &str) {
    if let Some(path) = id.strip_prefix("ga:") {
        return open_in_app(app, Some(path));
    }
    if let Some(rest) = id.strip_prefix("melding:") {
        let (mid, href) = rest.split_once('|').unwrap_or((rest, "/"));
        let (app2, mid) = (app.clone(), mid.to_string());
        tauri::async_runtime::spawn(async move { meldingen::mark_read(&app2, Some(vec![mid])).await });
        return open_in_app(app, Some(href));
    }
    let eval = |js: &str| {
        if let Some(w) = front_window(app) {
            let _ = w.eval(js);
        }
    };
    let zoom = |f: &dyn Fn(f64) -> f64| {
        let state = app.state::<AppState>();
        let mut z = state.zoom.lock().unwrap();
        *z = f(*z).clamp(0.5, 3.0);
        for w in app.webview_windows().values() {
            let _ = w.set_zoom(*z);
        }
    };
    match id {
        "nieuwe-pagina" => open_new_page(app),
        "zoeken" => open_search(app),
        "openen" => open_in_app(app, None),
        "alles-gelezen" => {
            let app = app.clone();
            tauri::async_runtime::spawn(async move { meldingen::mark_read(&app, None).await });
        }
        "terug" => eval("history.back()"),
        "vooruit" => eval("history.forward()"),
        "herladen" => eval("location.reload()"),
        "zoom-reset" => zoom(&|_| 1.0),
        "zoom-in" => zoom(&|z| z + 0.1),
        "zoom-uit" => zoom(&|z| z - 0.1),
        "browser" => {
            let url = main_window(app).and_then(|w| w.url().ok()).filter(is_in_app).unwrap_or_else(|| config().home.clone());
            open_external(app, url.as_str());
        }
        "stop" => {
            app.state::<AppState>().quitting.store(true, Ordering::SeqCst);
            app.exit(0);
        }
        _ => {}
    }
}

// --- Start -----------------------------------------------------------------------------------------

fn user_agent(version: &str) -> String {
    // De web-app herkent de app aan "HomebaseDesktop/<versie> (<platform>)" (versiemelding, geen downloadknop,
    // ruimte voor de vensterknoppen op macOS). "HomebaseRust" ervoor onderscheidt deze testversie in de logs.
    #[cfg(target_os = "macos")]
    let base = "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Safari/605.1.15";
    #[cfg(not(target_os = "macos"))]
    let base = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36 Edg/131.0.0.0";
    let platform = if cfg!(target_os = "macos") { "darwin" } else if cfg!(windows) { "win32" } else { "linux" };
    format!("{base} HomebaseRust HomebaseDesktop/{version} ({platform})")
}

pub fn run() {
    let context = tauri::generate_context!();
    let version = context.package_info().version.to_string();
    let home = std::env::var("HOMEBASE_URL").unwrap_or_else(|_| "https://homebase.dashboard-exit.com".into());
    let home = Url::parse(home.trim_end_matches('/')).expect("HOMEBASE_URL is geen geldig adres");
    let ua = user_agent(&version);
    let _ = CONFIG.set(Config { home_host: host_of(&home), home, user_agent: ua.clone() });

    let state = AppState {
        http: reqwest::Client::builder().user_agent(ua).timeout(Duration::from_secs(20)).build().expect("http"),
        feed: Mutex::new(Default::default()),
        busy: AtomicBool::new(false),
        again: AtomicBool::new(false),
        login: tokio::sync::Mutex::new(None),
        exchange_wait: Mutex::new(None),
        seen: Mutex::new(None),
        quitting: AtomicBool::new(false),
        extra: AtomicUsize::new(0),
        zoom: Mutex::new(1.0),
    };

    let app = tauri::Builder::default()
        // Eén exemplaar: nog een keer openen haalt het bestaande venster naar voren.
        .plugin(tauri_plugin_single_instance::init(|app, _args, _cwd| open_in_app(app, None)))
        .plugin(
            tauri_plugin_window_state::Builder::new()
                .with_state_flags(tauri_plugin_window_state::StateFlags::all() - tauri_plugin_window_state::StateFlags::VISIBLE)
                .with_denylist(&["extra-*"])
                .build(),
        )
        .plugin(tauri_plugin_notification::init())
        .plugin(tauri_plugin_opener::init())
        .manage(state)
        .invoke_handler(tauri::generate_handler![update_state, notifications_refresh, open_window, login_in_browser, start_drag, toggle_maximize])
        .menu(app_menu)
        .on_menu_event(|app, event| handle_menu(app, event.id().as_ref()))
        .setup(|app| {
            let handle = app.handle().clone();
            create_main(&handle, "/");
            if cfg!(any(target_os = "macos", windows)) {
                tray::create(&handle)?;
            }
            meldingen::start(handle);
            Ok(())
        })
        .on_window_event(|window, event| match event {
            // Sluiten verbergt het hoofdvenster, zodat meldingen blijven komen. Stoppen gaat via het menu of het icoon.
            WindowEvent::CloseRequested { api, .. } if window.label() == MAIN => {
                if !window.app_handle().state::<AppState>().quitting.load(Ordering::SeqCst) {
                    api.prevent_close();
                    let _ = window.hide();
                }
            }
            WindowEvent::Focused(true) if window.label() == MAIN => {
                let app = window.app_handle().clone();
                tauri::async_runtime::spawn(async move { meldingen::refresh(&app).await });
            }
            _ => {}
        })
        .build(context)
        .expect("Homebase kon niet starten");

    app.run(|app, event| match event {
        // macOS: op het Dock-icoon klikken haalt het venster terug.
        #[cfg(target_os = "macos")]
        RunEvent::Reopen { .. } => open_in_app(app, None),
        RunEvent::ExitRequested { .. } => app.state::<AppState>().quitting.store(true, Ordering::SeqCst),
        _ => {}
    });
}
