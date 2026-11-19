// Süreç koruması: WebView2 süreçlerinin Duckie'den bağımsız yetim kalmaması ve çökmelerden kurtarma.
//
// 1) İş nesnesi (Job Object, KILL_ON_JOB_CLOSE): WebView2 tarayıcı süreci ve o anki alt süreçleri bu işe
//    alınır; yeni alt süreçler (görüntü, GPU, ses hizmeti) işi kalıtımla alır. Duckie çöktüğünde ya da
//    kapandığında işin tutamacı işletim sistemince kapanır ve tüm msedgewebview2 süreçleri sonlanır.
//    duckie.exe'nin KENDİSİ işe alınmaz: güncelleyicinin kurucusu ve yeniden başlatılan Duckie duckie.exe'nin
//    alt süreci olarak açılır; iş onları da öldürürdü.
// 2) ProcessFailed: görüntü (render) süreci çöker ya da yanıt vermezse sayfa Reload() ile yenilenir;
//    tarayıcı süreci çökerse tüm web görünümleri ölür, Duckie "--recovered" ile kendini yeniden başlatır.
//    İstemci take_recovery_flag ile bunu öğrenip son ses kanalına geri girer (client/src/utils/voiceResume.js).
use std::sync::atomic::{AtomicBool, Ordering};

static RECOVERED: AtomicBool = AtomicBool::new(false);
const RECOVERED_ARG: &str = "--recovered";

// Uygulama başlarken bir kez çağrılır: çökme sonrası yeniden başlatıldıysak işaretlenir
pub fn init() {
    if std::env::args().any(|arg| arg == RECOVERED_ARG) {
        RECOVERED.store(true, Ordering::SeqCst);
    }
}

// İstemci açılışta bir kez sorar; ikinci çağrı false döner
#[tauri::command]
pub fn take_recovery_flag() -> bool {
    RECOVERED.swap(false, Ordering::SeqCst)
}

#[cfg(not(windows))]
pub fn attach(_webview: &tauri::Webview) {}

// Ana web görünümü yüklenmeye başladığında çağrılır (lib.rs on_page_load)
#[cfg(windows)]
pub fn attach(webview: &tauri::Webview) {
    static HANDLER_SET: AtomicBool = AtomicBool::new(false);
    let register = !HANDLER_SET.swap(true, Ordering::SeqCst);
    let app = tauri::Manager::app_handle(webview).clone();
    let _ = webview.with_webview(move |platform| unsafe {
        let Ok(core) = platform.controller().CoreWebView2() else { return };
        let mut pid = 0u32;
        if core.BrowserProcessId(&mut pid).is_ok() && pid != 0 {
            std::thread::spawn(move || job::guard_tree(pid));
        }
        if register {
            register_process_failed(&core, app);
        }
    });
}

#[cfg(windows)]
unsafe fn register_process_failed(
    core: &webview2_com::Microsoft::Web::WebView2::Win32::ICoreWebView2,
    app: tauri::AppHandle,
) {
    use webview2_com::Microsoft::Web::WebView2::Win32::*;
    let handler = webview2_com::ProcessFailedEventHandler::create(Box::new(move |sender, args| {
        let Some(args) = args else { return Ok(()) };
        let mut kind = COREWEBVIEW2_PROCESS_FAILED_KIND::default();
        args.ProcessFailedKind(&mut kind)?;
        if kind == COREWEBVIEW2_PROCESS_FAILED_KIND_BROWSER_PROCESS_EXITED {
            restart_after_browser_crash(&app);
        } else if kind == COREWEBVIEW2_PROCESS_FAILED_KIND_RENDER_PROCESS_EXITED
            || kind == COREWEBVIEW2_PROCESS_FAILED_KIND_RENDER_PROCESS_UNRESPONSIVE
        {
            // Yenileme on_page_load(Started) ile yayın yakalamayı da kapatır; ses kanalına istemci geri girer
            if let Some(webview) = sender {
                webview.Reload()?;
            }
        }
        // GPU ve yardımcı süreçleri WebView2 kendisi yeniden başlatır; iframe çökmeleri sayfayı etkilemez
        Ok(())
    }));
    let mut token = Default::default();
    if let Err(error) = core.add_ProcessFailed(&handler, &mut token) {
        eprintln!("[duckie] ProcessFailed dinleyicisi eklenemedi: {error}");
    }
}

// Tarayıcı süreci ölünce bu süreçteki web görünümleri kurtarılamaz; tauri-plugin-process restart() ile
// aynı yol izlenir, yalnızca istemciye kurtarma olduğunu bildiren argüman eklenir.
// shortcut: art arda çökmelerde yeniden başlatma döngüsü sınırlanmıyor; sık görülürse sayaç eklenmeli.
#[cfg(windows)]
fn restart_after_browser_crash(app: &tauri::AppHandle) {
    app.cleanup_before_exit();
    if let Ok(exe) = std::env::current_exe() {
        let args = std::env::args().skip(1).filter(|arg| arg != RECOVERED_ARG);
        let _ = std::process::Command::new(exe).args(args).arg(RECOVERED_ARG).spawn();
    }
    std::process::exit(0);
}

#[cfg(windows)]
mod job {
    use std::ffi::c_void;
    use std::sync::OnceLock;

    #[repr(C)]
    #[derive(Default)]
    struct BasicLimit {
        per_process_user_time_limit: i64,
        per_job_user_time_limit: i64,
        limit_flags: u32,
        minimum_working_set_size: usize,
        maximum_working_set_size: usize,
        active_process_limit: u32,
        affinity: usize,
        priority_class: u32,
        scheduling_class: u32,
    }
    #[repr(C)]
    #[derive(Default)]
    struct ExtendedLimit {
        basic: BasicLimit,
        io_counters: [u64; 6],
        process_memory_limit: usize,
        job_memory_limit: usize,
        peak_process_memory_used: usize,
        peak_job_memory_used: usize,
    }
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
        fn CreateJobObjectW(attributes: *const c_void, name: *const u16) -> *mut c_void;
        fn SetInformationJobObject(job: *mut c_void, class: i32, info: *const c_void, length: u32) -> i32;
        fn AssignProcessToJobObject(job: *mut c_void, process: *mut c_void) -> i32;
        fn OpenProcess(access: u32, inherit_handle: i32, process_id: u32) -> *mut c_void;
        fn CloseHandle(handle: *mut c_void) -> i32;
        fn CreateToolhelp32Snapshot(flags: u32, process_id: u32) -> *mut c_void;
        fn Process32FirstW(snapshot: *mut c_void, entry: *mut ProcessEntry32W) -> i32;
        fn Process32NextW(snapshot: *mut c_void, entry: *mut ProcessEntry32W) -> i32;
    }

    const JOB_OBJECT_EXTENDED_LIMIT_INFORMATION: i32 = 9;
    const JOB_OBJECT_LIMIT_BREAKAWAY_OK: u32 = 0x0800;
    const JOB_OBJECT_LIMIT_KILL_ON_JOB_CLOSE: u32 = 0x2000;
    const PROCESS_TERMINATE: u32 = 0x0001;
    const PROCESS_SET_QUOTA: u32 = 0x0100;

    // Tutamaç bilerek hiç kapatılmaz: süreç bitince işletim sistemi kapatır, iş de üyelerini sonlandırır
    fn job_handle() -> Option<usize> {
        static JOB: OnceLock<Option<usize>> = OnceLock::new();
        *JOB.get_or_init(|| unsafe {
            let job = CreateJobObjectW(std::ptr::null(), std::ptr::null());
            if job.is_null() {
                return None;
            }
            let mut info = ExtendedLimit::default();
            // BREAKAWAY_OK: açıkça CREATE_BREAKAWAY_FROM_JOB isteyen bir alt süreç başlatılamaz hale gelmesin
            info.basic.limit_flags = JOB_OBJECT_LIMIT_KILL_ON_JOB_CLOSE | JOB_OBJECT_LIMIT_BREAKAWAY_OK;
            let ok = SetInformationJobObject(
                job,
                JOB_OBJECT_EXTENDED_LIMIT_INFORMATION,
                &info as *const ExtendedLimit as *const c_void,
                std::mem::size_of::<ExtendedLimit>() as u32,
            );
            if ok == 0 {
                CloseHandle(job);
                return None;
            }
            Some(job as usize)
        })
    }

    fn process_table() -> Vec<(u32, u32)> {
        let mut table = Vec::new();
        unsafe {
            let snapshot = CreateToolhelp32Snapshot(0x0000_0002, 0);
            if snapshot as isize == -1 {
                return table;
            }
            let mut entry: ProcessEntry32W = std::mem::zeroed();
            entry.dw_size = std::mem::size_of::<ProcessEntry32W>() as u32;
            let mut more = Process32FirstW(snapshot, &mut entry) != 0;
            while more {
                table.push((entry.process_id, entry.parent_process_id));
                more = Process32NextW(snapshot, &mut entry) != 0;
            }
            CloseHandle(snapshot);
        }
        table
    }

    // Kök ve o anda var olan tüm torunları; sonradan doğanlar işi kalıtımla alır
    fn tree(root: u32, table: &[(u32, u32)]) -> Vec<u32> {
        let mut found = vec![root];
        let mut index = 0;
        while index < found.len() {
            let parent = found[index];
            for &(pid, ppid) in table {
                if ppid == parent && pid != parent && !found.contains(&pid) {
                    found.push(pid);
                }
            }
            index += 1;
        }
        found
    }

    pub fn guard_tree(browser_pid: u32) {
        let Some(job) = job_handle() else {
            eprintln!("[duckie] iş nesnesi oluşturulamadı");
            return;
        };
        for pid in tree(browser_pid, &process_table()) {
            unsafe {
                let process = OpenProcess(PROCESS_SET_QUOTA | PROCESS_TERMINATE, 0, pid);
                if process.is_null() {
                    continue;
                }
                // Zaten bu işteyse de başarılı döner; ayrı bir işe kilitliyse sessizce geçilir
                AssignProcessToJobObject(job as *mut c_void, process);
                CloseHandle(process);
            }
        }
    }

    #[cfg(test)]
    mod tests {
        #[test]
        fn tree_collects_descendants_only() {
            let table = [(10, 1), (11, 10), (12, 11), (13, 1), (14, 13)];
            assert_eq!(super::tree(10, &table), vec![10, 11, 12]);
        }
        #[test]
        fn child_tree_is_assigned_to_job() {
            use std::ffi::c_void;
            #[link(name = "kernel32")]
            extern "system" {
                fn IsProcessInJob(process: *mut c_void, job: *mut c_void, result: *mut i32) -> i32;
            }
            // cmd -> ping: ikisi de işe girmeli; test süreci bitince iş kapanır ve ikisi de sonlanır
            let mut child = std::process::Command::new("cmd").args(["/c", "ping -n 30 127.0.0.1 >nul"]).spawn().unwrap();
            std::thread::sleep(std::time::Duration::from_millis(500));
            super::guard_tree(child.id());
            let job = super::job_handle().unwrap() as *mut c_void;
            let mut inside = 0;
            unsafe {
                let process = super::OpenProcess(0x1000, 0, child.id());
                assert!(IsProcessInJob(process, job, &mut inside) != 0);
                super::CloseHandle(process);
            }
            let _ = child.kill();
            assert_eq!(inside, 1);
        }
        #[test]
        fn extended_limit_layout_matches_windows() {
            // JOBOBJECT_EXTENDED_LIMIT_INFORMATION x64 boyutu 144 bayttır
            #[cfg(target_pointer_width = "64")]
            assert_eq!(std::mem::size_of::<super::ExtendedLimit>(), 144);
        }
    }
}
