// Oyun içi sesli sohbet katmanı: ayrı, saydam, her zaman üstte ve tıklamaları geçiren bir pencere.
// Oyuna DLL enjekte edilmez veya kanca takılmaz; anti-cheat yazılımları için sıradan bir üst pencere.
// Özel tam ekran (exclusive fullscreen) oyunlarda Windows üst pencereleri göstermez; kenarlıksız mod gerekir.
//
// Durum burada (yerel katmanda) tutulur: ana pencere değişiklikleri `overlay_update` ile iter,
// katman penceresi açılışta `overlay_get_state` ile çeker ve "overlay:state" olayıyla güncellenir.
// Böylece ana pencere simge durumundayken veya gizliyken de katman çalışır; görünürlük, konum,
// en üstte kalma ve kısayol tamamen buradan yönetilir (overlay/native.rs).
use serde::{Deserialize, Serialize};
use std::sync::Mutex;
use tauri::{AppHandle, Emitter, Manager, WebviewUrl, WebviewWindowBuilder};

#[cfg(windows)]
mod native;

pub const LABEL: &str = "overlay";

#[derive(Clone, Serialize, Deserialize, PartialEq)]
#[serde(rename_all = "camelCase", default)]
pub struct Prefs {
    pub enabled: bool,
    /// "top-left" | "middle-left" | "bottom-left" | "top-right" | "middle-right" | "bottom-right"
    pub position: String,
    /// "sm" | "md" | "lg"
    pub size: String,
    pub opacity: f64,
    pub speakers_only: bool,
    pub show_icons: bool,
    /// "auto" (oyunun ekranı) | "primary"
    pub monitor: String,
    pub debug: bool,
}

impl Default for Prefs {
    fn default() -> Self {
        Self {
            enabled: false,
            position: "top-left".into(),
            size: "md".into(),
            opacity: 0.9,
            speakers_only: false,
            show_icons: true,
            monitor: "auto".into(),
            debug: false,
        }
    }
}

#[derive(Clone, Serialize, Deserialize, Default, PartialEq)]
#[serde(rename_all = "camelCase", default)]
pub struct Member {
    pub id: String,
    pub name: String,
    pub avatar: String,
    pub color: String,
    pub speaking: bool,
    pub muted: bool,
    pub deafened: bool,
}

#[derive(Default)]
pub struct Inner {
    pub prefs: Prefs,
    pub members: Vec<Member>,
    pub in_voice: bool,
    /// Kısayolla elle açıldı/kapandı; sesten çıkınca sıfırlanır
    pub forced: Option<bool>,
    /// Bilinen bir oyun süreci çalışıyor (scan_game_activity)
    pub game: bool,
    /// Ön plandaki pencere bulunduğu ekranı tamamen kaplıyor (kenarlıksız tam ekran)
    pub fullscreen: bool,
    /// Son ön plan değişiminde özel tam ekran (D3D) algılandı
    pub exclusive: bool,
    pub shown: bool,
    /// Katmanın yerleşeceği ekran (HMONITOR); 0 = birincil
    pub game_monitor: isize,
    pub updates: u64,
}

#[derive(Default)]
pub struct OverlayStore(pub Mutex<Inner>);

/// Kilit zehirlense bile durumu okumaya devam et: katman ana uygulamayı düşürmemeli
pub fn lock(app: &AppHandle) -> std::sync::MutexGuard<'_, Inner> {
    app.state::<OverlayStore>().inner().0.lock().unwrap_or_else(|poisoned| poisoned.into_inner())
}

/// Logical (CSS) piksel: genişlik ve 12 satırlık yükseklik
pub fn window_size(size: &str) -> (f64, f64) {
    match size {
        "sm" => (220.0, 12.0 * 38.0 + 12.0),
        "lg" => (320.0, 12.0 * 56.0 + 12.0),
        _ => (260.0, 12.0 * 46.0 + 12.0),
    }
}

fn view(inner: &Inner) -> serde_json::Value {
    serde_json::json!({
        "prefs": inner.prefs,
        "members": inner.members,
        "visible": inner.shown,
        "inVoice": inner.in_voice,
        "exclusive": inner.exclusive,
    })
}

fn push(app: &AppHandle) {
    let payload = view(&lock(app));
    let _ = app.emit_to(LABEL, "overlay:state", payload);
}

// Pencere oluşturma/kapama/gösterme sırayla yapılsın (aynı anda iki pencere açılmasın)
static RECONCILE: Mutex<()> = Mutex::new(());

/// İstenen durumu pencereye uygular. `may_create` yalnızca ana iş parçacığı DIŞINDAN true olabilir:
/// pencere kurulumu ana olay döngüsünü bekler.
pub fn reconcile(app: &AppHandle, may_create: bool) {
    let _guard = RECONCILE.lock().unwrap_or_else(|poisoned| poisoned.into_inner());
    let (alive, visible) = {
        let inner = lock(app);
        let alive = inner.prefs.enabled && inner.in_voice;
        (alive, alive && inner.forced.unwrap_or(inner.game || inner.fullscreen))
    };
    let window = app.get_webview_window(LABEL);
    if !alive {
        if let Some(window) = window {
            debug_log(app, "close");
            let _ = window.destroy();
        }
        #[cfg(windows)]
        native::forget();
        lock(app).shown = false;
        return;
    }
    if window.is_none() {
        if !may_create {
            return;
        }
        if let Err(error) = create(app) {
            debug_log(app, &format!("create failed: {error}"));
            return;
        }
    }
    let was = std::mem::replace(&mut lock(app).shown, visible);
    #[cfg(windows)]
    native::apply(app, visible, was != visible);
    if was != visible {
        debug_log(app, if visible { "show" } else { "hide" });
        push(app);
    }
}

fn create(app: &AppHandle) -> tauri::Result<()> {
    // WebView2: aynı veri klasörünü paylaşan pencereler aynı tarayıcı argümanlarıyla açılmalı
    let args = app.config().app.windows.iter()
        .find(|window| window.label == "main")
        .and_then(|window| window.additional_browser_args.clone());
    let (width, height) = window_size(&lock(app).prefs.size);
    let mut builder = WebviewWindowBuilder::new(app, LABEL, WebviewUrl::App("overlay.html".into()))
        .title("Duckie")
        .transparent(true)
        .decorations(false)
        .shadow(false)
        .always_on_top(true)
        .skip_taskbar(true)
        .resizable(false)
        .focused(false)
        .focusable(false)
        // Gizli kurulur; yerleştirildikten sonra odak çalmadan (SW_SHOWNOACTIVATE) gösterilir
        .visible(false)
        .inner_size(width, height);
    if let Some(args) = args.as_deref() {
        builder = builder.additional_browser_args(args);
    }
    let window = builder.build()?;
    window.set_ignore_cursor_events(true)?;
    #[cfg(windows)]
    native::attach(app, &window)?;
    let handle = app.clone();
    window.on_window_event(move |event| {
        if let tauri::WindowEvent::ScaleFactorChanged { scale_factor, .. } = event {
            debug_log(&handle, &format!("dpi changed scale={scale_factor}"));
            schedule(&handle);
        }
    });
    debug_log(app, &format!("create {width}x{height} args={}", args.unwrap_or_default()));
    Ok(())
}

/// Ana iş parçacığından (olay işleyicileri, kısayol) güvenle yeniden uygulamak için
pub fn schedule(app: &AppHandle) {
    let app = app.clone();
    std::thread::spawn(move || reconcile(&app, false));
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Update {
    in_voice: bool,
    members: Vec<Member>,
    prefs: Prefs,
}

/// Ana pencere: ses kanalı durumu veya ayarlar değişince çağırır (yalnızca değişiklikte)
#[tauri::command]
pub async fn overlay_update(app: AppHandle, mut update: Update) {
    update.members.truncate(12);
    update.prefs.opacity = if update.prefs.opacity.is_finite() { update.prefs.opacity.clamp(0.2, 1.0) } else { 0.9 };
    let (started, count) = {
        let mut inner = lock(&app);
        let was_alive = inner.prefs.enabled && inner.in_voice;
        if !update.in_voice {
            inner.forced = None;
        }
        inner.in_voice = update.in_voice;
        inner.members = update.members;
        inner.prefs = update.prefs;
        inner.updates += 1;
        DEBUG.store(inner.prefs.debug, std::sync::atomic::Ordering::Relaxed);
        (!was_alive && inner.prefs.enabled && inner.in_voice, inner.updates)
    };
    {
        let inner = lock(&app);
        debug_log(&app, &format!("update #{count} inVoice={} members={} speaking={} prefs={}", inner.in_voice, inner.members.len(),
            inner.members.iter().filter(|member| member.speaking).count(), serde_json::to_string(&inner.prefs).unwrap_or_default()));
    }
    #[cfg(windows)]
    if started {
        native::refresh(&app);
    }
    #[cfg(not(windows))]
    let _ = started;
    reconcile(&app, true);
    push(&app);
}

/// Katman penceresi açılışta tam durumu buradan çeker; Ayarlar ekranı da özel tam ekran ipucu için okur
#[tauri::command]
pub async fn overlay_get_state(app: AppHandle) -> serde_json::Value {
    view(&lock(&app))
}

// Oyun odaktayken de çalışan kısayol; görünürlüğü doğrudan burada değiştirir (ana pencere uykudayken de)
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
            if event.state() != ShortcutState::Pressed {
                return;
            }
            {
                let mut inner = lock(app);
                if !(inner.prefs.enabled && inner.in_voice) {
                    return;
                }
                inner.forced = Some(!inner.shown);
            }
            debug_log(app, "hotkey toggle");
            schedule(app);
        })
        .map_err(|error| error.to_string())
}

// Ana pencere kapanınca katman açık kalıp uygulamayı ayakta tutmasın
pub fn close_with_main(app: &AppHandle) {
    if let Some(window) = app.get_webview_window(LABEL) {
        let _ = window.destroy();
    }
}

// ---- Tanılama günlüğü: localStorage "duckie:debug-overlay" = "1" veya DUCKIE_DEBUG_OVERLAY ortam değişkeni ----
static DEBUG: std::sync::atomic::AtomicBool = std::sync::atomic::AtomicBool::new(false);
static LOG_PATH: std::sync::OnceLock<Option<std::path::PathBuf>> = std::sync::OnceLock::new();

pub fn debug_log(app: &AppHandle, message: &str) {
    use std::io::Write;
    if !DEBUG.load(std::sync::atomic::Ordering::Relaxed) && std::env::var_os("DUCKIE_DEBUG_OVERLAY").is_none() {
        return;
    }
    let Some(path) = LOG_PATH.get_or_init(|| app.path().app_data_dir().ok().map(|dir| {
        let _ = std::fs::create_dir_all(&dir);
        dir.join("overlay-debug.log")
    })) else { return };
    // 1 MB'ı geçince eskisini .old yap: kullanıcı dosyayı kolayca gönderebilsin
    if std::fs::metadata(path).is_ok_and(|metadata| metadata.len() > 1_000_000) {
        let _ = std::fs::rename(path, path.with_extension("log.old"));
    }
    let millis = std::time::SystemTime::now().duration_since(std::time::UNIX_EPOCH).map(|time| time.as_millis()).unwrap_or(0);
    if let Ok(mut file) = std::fs::OpenOptions::new().create(true).append(true).open(path) {
        let _ = writeln!(file, "{millis} {message}");
    }
}
