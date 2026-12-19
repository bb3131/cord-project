mod screen_capture;
#[cfg(windows)]
mod wgc_capture;
#[cfg(windows)]
mod audio_capture;
mod overlay;
mod process_guard;

use std::sync::{Mutex, OnceLock};
#[cfg(not(feature = "store"))]
use tauri::{AppHandle, State};
#[cfg(all(not(feature = "store"), windows))]
use tauri_plugin_updater_delta::DeltaUpdaterExt;
#[cfg(all(not(feature = "store"), not(windows)))]
use tauri_plugin_updater::UpdaterExt;

#[cfg(all(not(feature = "store"), windows))]
#[derive(Default)]
struct PendingDeltaUpdate(Mutex<Option<tauri_plugin_updater_delta::Update>>);

#[cfg(all(not(feature = "store"), windows))]
#[tauri::command]
async fn check_delta_update(
    app: AppHandle,
    pending: State<'_, PendingDeltaUpdate>,
) -> Result<Option<String>, String> {
    let update = app
        .delta_updater()
        .check()
        .await
        .map_err(|error| error.to_string())?;
    let version = update.as_ref().map(|update| update.version().to_owned());
    let mut slot = pending
        .0
        .lock()
        .map_err(|_| "Güncelleme durumu okunamadı.".to_owned())?;
    *slot = update;
    Ok(version)
}

#[cfg(all(not(feature = "store"), windows))]
#[tauri::command]
async fn install_delta_update(
    pending: State<'_, PendingDeltaUpdate>,
) -> Result<(), String> {
    let update = pending
        .0
        .lock()
        .map_err(|_| "Güncelleme durumu okunamadı.".to_owned())?
        .take()
        .ok_or_else(|| "Kurulacak güncelleme bulunamadı. Yeniden kontrol et.".to_owned())?;
    update.install().await.map_err(|error| error.to_string())?;
    Ok(())
}

// Linux ve macOS: NSIS delta paketi yok; Tauri'nin standart güncelleyicisi kullanılır (AppImage, deb, .app).
// Uç nokta ve imza anahtarı tauri.linux.conf.json / tauri.macos.conf.json içinde, Windows'tan ayrıdır.
#[cfg(all(not(feature = "store"), not(windows)))]
#[derive(Default)]
struct PendingDeltaUpdate(Mutex<Option<tauri_plugin_updater::Update>>);

#[cfg(all(not(feature = "store"), not(windows)))]
#[tauri::command]
async fn check_delta_update(
    app: AppHandle,
    pending: State<'_, PendingDeltaUpdate>,
) -> Result<Option<String>, String> {
    let update = app
        .updater()
        .map_err(|error| error.to_string())?
        .check()
        .await
        .map_err(|error| error.to_string())?;
    let version = update.as_ref().map(|update| update.version.clone());
    let mut slot = pending
        .0
        .lock()
        .map_err(|_| "Güncelleme durumu okunamadı.".to_owned())?;
    *slot = update;
    Ok(version)
}

#[cfg(all(not(feature = "store"), not(windows)))]
#[tauri::command]
async fn install_delta_update(
    app: AppHandle,
    pending: State<'_, PendingDeltaUpdate>,
) -> Result<(), String> {
    let update = pending
        .0
        .lock()
        .map_err(|_| "Güncelleme durumu okunamadı.".to_owned())?
        .take()
        .ok_or_else(|| "Kurulacak güncelleme bulunamadı. Yeniden kontrol et.".to_owned())?;
    update
        .download_and_install(|_, _| {}, || {})
        .await
        .map_err(|error| error.to_string())?;
    // Windows'ta kurulum programı uygulamayı kendisi yeniden açar; burada yeni sürümle yeniden başlatılır
    app.restart();
}

// Microsoft Store sürümü yalnızca Store üzerinden güncellenir (Store politikası): yerleşik güncelleyici kapalı
#[cfg(feature = "store")]
#[tauri::command]
async fn check_delta_update() -> Result<Option<String>, String> { Ok(None) }

#[cfg(feature = "store")]
#[tauri::command]
async fn install_delta_update() -> Result<(), String> {
    Err("Microsoft Store sürümü Store üzerinden güncellenir.".to_owned())
}

// MSIX paketinden mi çalışıyoruz? Paketsizken GetCurrentPackageFullName APPMODEL_ERROR_NO_PACKAGE döner.
// Derleme bayrağına değil çalışma anına bakılır: paket dışında çalıştırılan store derlemesi Run anahtarını kullanır.
#[cfg(windows)]
fn running_packaged() -> bool {
    #[link(name = "kernel32")]
    extern "system" {
        fn GetCurrentPackageFullName(length: *mut u32, name: *mut u16) -> i32;
    }
    const APPMODEL_ERROR_NO_PACKAGE: i32 = 15700;
    static PACKAGED: OnceLock<bool> = OnceLock::new();
    *PACKAGED.get_or_init(|| {
        let mut length = 0u32;
        unsafe { GetCurrentPackageFullName(&mut length, std::ptr::null_mut()) != APPMODEL_ERROR_NO_PACKAGE }
    })
}

// AppxManifest.xml'deki windows.startupTask uzantısının TaskId'si (tools/msix/AppxManifest.template.xml)
#[cfg(windows)]
const STARTUP_TASK_ID: &str = "DuckieStartup";

#[cfg(windows)]
fn startup_task() -> Result<windows::ApplicationModel::StartupTask, String> {
    windows::ApplicationModel::StartupTask::GetAsync(&windows::core::HSTRING::from(STARTUP_TASK_ID))
        .and_then(|operation| operation.join())
        .map_err(|error| error.to_string())
}

// MSIX: HKCU Run anahtarı paket içinde sanallaştırılır ve Store StartupTask ister
#[cfg(windows)]
fn write_startup_task(enabled: bool) -> Result<(), String> {
    use windows::ApplicationModel::StartupTaskState;
    let task = startup_task()?;
    if !enabled {
        return task.Disable().map_err(|error| error.to_string());
    }
    let state = task.RequestEnableAsync().and_then(|operation| operation.join()).map_err(|error| error.to_string())?;
    match state {
        StartupTaskState::Enabled | StartupTaskState::EnabledByPolicy => Ok(()),
        // Kullanıcı Görev Yöneticisi/Ayarlar'dan kapattıysa uygulama yeniden açamaz; yalnızca kullanıcı açabilir
        StartupTaskState::DisabledByUser => Err("Başlangıçta çalıştırma Windows'ta kapatılmış. Ayarlar > Uygulamalar > Başlangıç bölümünden Duckie'yi aç.".to_owned()),
        StartupTaskState::DisabledByPolicy => Err("Başlangıçta çalıştırma kuruluş ilkesiyle kapatılmış.".to_owned()),
        _ => Err("Başlangıç ayarı açılamadı.".to_owned()),
    }
}

#[cfg(windows)]
#[tauri::command]
async fn get_launch_on_startup() -> bool {
    tauri::async_runtime::spawn_blocking(read_launch_on_startup).await.unwrap_or(false)
}

#[cfg(windows)]
fn read_launch_on_startup() -> bool {
    if running_packaged() {
        use windows::ApplicationModel::StartupTaskState;
        return startup_task().and_then(|task| task.State().map_err(|error| error.to_string()))
            .is_ok_and(|state| state == StartupTaskState::Enabled || state == StartupTaskState::EnabledByPolicy);
    }
    use std::{os::windows::process::CommandExt, process::Command};
    const CREATE_NO_WINDOW: u32 = 0x08000000;
    Command::new("reg.exe")
        .args(["query", r"HKCU\Software\Microsoft\Windows\CurrentVersion\Run", "/v", "Duckie"])
        .creation_flags(CREATE_NO_WINDOW)
        .output()
        .map(|result| result.status.success())
        .unwrap_or(false)
}

#[cfg(not(windows))]
#[tauri::command]
async fn get_launch_on_startup() -> bool { false }

#[cfg(windows)]
#[tauri::command]
async fn set_launch_on_startup(enabled: bool) -> Result<(), String> {
    tauri::async_runtime::spawn_blocking(move || write_launch_on_startup(enabled)).await.map_err(|error| error.to_string())?
}

#[cfg(windows)]
fn write_launch_on_startup(enabled: bool) -> Result<(), String> {
    if running_packaged() {
        return write_startup_task(enabled);
    }
    use std::{os::windows::process::CommandExt, process::Command};
    const CREATE_NO_WINDOW: u32 = 0x08000000;
    const RUN_KEY: &str = r"HKCU\Software\Microsoft\Windows\CurrentVersion\Run";
    let mut command = Command::new("reg.exe");
    command.creation_flags(CREATE_NO_WINDOW);
    if enabled {
        let executable = std::env::current_exe().map_err(|error| error.to_string())?;
        command.args(["add", RUN_KEY, "/v", "Duckie", "/t", "REG_SZ", "/d"])
            .arg(format!("\"{}\"", executable.display()))
            .arg("/f");
    } else {
        command.args(["delete", RUN_KEY, "/v", "Duckie", "/f"]);
    }
    let result = command.output().map_err(|error| error.to_string())?;
    if result.status.success() { Ok(()) }
    else { Err(String::from_utf8_lossy(&result.stderr).trim().to_owned()) }
}

#[cfg(not(windows))]
#[tauri::command]
async fn set_launch_on_startup(_enabled: bool) -> Result<(), String> {
    Err("Windows başlangıç ayarı yalnızca Windows'ta kullanılabilir.".to_owned())
}

#[cfg(windows)]
#[derive(Clone)]
struct InstalledStoreGame {
    name: String,
    // Küçük harfli, ters bölülü ve sonda \ olan yol: her taramada yeniden hesaplanmasın
    install_prefix: String,
    artwork_path: Option<std::path::PathBuf>,
    store: &'static str,
    // appmanifest_<id>.acf kimliği: sunucu bununla güncel resmi görseli çözer
    steam_app_id: Option<String>,
}

#[cfg(windows)]
fn discover_store_games() -> Vec<InstalledStoreGame> {
    use std::{env, fs, path::{Path, PathBuf}, process::Command};
    use std::os::windows::process::CommandExt;
    const CREATE_NO_WINDOW: u32 = 0x08000000;

    fn quoted_values(line: &str) -> Vec<String> {
        line.split('"').skip(1).step_by(2).map(|part| part.replace("\\\\", "\\")).collect()
    }
    fn field(contents: &str, key: &str) -> Option<String> {
        contents.lines().find_map(|line| {
            let values = quoted_values(line);
            (values.first().is_some_and(|value| value == key)).then(|| values.get(1).cloned()).flatten()
        })
    }
    fn image_file(path: &Path) -> bool {
        matches!(path.extension().and_then(|extension| extension.to_str()).map(str::to_ascii_lowercase).as_deref(), Some("png" | "jpg" | "jpeg" | "webp"))
            && fs::metadata(path).is_ok_and(|metadata| metadata.is_file() && metadata.len() > 0 && metadata.len() <= 350_000)
    }
    fn find_epic_artwork(root: &Path) -> Option<PathBuf> {
        let mut matches = Vec::new();
        for directory in [root.to_path_buf(), root.join(".egstore"), root.join("Resources"), root.join("resources")] {
            let Ok(entries) = fs::read_dir(directory) else { continue };
            for entry in entries.flatten().take(300) {
                let path = entry.path();
                if !image_file(&path) { continue }
                let stem = path.file_stem().and_then(|value| value.to_str()).unwrap_or("").to_ascii_lowercase();
                let score = if stem.contains("logo") { 0 } else if stem.contains("icon") { 1 } else if stem.contains("cover") || stem.contains("banner") || stem.contains("art") { 2 } else { 3 };
                matches.push((score, path));
            }
        }
        matches.sort_by_key(|(score, _)| *score);
        matches.into_iter().next().map(|(_, path)| path)
    }

    let mut steam_roots = Vec::new();
    for variable in ["ProgramFiles(x86)", "ProgramFiles", "LOCALAPPDATA"] {
        if let Some(path) = env::var_os(variable).map(std::path::PathBuf::from) {
            for candidate in [path.join("Steam"), path.join("Programs/Steam")] {
                if candidate.join("steamapps").is_dir() { steam_roots.push(candidate); }
            }
        }
    }
    // Steam may live on another drive; its registry entry is the reliable
    // bootstrap path for finding libraryfolders.vdf in that case.
    for key in [r"HKCU\Software\Valve\Steam", r"HKLM\Software\WOW6432Node\Valve\Steam"] {
        if let Ok(output) = Command::new("reg.exe").args(["query", key, "/v", "SteamPath"]).creation_flags(CREATE_NO_WINDOW).output() {
            if output.status.success() {
                let text = String::from_utf8_lossy(&output.stdout);
                if let Some(path) = text.lines().find(|line| line.contains("SteamPath"))
                    .and_then(|line| line.split_once("REG_SZ").or_else(|| line.split_once("REG_EXPAND_SZ")))
                    .map(|(_, path)| path.trim())
                {
                    let root = std::path::PathBuf::from(path.replace('/', "\\"));
                    if root.join("steamapps").is_dir() { steam_roots.push(root); }
                }
            }
        }
    }
    let mut libraries = steam_roots.clone();
    for root in steam_roots {
        let vdf = root.join("steamapps/libraryfolders.vdf");
        if let Ok(contents) = fs::read_to_string(vdf) {
            for line in contents.lines().filter(|line| line.contains("\"path\"")) {
                if let Some(path) = quoted_values(line).get(1) {
                    let library = std::path::PathBuf::from(path);
                    if library.join("steamapps").is_dir() { libraries.push(library); }
                }
            }
        }
    }

    let mut games = Vec::new();
    for library in libraries {
        let steamapps = library.join("steamapps");
        let Ok(entries) = fs::read_dir(&steamapps) else { continue };
        for entry in entries.flatten() {
            let path = entry.path();
            if !path.file_name().and_then(|name| name.to_str()).is_some_and(|name| name.starts_with("appmanifest_") && name.ends_with(".acf")) { continue; }
            let filename = path.file_name().and_then(|name| name.to_str()).unwrap_or("");
            let app_id = filename.strip_prefix("appmanifest_").and_then(|value| value.strip_suffix(".acf")).unwrap_or("");
            let Ok(contents) = fs::read_to_string(&path) else { continue };
            let (Some(name), Some(install_dir)) = (field(&contents, "name"), field(&contents, "installdir")) else { continue };
            let install_path = steamapps.join("common").join(install_dir);
            if install_path.is_dir() {
                // Güncel Steam istemcisi görselleri librarycache/<id>/<hash>/header.jpg altında tutar;
                // düz <id>_header.jpg dosyaları eski istemciden kalmadır ve güncellenmez (son çare).
                let app_cache = library.join(format!("appcache/librarycache/{app_id}"));
                let hashed_header = fs::read_dir(&app_cache).ok().and_then(|entries| entries.flatten()
                    .map(|entry| entry.path().join("header.jpg"))
                    .filter(|candidate| image_file(candidate))
                    .max_by_key(|candidate| fs::metadata(candidate).and_then(|metadata| metadata.modified()).ok()));
                let artwork_path = hashed_header.into_iter().chain([
                    app_cache.join("library_600x900.jpg"),
                    library.join(format!("appcache/librarycache/{app_id}_header.jpg")),
                    library.join(format!("steamapps/librarycache/{app_id}_header.jpg")),
                    library.join(format!("appcache/librarycache/{app_id}_library_600x900.jpg")),
                    library.join(format!("steamapps/librarycache/{app_id}_library_600x900.jpg")),
                ]).find(|candidate| image_file(candidate));
                let install_path = install_path.to_string_lossy().into_owned();
                let steam_app_id = (!app_id.is_empty() && app_id.bytes().all(|byte| byte.is_ascii_digit())).then(|| app_id.to_owned());
                games.push(InstalledStoreGame { name, install_prefix: install_prefix(&install_path), artwork_path, store: "steam", steam_app_id });
            }
        }
    }

    if let Some(program_data) = env::var_os("PROGRAMDATA").map(std::path::PathBuf::from) {
        let manifests = program_data.join("Epic/EpicGamesLauncher/Data/Manifests");
        if let Ok(entries) = fs::read_dir(manifests) {
            for entry in entries.flatten() {
                let path = entry.path();
                if path.extension().and_then(|extension| extension.to_str()) != Some("item") { continue; }
                let Ok(contents) = fs::read_to_string(path) else { continue };
                let Ok(item) = serde_json::from_str::<serde_json::Value>(&contents) else { continue };
                let Some(name) = item.get("DisplayName").and_then(serde_json::Value::as_str) else { continue };
                let Some(install_path) = item.get("InstallLocation").and_then(serde_json::Value::as_str) else { continue };
                let install_path = PathBuf::from(install_path);
                if install_path.is_dir() {
                    let artwork_path = find_epic_artwork(&install_path);
                    let install_path = install_path.to_string_lossy().into_owned();
                    games.push(InstalledStoreGame { name: name.to_owned(), install_prefix: install_prefix(&install_path), artwork_path, store: "epic", steam_app_id: None });
                }
            }
        }
    }
    games
}

#[cfg(windows)]
fn install_prefix(path: &str) -> String {
    format!("{}\\", path.replace('/', "\\").trim_end_matches('\\').to_lowercase())
}

#[cfg(windows)]
fn cached_store_games() -> Vec<InstalledStoreGame> {
    use std::time::{Duration, Instant};
    static CACHE: OnceLock<Mutex<(Instant, Vec<InstalledStoreGame>)>> = OnceLock::new();
    let cache = CACHE.get_or_init(|| Mutex::new((Instant::now() - Duration::from_secs(600), Vec::new())));
    let Ok(mut entry) = cache.lock() else { return Vec::new() };
    if entry.0.elapsed() > Duration::from_secs(120) { *entry = (Instant::now(), discover_store_games()); }
    entry.1.clone()
}

#[cfg(windows)]
fn local_game_artwork(path: &std::path::Path) -> Option<String> {
    use std::collections::HashMap;
    // Steam dosyayı yerinde güncellediğinde eski kopya dönmesin: anahtar yol + değişiklik zamanı
    static CACHE: OnceLock<Mutex<HashMap<(std::path::PathBuf, Option<std::time::SystemTime>), Option<String>>>> = OnceLock::new();
    let cache = CACHE.get_or_init(|| Mutex::new(HashMap::new()));
    let key = (path.to_path_buf(), std::fs::metadata(path).and_then(|metadata| metadata.modified()).ok());
    if let Some(value) = cache.lock().ok().and_then(|map| map.get(&key).cloned()) { return value; }
    let value = read_game_artwork(path);
    if let Ok(mut map) = cache.lock() {
        map.retain(|(cached_path, _), _| cached_path != path);
        map.insert(key, value.clone());
    }
    value
}

#[cfg(windows)]
fn read_game_artwork(path: &std::path::Path) -> Option<String> {
    use base64::{engine::general_purpose::STANDARD, Engine as _};
    use std::fs;
    let metadata = fs::metadata(path).ok()?;
    if !metadata.is_file() || metadata.len() == 0 || metadata.len() > 350_000 { return None; }
    let mime = match path.extension()?.to_str()?.to_ascii_lowercase().as_str() {
        "png" => "image/png",
        "jpg" | "jpeg" => "image/jpeg",
        "webp" => "image/webp",
        _ => return None,
    };
    Some(format!("data:{mime};base64,{}", STANDARD.encode(fs::read(path).ok()?)))
}

// Oyun taraması süreç tablosunu gezdiği için arka plan iş parçacığında çalışır; eskiden senkron komut
// olarak arayüz iş parçacığında 5 sn'de bir çalışıyor, oyun sırasında pencereyi takıyordu.
#[cfg(windows)]
#[tauri::command]
async fn detect_game_activity() -> Option<serde_json::Value> {
    tauri::async_runtime::spawn_blocking(scan_game_activity).await.ok().flatten()
}

#[cfg(windows)]
fn scan_game_activity() -> Option<serde_json::Value> {
    use std::ffi::c_void;

    #[repr(C)]
    struct ProcessEntry32W {
        dw_size: u32,
        cnt_usage: u32,
        process_id: u32,
        default_heap_id: usize,
        module_id: u32,
        thread_count: u32,
        parent_process_id: u32,
        base_priority: i32,
        flags: u32,
        exe_file: [u16; 260],
    }

    #[link(name = "kernel32")]
    extern "system" {
        fn CreateToolhelp32Snapshot(flags: u32, process_id: u32) -> *mut c_void;
        fn Process32FirstW(snapshot: *mut c_void, entry: *mut ProcessEntry32W) -> i32;
        fn Process32NextW(snapshot: *mut c_void, entry: *mut ProcessEntry32W) -> i32;
        fn CloseHandle(handle: *mut c_void) -> i32;
        fn OpenProcess(access: u32, inherit_handle: i32, process_id: u32) -> *mut c_void;
        fn QueryFullProcessImageNameW(process: *mut c_void, flags: u32, exe_name: *mut u16, size: *mut u32) -> i32;
    }

    // Deliberately return only a title from this small allowlist. The process
    // table, paths, command lines, and unrelated applications stay on-device.
    const GAMES: &[(&str, &str)] = &[
        ("robloxplayerbeta.exe", "Roblox"),
        ("valorant-win64-shipping.exe", "VALORANT"),
        ("fortniteclient-win64-shipping.exe", "Fortnite"),
        ("leagueclient.exe", "League of Legends"),
        ("overwatch.exe", "Overwatch 2"),
        ("rocketleague.exe", "Rocket League"),
        ("cs2.exe", "Counter-Strike 2"),
    ];
    let installed_games = cached_store_games();

    const TH32CS_SNAPPROCESS: u32 = 0x0000_0002;
    let snapshot = unsafe { CreateToolhelp32Snapshot(TH32CS_SNAPPROCESS, 0) };
    if snapshot as isize == -1 {
        return None;
    }

    let mut entry = ProcessEntry32W {
        dw_size: std::mem::size_of::<ProcessEntry32W>() as u32,
        cnt_usage: 0,
        process_id: 0,
        default_heap_id: 0,
        module_id: 0,
        thread_count: 0,
        parent_process_id: 0,
        base_priority: 0,
        flags: 0,
        exe_file: [0; 260],
    };
    let mut result = None;
    unsafe {
        if Process32FirstW(snapshot, &mut entry) != 0 {
            loop {
                let length = entry.exe_file.iter().position(|unit| *unit == 0).unwrap_or(entry.exe_file.len());
                let process_name = String::from_utf16_lossy(&entry.exe_file[..length]).to_ascii_lowercase();
                let process = OpenProcess(0x1000, 0, entry.process_id);
                let mut path_buffer = [0u16; 2048];
                let mut path_length = path_buffer.len() as u32;
                let process_path = if process.is_null() { None } else {
                    let found = (QueryFullProcessImageNameW(process, 0, path_buffer.as_mut_ptr(), &mut path_length) != 0)
                        .then(|| String::from_utf16_lossy(&path_buffer[..path_length as usize]));
                    CloseHandle(process);
                    found
                };
                let store_game = process_path.as_ref().and_then(|path| {
                    let normalized_path = path.replace('/', "\\").to_lowercase();
                    installed_games.iter().find(|game| normalized_path.starts_with(&game.install_prefix))
                });
                if let Some(game) = store_game {
                    result = Some(serde_json::json!({
                        "name": game.name,
                        "source": game.store,
                        "logoUrl": game.artwork_path.as_deref().and_then(local_game_artwork),
                        "steamAppId": game.steam_app_id,
                    }));
                    break;
                }
                if let Some((_, title)) = GAMES.iter().copied().find(|(exe, _)| exe.eq_ignore_ascii_case(&process_name)) {
                    result = Some(serde_json::json!({ "name": title }));
                    break;
                }
                if Process32NextW(snapshot, &mut entry) == 0 {
                    break;
                }
            }
        }
        CloseHandle(snapshot);
    }
    result
}

#[cfg(not(windows))]
#[tauri::command]
async fn detect_game_activity() -> Option<serde_json::Value> {
    None
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    process_guard::init();
    let builder = tauri::Builder::default();
    // Store derlemesinde güncelleyici eklentileri hiç kaydedilmez: Store paketi kendini güncelleyemez
    #[cfg(not(feature = "store"))]
    let builder = builder
        .manage(PendingDeltaUpdate::default())
        .plugin(tauri_plugin_updater::Builder::new().build())
        .plugin(tauri_plugin_updater_delta::Builder::new().build());
    builder
        // Voice is activated only after the user joins a voice room and the
        // in-app microphone switch is enabled. Keep WebView2's technical
        // permission prompt out of the user flow; Windows privacy controls
        // remain authoritative for desktop microphone access.
        .on_permission_request(|_, kind| match kind {
            tauri::webview::PermissionKind::Microphone
            | tauri::webview::PermissionKind::Camera => {
                tauri::webview::PermissionResponse::Allow
            }
            // Clipboard is only consumed after an explicit paste action in
            // Duckie. Screen capture is likewise requested by the user from
            // the in-app share button; WebView's extra permission dialog is
            // redundant, while the native source picker remains in place.
            tauri::webview::PermissionKind::ClipboardRead
            | tauri::webview::PermissionKind::DisplayCapture => {
                tauri::webview::PermissionResponse::Allow
            }
            _ => tauri::webview::PermissionResponse::Default,
        })
        .manage(overlay::OverlayStore::default())
        // Sayfa yeniden yüklenirse (çökme, yenileme) önceki yayının yakalama ve ses iş parçacıkları kapanır;
        // yoksa JS tarafı onları durduramadan oyun boyunca çalışmaya devam ediyordu
        .on_page_load(|webview, payload| {
            // Yalnızca ana pencere: katman penceresinin yüklenmesi yayını kapatmamalı
            if webview.label() == "main" && matches!(payload.event(), tauri::webview::PageLoadEvent::Started) {
                std::thread::spawn(screen_capture::stop_all);
                // WebView2 süreçlerini iş nesnesine al, çökme kurtarmasını bağla (process_guard.rs)
                process_guard::attach(webview);
            }
        })
        .on_window_event(|window, event| {
            if window.label() == "main" && matches!(event, tauri::WindowEvent::Destroyed) {
                overlay::close_with_main(tauri::Manager::app_handle(window));
            }
        })
        .plugin(tauri_plugin_global_shortcut::Builder::new().build())
        .plugin(tauri_plugin_process::init())
        .invoke_handler(tauri::generate_handler![
            detect_game_activity,
            get_launch_on_startup,
            set_launch_on_startup,
            check_delta_update,
            install_delta_update,
            screen_capture::list_capture_sources,
            screen_capture::start_screen_capture,
            screen_capture::stop_screen_capture,
            screen_capture::set_screen_capture_limits,
            screen_capture::start_system_audio,
            overlay::overlay_update,
            overlay::overlay_get_state,
            overlay::overlay_set_hotkey,
            process_guard::take_recovery_flag,
        ])
        .run(tauri::generate_context!())
        .expect("Duckie desktop uygulaması başlatılamadı");
}
