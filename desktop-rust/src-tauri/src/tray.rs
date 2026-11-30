//! Het icoon in de menubalk (macOS) of het systeemvak (Windows), zoals desktop/src/tray.ts: aantal ongelezen
//! meldingen, de laatste vijf ongelezen, snelkoppelingen, Homebase openen en Stop.

use tauri::menu::{Menu, MenuItem, PredefinedMenuItem};
use tauri::tray::{MouseButton, MouseButtonState, TrayIcon, TrayIconBuilder, TrayIconEvent};
use tauri::{AppHandle, Manager, Wry};

use crate::meldingen::FeedState;
use crate::AppState;

const TRAY_ID: &str = "homebase";
const IN_MENU: usize = 5;

pub fn create(app: &AppHandle) -> tauri::Result<TrayIcon> {
    #[cfg(target_os = "macos")]
    let icon = tauri::image::Image::from_bytes(include_bytes!("../../../desktop/resources/trayTemplate@2x.png"))?;
    #[cfg(not(target_os = "macos"))]
    let icon = tauri::image::Image::from_bytes(include_bytes!("../../../desktop/resources/tray-windows.png"))?;

    let tray = TrayIconBuilder::with_id(TRAY_ID)
        .icon(icon)
        .icon_as_template(cfg!(target_os = "macos"))
        .tooltip("Homebase")
        .menu(&build_menu(app)?)
        // Windows: klikken opent Homebase, rechtsklikken toont het menu. macOS: klikken toont het menu.
        .show_menu_on_left_click(cfg!(target_os = "macos"))
        .on_tray_icon_event(|tray, event| {
            if cfg!(not(target_os = "macos")) {
                if let TrayIconEvent::Click { button: MouseButton::Left, button_state: MouseButtonState::Up, .. } = event {
                    crate::open_in_app(tray.app_handle(), None);
                }
            }
        })
        .on_menu_event(|app, event| crate::handle_menu(app, event.id().as_ref()))
        .build(app)?;
    Ok(tray)
}

fn cut(s: &str, n: usize) -> String {
    if s.chars().count() > n {
        format!("{}…", s.chars().take(n - 1).collect::<String>())
    } else {
        s.to_string()
    }
}

fn build_menu(app: &AppHandle) -> tauri::Result<Menu<Wry>> {
    let state = app.state::<AppState>().feed.lock().unwrap().clone();
    let menu = Menu::new(app)?;
    match &state {
        FeedState::Uit => {
            menu.append(&MenuItem::new(app, "Niet ingelogd", false, None::<&str>)?)?;
            menu.append(&MenuItem::with_id(app, "ga:/", "Inloggen…", true, None::<&str>)?)?;
        }
        FeedState::Feed(feed) => {
            let label = match feed.unread {
                0 => "Geen ongelezen meldingen".to_string(),
                1 => "1 ongelezen melding".to_string(),
                n => format!("{n} ongelezen meldingen"),
            };
            menu.append(&MenuItem::new(app, label, false, None::<&str>)?)?;
            for m in feed.items.iter().filter(|m| !m.read).take(IN_MENU) {
                // id: melding:<id>|<href>
                let id = format!("melding:{}|{}", m.id, m.href.clone().unwrap_or_else(|| "/".into()));
                menu.append(&MenuItem::with_id(app, id, cut(&m.line, 60), true, None::<&str>)?)?;
            }
            if feed.unread > 0 {
                menu.append(&MenuItem::with_id(app, "alles-gelezen", "Alles gelezen", true, None::<&str>)?)?;
            }
        }
        FeedState::Onbekend => {
            menu.append(&MenuItem::new(app, "Meldingen ophalen…", false, None::<&str>)?)?;
        }
    }
    menu.append(&PredefinedMenuItem::separator(app)?)?;
    menu.append(&MenuItem::with_id(app, "ga:/overzicht", "Overzicht", true, None::<&str>)?)?;
    menu.append(&MenuItem::with_id(app, "ga:/taken", "Mijn taken", true, None::<&str>)?)?;
    menu.append(&MenuItem::with_id(app, "zoeken", "Zoeken…", true, None::<&str>)?)?;
    menu.append(&MenuItem::with_id(app, "nieuwe-pagina", "Nieuwe pagina", true, None::<&str>)?)?;
    menu.append(&PredefinedMenuItem::separator(app)?)?;
    menu.append(&MenuItem::with_id(app, "openen", "Homebase openen", true, None::<&str>)?)?;
    menu.append(&PredefinedMenuItem::separator(app)?)?;
    menu.append(&MenuItem::with_id(app, "stop", "Stop Homebase", true, None::<&str>)?)?;
    Ok(menu)
}

pub fn update(app: &AppHandle) {
    let Some(tray) = app.tray_by_id(TRAY_ID) else { return };
    let unread = app.state::<AppState>().feed.lock().unwrap().unread();
    #[cfg(target_os = "macos")]
    let _ = tray.set_title(if unread > 99 { Some("99+".to_string()) } else if unread > 0 { Some(unread.to_string()) } else { None });
    let tip = if unread > 0 {
        format!("Homebase: {unread} ongelezen {}", if unread == 1 { "melding" } else { "meldingen" })
    } else {
        "Homebase".to_string()
    };
    let _ = tray.set_tooltip(Some(tip));
    if let Ok(menu) = build_menu(app) {
        let _ = tray.set_menu(Some(menu));
    }
}
