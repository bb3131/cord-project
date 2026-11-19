// Katmanın Win32 tarafı: pencere stilleri, en üstte kalma, ekran/DPI seçimi ve ön plan izleme.
// Yalnızca sistemin genel olaylarını dinler (SetWinEventHook, WINEVENT_OUTOFCONTEXT): oyun sürecine
// hiçbir şey enjekte edilmez, oyunun penceresine mesaj gönderilmez. Sürekli yoklama yoktur.
use super::{debug_log, lock, reconcile, window_size};
use std::sync::atomic::{AtomicBool, AtomicIsize, Ordering};
use std::sync::{Mutex, OnceLock};
use std::time::{Duration, Instant};
use tauri::AppHandle;
use windows::core::w;
use windows::Win32::Foundation::{HWND, LPARAM, LRESULT, POINT, RECT, WPARAM};
use windows::Win32::Graphics::Gdi::{GetMonitorInfoW, MonitorFromPoint, MonitorFromWindow, HMONITOR, MONITORINFO, MONITOR_DEFAULTTONEAREST, MONITOR_DEFAULTTOPRIMARY};
use windows::Win32::UI::WindowsAndMessaging::{
    CreateWindowExW, DefWindowProcW, DispatchMessageW, GetClassNameW, GetForegroundWindow, GetMessageW, GetWindowLongPtrW,
    GetWindowRect, GetWindowThreadProcessId, RegisterClassW, SetWindowLongPtrW, SetWindowPos, ShowWindowAsync, TranslateMessage,
    GWL_EXSTYLE, HWND_TOPMOST, MSG, SWP_ASYNCWINDOWPOS, SWP_FRAMECHANGED, SWP_NOACTIVATE, SWP_NOMOVE, SWP_NOOWNERZORDER, SWP_NOSIZE,
    SW_HIDE, SW_SHOWNOACTIVATE, WINDOW_EX_STYLE, WINDOW_STYLE, WM_DISPLAYCHANGE, WM_DPICHANGED, WNDCLASSW, WS_EX_APPWINDOW,
    WS_EX_LAYERED, WS_EX_NOACTIVATE, WS_EX_TOOLWINDOW, WS_EX_TOPMOST, WS_EX_TRANSPARENT,
};

const EVENT_SYSTEM_FOREGROUND: u32 = 0x0003;
const WINEVENT_OUTOFCONTEXT: u32 = 0x0000;
const WINEVENT_SKIPOWNPROCESS: u32 = 0x0002;
const QUNS_RUNNING_D3D_FULL_SCREEN: i32 = 3;
const MDT_EFFECTIVE_DPI: i32 = 0;

type WinEventProc = unsafe extern "system" fn(isize, u32, HWND, i32, i32, u32, u32);

#[link(name = "user32")]
extern "system" {
    fn SetWinEventHook(min: u32, max: u32, module: isize, callback: WinEventProc, process: u32, thread: u32, flags: u32) -> isize;
}
#[link(name = "shell32")]
extern "system" {
    fn SHQueryUserNotificationState(state: *mut i32) -> i32;
}
#[link(name = "shcore")]
extern "system" {
    fn GetDpiForMonitor(monitor: HMONITOR, kind: i32, dpi_x: *mut u32, dpi_y: *mut u32) -> i32;
}

// HWND iş parçacıkları arasında taşınamadığı için sayı olarak saklanır; 0 = katman yok
static OVERLAY: AtomicIsize = AtomicIsize::new(0);
static APP: OnceLock<AppHandle> = OnceLock::new();

fn hwnd(value: isize) -> HWND {
    HWND(value as _)
}

pub fn attach(app: &AppHandle, window: &tauri::WebviewWindow) -> tauri::Result<()> {
    let handle = window.hwnd()?.0 as isize;
    unsafe {
        // Hiç etkinleşmesin, görev çubuğunda/Alt+Tab'da görünmesin, tıklamalar oyuna geçsin
        let wanted = (WS_EX_TOPMOST | WS_EX_TRANSPARENT | WS_EX_LAYERED | WS_EX_NOACTIVATE | WS_EX_TOOLWINDOW).0 as isize;
        let style = (GetWindowLongPtrW(hwnd(handle), GWL_EXSTYLE) | wanted) & !(WS_EX_APPWINDOW.0 as isize);
        SetWindowLongPtrW(hwnd(handle), GWL_EXSTYLE, style);
        let _ = SetWindowPos(hwnd(handle), Some(HWND_TOPMOST), 0, 0, 0, 0, SWP_NOMOVE | SWP_NOSIZE | SWP_NOACTIVATE | SWP_FRAMECHANGED);
    }
    OVERLAY.store(handle, Ordering::SeqCst);
    start_watcher(app);
    Ok(())
}

pub fn forget() {
    OVERLAY.store(0, Ordering::SeqCst);
}

pub fn apply(app: &AppHandle, visible: bool, changed: bool) {
    let handle = OVERLAY.load(Ordering::SeqCst);
    if handle == 0 {
        return;
    }
    if visible {
        place(app, handle);
    }
    if changed {
        unsafe {
            let _ = ShowWindowAsync(hwnd(handle), if visible { SW_SHOWNOACTIVATE } else { SW_HIDE });
        }
    }
}

fn monitor_rect(monitor: HMONITOR) -> Option<RECT> {
    let mut info = MONITORINFO { cbSize: std::mem::size_of::<MONITORINFO>() as u32, ..Default::default() };
    unsafe { GetMonitorInfoW(monitor, &mut info) }.as_bool().then_some(info.rcMonitor)
}

/// Seçilen ekranın köşesine yerleştirir ve en üste alır (HWND_TOPMOST, etkinleştirmeden)
fn place(app: &AppHandle, handle: isize) {
    let (prefs, game_monitor) = {
        let inner = lock(app);
        (inner.prefs.clone(), inner.game_monitor)
    };
    let primary = unsafe { MonitorFromPoint(POINT::default(), MONITOR_DEFAULTTOPRIMARY) };
    let chosen = if prefs.monitor == "primary" || game_monitor == 0 { primary } else { HMONITOR(game_monitor as _) };
    // Ekran çıkarıldıysa birincile dön
    let (monitor, rect) = match monitor_rect(chosen) {
        Some(rect) => (chosen, rect),
        None => (primary, monitor_rect(primary).unwrap_or_default()),
    };
    let (mut dpi_x, mut dpi_y) = (96u32, 96u32);
    let scale = if unsafe { GetDpiForMonitor(monitor, MDT_EFFECTIVE_DPI, &mut dpi_x, &mut dpi_y) } == 0 { f64::from(dpi_x) / 96.0 } else { 1.0 };
    let (width, height) = window_size(&prefs.size);
    let margin_x = (16.0 * scale).round() as i32;
    let margin_y = (48.0 * scale).round() as i32;
    let width = ((width * scale).round() as i32).min(rect.right - rect.left - 2 * margin_x).max(1);
    let height = ((height * scale).round() as i32).min(rect.bottom - rect.top - 2 * margin_y).max(1);
    let (vertical, horizontal) = prefs.position.split_once('-').unwrap_or(("top", "left"));
    let x = if horizontal == "right" { rect.right - width - margin_x } else { rect.left + margin_x };
    let y = match vertical {
        "middle" => rect.top + (rect.bottom - rect.top - height) / 2,
        "bottom" => rect.bottom - height - margin_y,
        _ => rect.top + margin_y,
    };
    unsafe {
        let _ = SetWindowPos(hwnd(handle), Some(HWND_TOPMOST), x, y, width, height, SWP_NOACTIVATE | SWP_NOOWNERZORDER | SWP_ASYNCWINDOWPOS);
    }
    debug_log(app, &format!("place+topmost monitor={:#x} monitorRect={},{},{},{} scale={scale} at {x},{y} size {width}x{height} position={}",
        monitor.0 as isize, rect.left, rect.top, rect.right, rect.bottom, prefs.position));
}

/// Ses kanalına girilince o anki ön plan penceresini ve oyun durumunu bir kez değerlendir
pub fn refresh(app: &AppHandle) {
    foreground(app, unsafe { GetForegroundWindow() });
}

fn foreground(app: &AppHandle, window: HWND) {
    let mut pid = 0u32;
    let mut class = [0u16; 64];
    let mut state = 0i32;
    let (length, exclusive) = unsafe {
        GetWindowThreadProcessId(window, Some(&mut pid as *mut u32));
        let length = GetClassNameW(window, &mut class).max(0) as usize;
        (length, SHQueryUserNotificationState(&mut state) == 0 && state == QUNS_RUNNING_D3D_FULL_SCREEN)
    };
    let class = String::from_utf16_lossy(&class[..length]);
    // Masaüstü, görev çubuğu, Alt+Tab ve Duckie'nin kendi pencereleri durumu değiştirmez
    let transient = matches!(class.as_str(), "Progman" | "WorkerW" | "Shell_TrayWnd" | "Shell_SecondaryTrayWnd" | "MultitaskingViewFrame" | "XamlExplorerHostIslandWindow" | "ForegroundStaging");
    if window.0 as isize == 0 || pid == std::process::id() || transient {
        debug_log(app, &format!("foreground hwnd={:#x} class={class} ignored", window.0 as isize));
        return;
    }
    let monitor = unsafe { MonitorFromWindow(window, MONITOR_DEFAULTTONEAREST) };
    let mut rect = RECT::default();
    let fullscreen = unsafe { GetWindowRect(window, &mut rect) }.is_ok()
        && monitor_rect(monitor).is_some_and(|screen| rect.left <= screen.left && rect.top <= screen.top && rect.right >= screen.right && rect.bottom >= screen.bottom);
    {
        let mut inner = lock(app);
        inner.fullscreen = fullscreen;
        inner.exclusive = exclusive;
        inner.game_monitor = monitor.0 as isize;
    }
    debug_log(app, &format!("foreground hwnd={:#x} class={class} monitor={:#x} fullscreen={fullscreen} exclusiveD3D={exclusive}", window.0 as isize, monitor.0 as isize));
    scan_game(app);
}

/// Bilinen oyun süreçlerini (lib.rs scan_game_activity) arka planda tarar; en çok 5 sn'de bir
fn scan_game(app: &AppHandle) {
    static RUNNING: AtomicBool = AtomicBool::new(false);
    static LAST: Mutex<Option<Instant>> = Mutex::new(None);
    if RUNNING.swap(true, Ordering::SeqCst) {
        return;
    }
    let app = app.clone();
    std::thread::spawn(move || {
        let wait = LAST.lock().ok().and_then(|last| *last).map(|last| Duration::from_secs(5).saturating_sub(last.elapsed())).unwrap_or_default();
        std::thread::sleep(wait);
        let game = crate::scan_game_activity().is_some();
        if let Ok(mut last) = LAST.lock() {
            *last = Some(Instant::now());
        }
        RUNNING.store(false, Ordering::SeqCst);
        let changed = std::mem::replace(&mut lock(&app).game, game) != game;
        if changed {
            debug_log(&app, &format!("game running={game}"));
            reconcile(&app, false);
        }
    });
}

unsafe extern "system" fn on_foreground(_hook: isize, _event: u32, window: HWND, object: i32, _child: i32, _thread: u32, _time: u32) {
    // Yalnızca pencere nesnesi (OBJID_WINDOW) ve katman varken
    if object != 0 || OVERLAY.load(Ordering::SeqCst) == 0 {
        return;
    }
    if let Some(app) = APP.get() {
        foreground(app, window);
        // Oyun etkinleşince kendini en üste almış olabilir: katmanı yeniden en üste al
        reconcile(app, false);
    }
}

unsafe extern "system" fn on_message(window: HWND, message: u32, wparam: WPARAM, lparam: LPARAM) -> LRESULT {
    if (message == WM_DISPLAYCHANGE || message == WM_DPICHANGED) && OVERLAY.load(Ordering::SeqCst) != 0 {
        if let Some(app) = APP.get() {
            debug_log(app, &format!("display change message={message:#x}"));
            reconcile(app, false);
        }
    }
    DefWindowProcW(window, message, wparam, lparam)
}

/// Ayrı bir iş parçacığında ön plan kancası ve ekran değişikliği için gizli pencere; ileti döngüsüyle bekler
fn start_watcher(app: &AppHandle) {
    static STARTED: AtomicBool = AtomicBool::new(false);
    let _ = APP.set(app.clone());
    if STARTED.swap(true, Ordering::SeqCst) {
        return;
    }
    let _ = std::thread::Builder::new().name("duckie-overlay-watch".into()).spawn(|| unsafe {
        let hook = SetWinEventHook(EVENT_SYSTEM_FOREGROUND, EVENT_SYSTEM_FOREGROUND, 0, on_foreground, 0, 0, WINEVENT_OUTOFCONTEXT | WINEVENT_SKIPOWNPROCESS);
        let class = w!("DuckieOverlayWatch");
        let window_class = WNDCLASSW { lpfnWndProc: Some(on_message), lpszClassName: class, ..Default::default() };
        let _ = RegisterClassW(&window_class);
        // Görünmez üst düzey pencere: WM_DISPLAYCHANGE yayınlarını alır
        let watcher = CreateWindowExW(WINDOW_EX_STYLE(0), class, w!(""), WINDOW_STYLE(0), 0, 0, 0, 0, None, None, None, None);
        if let Some(app) = APP.get() {
            debug_log(app, &format!("watcher started hook={hook:#x} window={}", watcher.is_ok()));
        }
        let mut message = MSG::default();
        while GetMessageW(&mut message, None, 0, 0).0 > 0 {
            let _ = TranslateMessage(&message);
            let _ = DispatchMessageW(&message);
        }
    });
}
