// Duckie'nin kendi ekran paylaşımı (Windows).
//
// WebView2'nin yerleşik kaynak seçicisi ve "… ekranınızı paylaşıyor" çubuğu
// değiştirilemediği için ekran/pencere yakalama burada, Windows GDI ile yapılır:
//   * list_capture_sources: ekranları ve açık pencereleri küçük önizlemeleriyle listeler
//   * start_screen_capture: seçilen kaynağı JPEG kareler olarak Tauri kanalına akıtır;
//     istenirse sistem sesini (WASAPI loopback) ayrı bir kanaldan PCM olarak gönderir
//   * stop_screen_capture: akışı durdurur
//   * set_screen_capture_limits: işlemci zorlanınca yakalama kare hızını / yüksekliğini düşürür
// Kareler WebView2 paylaşılan belleğiyle NV12 olarak gider (wgc_capture.rs); eski çalışma zamanında
// JPEG kanalına düşülür. Arayüz kareleri VideoFrame olarak WebRTC'ye verir.

use serde::Serialize;
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::{Arc, Mutex};
use std::thread::JoinHandle;
use std::time::{Duration, Instant};
use tauri::ipc::{Channel, InvokeResponseBody};

#[derive(Serialize, Clone)]
#[serde(rename_all = "camelCase")]
pub struct CaptureSource {
    pub id: String,
    pub kind: String,
    pub name: String,
    pub width: i32,
    pub height: i32,
    pub thumbnail: Option<String>,
}

struct CaptureSession {
    stop: Arc<AtomicBool>,
    threads: Vec<JoinHandle<()>>,
}

static SESSION: Mutex<Option<CaptureSession>> = Mutex::new(None);

fn stop_session() {
    let session = SESSION.lock().ok().and_then(|mut slot| slot.take());
    if let Some(session) = session {
        session.stop.store(true, Ordering::SeqCst);
        for thread in session.threads {
            let _ = thread.join();
        }
    }
}

// İş parçacıkları join edilirken arayüz iş parçacığı beklemesin
#[tauri::command]
pub async fn stop_screen_capture() {
    let _ = tauri::async_runtime::spawn_blocking(stop_session).await;
}

// Yayıncının işlemcisi zorlanınca (WebRTC qualityLimitationReason = cpu) arayüz yakalamayı hafifletir.
// 0 veya boş = sınır yok. Seçilen kaliteyi hiçbir zaman aşmaz.
#[tauri::command]
pub fn set_screen_capture_limits(fps: Option<u32>, max_height: Option<u32>) {
    #[cfg(windows)]
    crate::wgc_capture::set_limits(fps.unwrap_or(0), max_height.unwrap_or(0));
    #[cfg(not(windows))]
    let _ = (fps, max_height);
}

// Sayfa yeniden yüklenince (lib.rs on_page_load) açık oturumu kapatır
pub fn stop_all() {
    stop_session();
}

// Yalnızca sistem sesi (Duckie hariç). Görüntü WebView2'nin donanım hızlandırmalı ekran
// paylaşımından (getDisplayMedia) alınırken ses buradan gelir; durdurmak için stop_screen_capture.
#[tauri::command]
pub async fn start_system_audio(webview: tauri::Webview, on_audio: Channel<InvokeResponseBody>) -> Result<(), String> {
    stop_session();
    #[cfg(windows)]
    {
        let browser_pid = browser_process_id(&webview);
        let stop = Arc::new(AtomicBool::new(false));
        let audio_stop = stop.clone();
        let thread = std::thread::spawn(move || {
            if let Err(error) = run_loopback(audio_stop, on_audio.clone(), browser_pid, None) {
                let _ = on_audio.send(InvokeResponseBody::Json(format!("{{\"error\":{}}}", serde_json::Value::String(error))));
            }
        });
        if let Ok(mut slot) = SESSION.lock() {
            *slot = Some(CaptureSession { stop, threads: vec![thread] });
        }
        Ok(())
    }
    #[cfg(not(windows))]
    {
        let _ = (webview, on_audio);
        Err("Sistem sesi yalnızca Windows'ta yakalanabiliyor.".into())
    }
}

#[cfg(windows)]
mod win {
    use std::ffi::c_void;

    pub type Handle = isize;

    #[repr(C)]
    #[derive(Clone, Copy, Default)]
    pub struct Rect {
        pub left: i32,
        pub top: i32,
        pub right: i32,
        pub bottom: i32,
    }

    #[repr(C)]
    #[derive(Clone, Copy, Default)]
    pub struct Point {
        pub x: i32,
        pub y: i32,
    }

    #[repr(C)]
    pub struct MonitorInfoEx {
        pub cb_size: u32,
        pub rc_monitor: Rect,
        pub rc_work: Rect,
        pub flags: u32,
        pub device: [u16; 32],
    }

    #[repr(C)]
    pub struct BitmapInfoHeader {
        pub size: u32,
        pub width: i32,
        pub height: i32,
        pub planes: u16,
        pub bit_count: u16,
        pub compression: u32,
        pub size_image: u32,
        pub x_pels_per_meter: i32,
        pub y_pels_per_meter: i32,
        pub clr_used: u32,
        pub clr_important: u32,
    }

    #[repr(C)]
    pub struct BitmapInfo {
        pub header: BitmapInfoHeader,
        pub colors: [u32; 1],
    }

    #[repr(C)]
    pub struct CursorInfo {
        pub cb_size: u32,
        pub flags: u32,
        pub cursor: Handle,
        pub position: Point,
    }

    #[repr(C)]
    pub struct IconInfo {
        pub icon: i32,
        pub x_hotspot: u32,
        pub y_hotspot: u32,
        pub mask: Handle,
        pub color: Handle,
    }

    pub const SRCCOPY: u32 = 0x00CC_0020;
    pub const CAPTUREBLT: u32 = 0x4000_0000;
    pub const HALFTONE: i32 = 4;
    pub const DIB_RGB_COLORS: u32 = 0;
    pub const PW_RENDERFULLCONTENT: u32 = 2;
    pub const GWL_EXSTYLE: i32 = -20;
    pub const WS_EX_TOOLWINDOW: isize = 0x80;
    pub const WS_EX_NOACTIVATE: isize = 0x0800_0000;
    pub const CURSOR_SHOWING: u32 = 1;
    pub const DI_NORMAL: u32 = 3;
    pub const DWMWA_EXTENDED_FRAME_BOUNDS: u32 = 9;
    pub const DWMWA_CLOAKED: u32 = 14;
    pub const GA_ROOTOWNER: u32 = 3;

    pub type EnumWindowsProc = unsafe extern "system" fn(Handle, isize) -> i32;
    pub type MonitorEnumProc = unsafe extern "system" fn(Handle, Handle, *mut Rect, isize) -> i32;

    #[link(name = "user32")]
    extern "system" {
        pub fn EnumWindows(callback: EnumWindowsProc, lparam: isize) -> i32;
        pub fn GetWindowTextW(hwnd: Handle, text: *mut u16, max: i32) -> i32;
        pub fn GetWindowTextLengthW(hwnd: Handle) -> i32;
        pub fn IsWindowVisible(hwnd: Handle) -> i32;
        pub fn IsWindow(hwnd: Handle) -> i32;
        pub fn IsIconic(hwnd: Handle) -> i32;
        pub fn GetWindowLongPtrW(hwnd: Handle, index: i32) -> isize;
        pub fn GetWindowRect(hwnd: Handle, rect: *mut Rect) -> i32;
        pub fn GetWindowThreadProcessId(hwnd: Handle, process_id: *mut u32) -> u32;
        pub fn GetAncestor(hwnd: Handle, flags: u32) -> Handle;
        pub fn GetDC(hwnd: Handle) -> Handle;
        pub fn ReleaseDC(hwnd: Handle, hdc: Handle) -> i32;
        pub fn PrintWindow(hwnd: Handle, hdc: Handle, flags: u32) -> i32;
        pub fn EnumDisplayMonitors(hdc: Handle, clip: *const Rect, callback: MonitorEnumProc, lparam: isize) -> i32;
        pub fn GetMonitorInfoW(monitor: Handle, info: *mut MonitorInfoEx) -> i32;
        pub fn GetCursorInfo(info: *mut CursorInfo) -> i32;
        pub fn GetIconInfo(icon: Handle, info: *mut IconInfo) -> i32;
        pub fn DrawIconEx(hdc: Handle, x: i32, y: i32, icon: Handle, cx: i32, cy: i32, step: u32, brush: Handle, flags: u32) -> i32;
    }

    #[link(name = "gdi32")]
    extern "system" {
        pub fn CreateCompatibleDC(hdc: Handle) -> Handle;
        pub fn CreateCompatibleBitmap(hdc: Handle, width: i32, height: i32) -> Handle;
        pub fn SelectObject(hdc: Handle, object: Handle) -> Handle;
        pub fn DeleteObject(object: Handle) -> i32;
        pub fn DeleteDC(hdc: Handle) -> i32;
        pub fn BitBlt(dest: Handle, x: i32, y: i32, width: i32, height: i32, source: Handle, sx: i32, sy: i32, rop: u32) -> i32;
        pub fn StretchBlt(dest: Handle, x: i32, y: i32, width: i32, height: i32, source: Handle, sx: i32, sy: i32, sw: i32, sh: i32, rop: u32) -> i32;
        pub fn SetStretchBltMode(hdc: Handle, mode: i32) -> i32;
        pub fn SetBrushOrgEx(hdc: Handle, x: i32, y: i32, previous: *mut Point) -> i32;
        pub fn GetDIBits(hdc: Handle, bitmap: Handle, start: u32, lines: u32, bits: *mut c_void, info: *mut BitmapInfo, usage: u32) -> i32;
    }

    #[link(name = "dwmapi")]
    extern "system" {
        pub fn DwmGetWindowAttribute(hwnd: Handle, attribute: u32, value: *mut c_void, size: u32) -> i32;
    }

    #[link(name = "kernel32")]
    extern "system" {
        pub fn GetCurrentProcessId() -> u32;
    }
}

#[cfg(windows)]
#[derive(Clone, Copy)]
enum Target {
    Monitor(win::Rect),
    Window(win::Handle),
}

#[cfg(windows)]
fn window_title(hwnd: win::Handle) -> String {
    unsafe {
        let length = win::GetWindowTextLengthW(hwnd);
        if length <= 0 {
            return String::new();
        }
        let mut buffer = vec![0u16; (length + 1) as usize];
        let copied = win::GetWindowTextW(hwnd, buffer.as_mut_ptr(), length + 1);
        String::from_utf16_lossy(&buffer[..copied.max(0) as usize])
    }
}

#[cfg(windows)]
fn window_bounds(hwnd: win::Handle) -> Option<win::Rect> {
    unsafe {
        let mut rect = win::Rect::default();
        let ok = win::DwmGetWindowAttribute(hwnd, win::DWMWA_EXTENDED_FRAME_BOUNDS, &mut rect as *mut _ as *mut _, std::mem::size_of::<win::Rect>() as u32) == 0;
        if !ok && win::GetWindowRect(hwnd, &mut rect) == 0 {
            return None;
        }
        if rect.right - rect.left < 2 || rect.bottom - rect.top < 2 {
            return None;
        }
        Some(rect)
    }
}

#[cfg(windows)]
fn list_monitors() -> Vec<win::Rect> {
    unsafe extern "system" fn callback(monitor: win::Handle, _hdc: win::Handle, _rect: *mut win::Rect, data: isize) -> i32 {
        let list = &mut *(data as *mut Vec<win::Rect>);
        let mut info = win::MonitorInfoEx { cb_size: std::mem::size_of::<win::MonitorInfoEx>() as u32, rc_monitor: win::Rect::default(), rc_work: win::Rect::default(), flags: 0, device: [0; 32] };
        if win::GetMonitorInfoW(monitor, &mut info) != 0 {
            list.push(info.rc_monitor);
        }
        1
    }
    let mut list: Vec<win::Rect> = Vec::new();
    unsafe {
        win::EnumDisplayMonitors(0, std::ptr::null(), callback, &mut list as *mut _ as isize);
    }
    list
}

#[cfg(windows)]
fn list_windows() -> Vec<(win::Handle, String, win::Rect)> {
    unsafe extern "system" fn callback(hwnd: win::Handle, data: isize) -> i32 {
        let list = &mut *(data as *mut Vec<win::Handle>);
        list.push(hwnd);
        1
    }
    let mut handles: Vec<win::Handle> = Vec::new();
    unsafe {
        win::EnumWindows(callback, &mut handles as *mut _ as isize);
    }
    let own_process = unsafe { win::GetCurrentProcessId() };
    let mut result = Vec::new();
    for hwnd in handles {
        unsafe {
            if win::IsWindowVisible(hwnd) == 0 || win::IsIconic(hwnd) != 0 {
                continue;
            }
            if win::GetAncestor(hwnd, win::GA_ROOTOWNER) != hwnd {
                continue;
            }
            let style = win::GetWindowLongPtrW(hwnd, win::GWL_EXSTYLE);
            if style & win::WS_EX_TOOLWINDOW != 0 || style & win::WS_EX_NOACTIVATE != 0 {
                continue;
            }
            let mut cloaked: u32 = 0;
            win::DwmGetWindowAttribute(hwnd, win::DWMWA_CLOAKED, &mut cloaked as *mut _ as *mut _, 4);
            if cloaked != 0 {
                continue;
            }
            let mut process: u32 = 0;
            win::GetWindowThreadProcessId(hwnd, &mut process);
            if process == own_process {
                continue;
            }
        }
        let title = window_title(hwnd);
        if title.trim().is_empty() || title == "Program Manager" {
            continue;
        }
        if let Some(rect) = window_bounds(hwnd) {
            if rect.right - rect.left >= 120 && rect.bottom - rect.top >= 80 {
                result.push((hwnd, title, rect));
            }
        }
    }
    result
}

// Yeniden kullanılan GDI tamponları: her karede bitmap oluşturmamak için.
#[cfg(windows)]
struct Grabber {
    full_dc: win::Handle,
    full_bitmap: win::Handle,
    full_size: (i32, i32),
    out_dc: win::Handle,
    out_bitmap: win::Handle,
    out_size: (i32, i32),
    pixels: Vec<u8>,
}

#[cfg(windows)]
impl Grabber {
    fn new() -> Self {
        Grabber { full_dc: 0, full_bitmap: 0, full_size: (0, 0), out_dc: 0, out_bitmap: 0, out_size: (0, 0), pixels: Vec::new() }
    }

    unsafe fn ensure(dc: &mut win::Handle, bitmap: &mut win::Handle, size: &mut (i32, i32), screen: win::Handle, width: i32, height: i32) {
        if *dc == 0 {
            *dc = win::CreateCompatibleDC(screen);
        }
        if *size != (width, height) || *bitmap == 0 {
            if *bitmap != 0 {
                win::DeleteObject(*bitmap);
            }
            *bitmap = win::CreateCompatibleBitmap(screen, width, height);
            win::SelectObject(*dc, *bitmap);
            *size = (width, height);
        }
    }

    // Kaynağı istenen en büyük yüksekliğe göre ölçekleyip BGRA piksel olarak döndürür.
    fn grab(&mut self, target: Target, max_height: i32) -> Option<(i32, i32, &[u8])> {
        unsafe {
            let screen = win::GetDC(0);
            if screen == 0 {
                return None;
            }
            let (source_rect, from_window) = match target {
                Target::Monitor(rect) => (rect, None),
                Target::Window(hwnd) => {
                    if win::IsWindow(hwnd) == 0 {
                        win::ReleaseDC(0, screen);
                        return None;
                    }
                    let mut rect = win::Rect::default();
                    if win::GetWindowRect(hwnd, &mut rect) == 0 {
                        win::ReleaseDC(0, screen);
                        return None;
                    }
                    (rect, Some(hwnd))
                }
            };
            let source_width = (source_rect.right - source_rect.left).max(2);
            let source_height = (source_rect.bottom - source_rect.top).max(2);
            let out_height = (source_height.min(max_height.max(144))) & !1;
            let out_width = ((source_width as i64 * out_height as i64 / source_height as i64) as i32).max(2) & !1;

            // Pencere: önce tam boyda PrintWindow ile çiz (arka planda veya üstü kapalı olsa da çalışır)
            let (copy_dc, copy_x, copy_y) = if let Some(hwnd) = from_window {
                Self::ensure(&mut self.full_dc, &mut self.full_bitmap, &mut self.full_size, screen, source_width, source_height);
                if win::IsIconic(hwnd) == 0 {
                    win::PrintWindow(hwnd, self.full_dc, win::PW_RENDERFULLCONTENT);
                }
                // Görünür çerçeveyi (gölgesiz) hizala
                let crop = window_bounds(hwnd).unwrap_or(source_rect);
                (self.full_dc, (crop.left - source_rect.left).max(0), (crop.top - source_rect.top).max(0))
            } else {
                (screen, source_rect.left, source_rect.top)
            };

            Self::ensure(&mut self.out_dc, &mut self.out_bitmap, &mut self.out_size, screen, out_width, out_height);
            if out_width == source_width && out_height == source_height {
                win::BitBlt(self.out_dc, 0, 0, out_width, out_height, copy_dc, copy_x, copy_y, win::SRCCOPY | if from_window.is_none() { win::CAPTUREBLT } else { 0 });
            } else {
                win::SetStretchBltMode(self.out_dc, win::HALFTONE);
                win::SetBrushOrgEx(self.out_dc, 0, 0, std::ptr::null_mut());
                win::StretchBlt(self.out_dc, 0, 0, out_width, out_height, copy_dc, copy_x, copy_y, source_width, source_height, win::SRCCOPY | if from_window.is_none() { win::CAPTUREBLT } else { 0 });
            }

            // Ekran paylaşımında fare imleci de görünsün
            if from_window.is_none() {
                let mut cursor = win::CursorInfo { cb_size: std::mem::size_of::<win::CursorInfo>() as u32, flags: 0, cursor: 0, position: win::Point::default() };
                if win::GetCursorInfo(&mut cursor) != 0 && cursor.flags & win::CURSOR_SHOWING != 0 && cursor.cursor != 0 {
                    let mut icon = win::IconInfo { icon: 0, x_hotspot: 0, y_hotspot: 0, mask: 0, color: 0 };
                    let (hot_x, hot_y) = if win::GetIconInfo(cursor.cursor, &mut icon) != 0 {
                        if icon.mask != 0 { win::DeleteObject(icon.mask); }
                        if icon.color != 0 { win::DeleteObject(icon.color); }
                        (icon.x_hotspot as i32, icon.y_hotspot as i32)
                    } else {
                        (0, 0)
                    };
                    let x = ((cursor.position.x - source_rect.left - hot_x) as i64 * out_width as i64 / source_width as i64) as i32;
                    let y = ((cursor.position.y - source_rect.top - hot_y) as i64 * out_height as i64 / source_height as i64) as i32;
                    if x > -64 && y > -64 && x < out_width && y < out_height {
                        win::DrawIconEx(self.out_dc, x, y, cursor.cursor, 0, 0, 0, 0, win::DI_NORMAL);
                    }
                }
            }

            let mut info = win::BitmapInfo {
                header: win::BitmapInfoHeader { size: std::mem::size_of::<win::BitmapInfoHeader>() as u32, width: out_width, height: -out_height, planes: 1, bit_count: 32, compression: 0, size_image: 0, x_pels_per_meter: 0, y_pels_per_meter: 0, clr_used: 0, clr_important: 0 },
                colors: [0],
            };
            self.pixels.resize((out_width * out_height * 4) as usize, 0);
            let lines = win::GetDIBits(self.out_dc, self.out_bitmap, 0, out_height as u32, self.pixels.as_mut_ptr() as *mut _, &mut info, win::DIB_RGB_COLORS);
            win::ReleaseDC(0, screen);
            if lines <= 0 {
                return None;
            }
            Some((out_width, out_height, &self.pixels))
        }
    }
}

#[cfg(windows)]
impl Drop for Grabber {
    fn drop(&mut self) {
        unsafe {
            if self.full_bitmap != 0 { win::DeleteObject(self.full_bitmap); }
            if self.full_dc != 0 { win::DeleteDC(self.full_dc); }
            if self.out_bitmap != 0 { win::DeleteObject(self.out_bitmap); }
            if self.out_dc != 0 { win::DeleteDC(self.out_dc); }
        }
    }
}

fn encode_jpeg(pixels: &[u8], width: i32, height: i32, quality: u8) -> Option<Vec<u8>> {
    let mut output = Vec::with_capacity((width * height / 4).max(1024) as usize);
    let encoder = jpeg_encoder::Encoder::new(&mut output, quality);
    encoder.encode(pixels, width as u16, height as u16, jpeg_encoder::ColorType::Bgra).ok()?;
    Some(output)
}

#[cfg(windows)]
fn thumbnail(grabber: &mut Grabber, target: Target) -> Option<String> {
    use base64::Engine;
    let (width, height, pixels) = grabber.grab(target, 180)?;
    let jpeg = encode_jpeg(pixels, width, height, 70)?;
    Some(format!("data:image/jpeg;base64,{}", base64::engine::general_purpose::STANDARD.encode(jpeg)))
}

#[cfg(windows)]
fn parse_source(id: &str) -> Option<Target> {
    if let Some(index) = id.strip_prefix("screen:") {
        let index: usize = index.parse().ok()?;
        return list_monitors().get(index).copied().map(Target::Monitor);
    }
    if let Some(handle) = id.strip_prefix("window:") {
        let hwnd: isize = handle.parse().ok()?;
        if unsafe { win::IsWindow(hwnd) } == 0 {
            return None;
        }
        return Some(Target::Window(hwnd));
    }
    None
}

#[tauri::command]
pub async fn list_capture_sources(with_thumbnails: Option<bool>) -> Result<Vec<CaptureSource>, String> {
    #[cfg(windows)]
    {
        let with_thumbnails = with_thumbnails.unwrap_or(true);
        tauri::async_runtime::spawn_blocking(move || {
            let mut grabber = Grabber::new();
            let mut sources = Vec::new();
            for (index, rect) in list_monitors().into_iter().enumerate() {
                sources.push(CaptureSource {
                    id: format!("screen:{index}"),
                    kind: "screen".into(),
                    name: if index == 0 { "Tüm ekran".into() } else { format!("Ekran {}", index + 1) },
                    width: rect.right - rect.left,
                    height: rect.bottom - rect.top,
                    thumbnail: if with_thumbnails { thumbnail(&mut grabber, Target::Monitor(rect)) } else { None },
                });
            }
            for (hwnd, title, rect) in list_windows() {
                sources.push(CaptureSource {
                    id: format!("window:{hwnd}"),
                    kind: "window".into(),
                    name: title,
                    width: rect.right - rect.left,
                    height: rect.bottom - rect.top,
                    thumbnail: if with_thumbnails { thumbnail(&mut grabber, Target::Window(hwnd)) } else { None },
                });
            }
            sources
        })
        .await
        .map_err(|error| error.to_string())
    }
    #[cfg(not(windows))]
    {
        let _ = with_thumbnails;
        Err("Uygulama içi ekran paylaşımı yalnızca Windows'ta destekleniyor.".into())
    }
}

#[tauri::command]
pub async fn start_screen_capture(
    webview: tauri::Webview,
    source_id: String,
    fps: Option<u32>,
    max_height: Option<i32>,
    audio: Option<bool>,
    on_frame: Channel<InvokeResponseBody>,
    on_audio: Channel<InvokeResponseBody>,
) -> Result<(), String> {
    stop_session();
    #[cfg(windows)]
    {
        let target = parse_source(&source_id).ok_or_else(|| "Seçilen ekran veya pencere artık yok.".to_owned())?;
        let fps = fps.unwrap_or(30).clamp(5, 60);
        let max_height = max_height.unwrap_or(1080).clamp(360, 2160);
        let stop = Arc::new(AtomicBool::new(false));
        let mut threads = Vec::new();
        let browser_pid = if audio.unwrap_or(false) { browser_process_id(&webview) } else { None };
        // Tek pencere paylaşılıyorsa yalnızca o uygulamanın sesi alınır (audio_capture.rs); 0 = süreç bulunamadı
        let window_pid = match target { Target::Window(hwnd) => Some(window_process_id(hwnd)), Target::Monitor(_) => None };

        let video_stop = stop.clone();
        let video_webview = webview.clone();
        threads.push(std::thread::spawn(move || {
            // Önce Windows Graphics Capture (GPU, akıcı). Bu Windows'ta yoksa eski GDI yöntemine düş.
            let wgc_target = match target {
                Target::Monitor(rect) => crate::wgc_capture::WgcTarget::Monitor { center_x: (rect.left + rect.right) / 2, center_y: (rect.top + rect.bottom) / 2 },
                Target::Window(hwnd) => crate::wgc_capture::WgcTarget::Window(hwnd),
            };
            let (ready_sender, ready_receiver) = std::sync::mpsc::channel();
            crate::wgc_capture::run(wgc_target, fps, max_height as u32, video_stop.clone(), on_frame.clone(), Some(video_webview), ready_sender);
            match ready_receiver.try_recv() {
                Ok(Ok(())) => return,
                Ok(Err(error)) => eprintln!("[duckie] Windows Graphics Capture açılamadı, GDI'a geçiliyor: {error}"),
                Err(_) => return,
            }
            let mut grabber = Grabber::new();
            let interval = Duration::from_secs_f64(1.0 / fps as f64);
            // 92 kalite her kareyi çok büyütüyor; kodlama ve aktarım süresi kare hızını düşürüyordu.
            // 80-82 aralığında görüntü farkı neredeyse yok, kare yaklaşık yarı boyutta.
            let quality: u8 = if max_height >= 1440 { 80 } else { 82 };
            while !video_stop.load(Ordering::Relaxed) {
                let started = Instant::now();
                match grabber.grab(target, max_height) {
                    Some((width, height, pixels)) => {
                        if let Some(jpeg) = encode_jpeg(pixels, width, height, quality) {
                            if on_frame.send(InvokeResponseBody::Raw(jpeg)).is_err() {
                                break;
                            }
                        }
                    }
                    None => {
                        // Pencere kapandı: arayüze bitti bilgisi (boş mesaj) gönder
                        let _ = on_frame.send(InvokeResponseBody::Raw(Vec::new()));
                        break;
                    }
                }
                let elapsed = started.elapsed();
                if elapsed < interval {
                    std::thread::sleep(interval - elapsed);
                }
            }
        }));

        if audio.unwrap_or(false) {
            let audio_stop = stop.clone();
            threads.push(std::thread::spawn(move || {
                if let Err(error) = run_loopback(audio_stop, on_audio.clone(), browser_pid, window_pid) {
                    let _ = on_audio.send(InvokeResponseBody::Json(format!("{{\"error\":{}}}", serde_json::Value::String(error))));
                }
            }));
        }

        if let Ok(mut slot) = SESSION.lock() {
            *slot = Some(CaptureSession { stop, threads });
        }
        Ok(())
    }
    #[cfg(not(windows))]
    {
        let _ = (webview, source_id, fps, max_height, audio, on_frame, on_audio);
        Err("Uygulama içi ekran paylaşımı yalnızca Windows'ta destekleniyor.".into())
    }
}

// Sistem sesi: Duckie ve WebView2 süreçleri hariç (ayrıntı: audio_capture.rs)
#[cfg(windows)]
fn run_loopback(stop: Arc<AtomicBool>, channel: Channel<InvokeResponseBody>, browser_pid: Option<u32>, window_pid: Option<u32>) -> Result<(), String> {
    crate::audio_capture::run(stop, channel, browser_pid, window_pid)
}

// Pencereyi açan süreç; bulunamazsa 0
#[cfg(windows)]
fn window_process_id(hwnd: win::Handle) -> u32 {
    let mut pid = 0u32;
    unsafe { win::GetWindowThreadProcessId(hwnd, &mut pid) };
    pid
}

// WebView2'nin tarayıcı sürecinin kimliği: sohbet sesleri bu süreç ağacından çalınır
#[cfg(windows)]
fn browser_process_id(webview: &tauri::Webview) -> Option<u32> {
    let (sender, receiver) = std::sync::mpsc::channel();
    webview
        .with_webview(move |platform| {
            let pid = unsafe {
                platform.controller().CoreWebView2().ok().and_then(|core| {
                    let mut pid = 0u32;
                    core.BrowserProcessId(&mut pid).ok().map(|_| pid)
                })
            };
            let _ = sender.send(pid);
        })
        .ok()?;
    receiver.recv_timeout(Duration::from_secs(2)).ok().flatten().filter(|pid| *pid != 0)
}
