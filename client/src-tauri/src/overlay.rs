// Oyun içi sesli sohbet katmanı: ayrı, saydam, her zaman üstte ve tıklamaları geçiren bir pencere.
// Oyuna DLL enjekte edilmez veya kanca takılmaz; anti-cheat yazılımları için sıradan bir üst pencere.
// Özel tam ekran (exclusive fullscreen) oyunlarda Windows üst pencereleri göstermez; kenarlıksız mod gerekir.
use tauri::{AppHandle, Emitter, Manager, WebviewUrl, WebviewWindowBuilder};

const LABEL: &str = "overlay";

#[tauri::command]
pub async fn overlay_open(app: AppHandle, position: String, width: f64, height: f64) -> Result<(), String> {
    if let Some(window) = app.get_webview_window(LABEL) {
        let _ = window.close();
    }
    let width = width.clamp(120.0, 600.0);
    let height = height.clamp(80.0, 1000.0);
    let (mut x, mut y) = (16.0, 64.0);
    if let Some(monitor) = app.primary_monitor().ok().flatten() {
        let scale = monitor.scale_factor();
        let origin = monitor.position().to_logical::<f64>(scale);
        let size = monitor.size().to_logical::<f64>(scale);
        x = origin.x + 16.0;
        y = match position.as_str() {
            "middle-left" => origin.y + (size.height - height) / 2.0,
            "bottom-left" => origin.y + size.height - height - 64.0,
            _ => origin.y + 64.0,
        };
    }
    // focused(false) + baştan görünür: pencere açılırken oyundan odak çalınmaz (SW_SHOWNOACTIVATE)
    let window = WebviewWindowBuilder::new(&app, LABEL, WebviewUrl::App("overlay.html".into()))
        .title("Duckie")
        .transparent(true)
        .decorations(false)
        .shadow(false)
        .always_on_top(true)
        .skip_taskbar(true)
        .resizable(false)
        .focused(false)
        .inner_size(width, height)
        .position(x, y)
        .build()
        .map_err(|error| error.to_string())?;
    window.set_ignore_cursor_events(true).map_err(|error| error.to_string())?;
    Ok(())
}

#[tauri::command]
pub async fn overlay_close(app: AppHandle) {
    if let Some(window) = app.get_webview_window(LABEL) {
        let _ = window.close();
    }
}

// Oyun odaktayken de çalışan kısayol; basılınca ana pencereye "overlay:toggle" gider.
#[tauri::command]
pub fn overlay_set_hotkey(app: AppHandle, accelerator: String) -> Result<(), String> {
    use tauri_plugin_global_shortcut::{GlobalShortcutExt, ShortcutState};
    let shortcuts = app.global_shortcut();
    shortcuts.unregister_all().map_err(|error| error.to_string())?;
    if accelerator.trim().is_empty() {
        return Ok(());
    }
    shortcuts
        .on_shortcut(accelerator.trim(), |app, _shortcut, event| {
            if event.state() == ShortcutState::Pressed {
                let _ = app.emit_to("main", "overlay:toggle", ());
            }
        })
        .map_err(|error| error.to_string())
}

// Ana pencere kapanınca katman açık kalıp uygulamayı ayakta tutmasın
pub fn close_with_main(app: &AppHandle) {
    if let Some(window) = app.get_webview_window(LABEL) {
        let _ = window.close();
    }
}
