// Yayının sistem sesi: Duckie'nin kendi çaldığı sesler (sesli sohbetteki kişiler) HARİÇ.
//
// İzleyenin yayından kendi sesini duymaması için Duckie'nin ve WebView2'nin tüm süreçleri ayrılır:
//   1) WebView2'nin tarayıcı süreci Duckie'nin alt süreciyse: tek bir "Duckie ağacı hariç" loopback
//      istemcisi yeter (Windows 10 2004+). Sohbet sesini asıl çalan, WebView2 tarayıcı sürecinin alt
//      süreci olan ses hizmeti (utility) sürecidir: duckie.exe → msedgewebview2 (tarayıcı) →
//      msedgewebview2 (ses hizmeti). EXCLUDE_TARGET_PROCESS_TREE tüm torunları kapsar, o da ayrılır.
//   2) Değilse (WebView2 ayrı bir ağaçta çalışıyorsa): ses çalan her uygulama ayrı ayrı "yalnızca bu
//      uygulama" istemcisiyle yakalanıp karıştırılır; Duckie ve WebView2 ağaçları hiç alınmaz. Sonradan
//      ses çalmaya başlayan uygulamalar 1,5 sn içinde eklenir.
//   3) Tek bir pencere paylaşılıyorsa yalnızca o pencerenin uygulaması (süreç ağacı) yakalanır
//      (INCLUDE_TARGET_PROCESS_TREE). Pencere Duckie'nin ağacındaysa veya Duckie'yi kapsayan bir atasıysa
//      (ör. Gezgin, terminal) ses hiç gönderilmez.
// Eskiden bu yöntemler başarısız olunca hoparlörün tüm çıkışı alınıyordu; sohbet sesleri yayına giriyor
// ve izleyenler kendini duyuyordu. Artık o yola düşülmez: ses ayrılamıyorsa hata bildirilir.
// Süreç bazlı loopback Windows 10 2004 (yapı 19041) ile geldi. Microsoft belgeleri 20348 diyor; OBS uygulama
// yakalaması ve Vesktop 19041+ ile çalışıyor. Daha eski yapıda istemci hiç açılmaz, ses kapalı kalır.

use std::collections::{HashMap, HashSet, VecDeque};
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::{Arc, Mutex};
use std::time::{Duration, Instant};
use tauri::ipc::{Channel, InvokeResponseBody};
use wasapi::{initialize_mta, AudioClient, DeviceEnumerator, Direction, SampleType, StreamMode, WaveFormat};
use windows::Win32::Foundation::CloseHandle;
use windows::Win32::System::Diagnostics::ToolHelp::{CreateToolhelp32Snapshot, Process32FirstW, Process32NextW, PROCESSENTRY32W, TH32CS_SNAPPROCESS};

const RATE: usize = 48_000;
const CHANNELS: usize = 2;
const CHUNK_FRAMES: usize = RATE / 50; // 20 ms
const MAX_BUFFERED: usize = RATE * CHANNELS * 3 / 10; // kaynak başına en çok 300 ms
const MIN_PROCESS_LOOPBACK_BUILD: u32 = 19041;

#[repr(C)]
struct OsVersionInfo {
    size: u32,
    major: u32,
    minor: u32,
    build: u32,
    platform: u32,
    csd: [u16; 128],
}

#[link(name = "ntdll")]
extern "system" {
    fn RtlGetVersion(info: *mut OsVersionInfo) -> i32;
}

// Gerçek Windows yapı numarası (GetVersionEx uyumluluk katmanından etkilenmez); okunamazsa 0
fn windows_build() -> u32 {
    let mut info = OsVersionInfo { size: std::mem::size_of::<OsVersionInfo>() as u32, major: 0, minor: 0, build: 0, platform: 0, csd: [0; 128] };
    if unsafe { RtlGetVersion(&mut info) } == 0 { info.build } else { 0 }
}

// Süreç tablosu: kimlik → üst süreç
fn process_parents() -> HashMap<u32, u32> {
    process_table().into_iter().map(|(pid, (parent, _))| (pid, parent)).collect()
}

// Süreç tablosu: kimlik → (üst süreç, küçük harfli dosya adı)
fn process_table() -> HashMap<u32, (u32, String)> {
    let mut table = HashMap::new();
    unsafe {
        let Ok(snapshot) = CreateToolhelp32Snapshot(TH32CS_SNAPPROCESS, 0) else { return table };
        let mut entry = PROCESSENTRY32W { dwSize: std::mem::size_of::<PROCESSENTRY32W>() as u32, ..Default::default() };
        if Process32FirstW(snapshot, &mut entry).is_ok() {
            loop {
                let len = entry.szExeFile.iter().position(|&c| c == 0).unwrap_or(entry.szExeFile.len());
                let name = String::from_utf16_lossy(&entry.szExeFile[..len]).to_lowercase();
                table.insert(entry.th32ProcessID, (entry.th32ParentProcessID, name));
                if Process32NextW(snapshot, &mut entry).is_err() { break; }
            }
        }
        let _ = CloseHandle(snapshot);
    }
    table
}

// Bir sürecin kendisi ve tüm alt süreçleri
fn tree(parents: &HashMap<u32, u32>, root: u32) -> HashSet<u32> {
    let mut set = HashSet::from([root]);
    let mut changed = true;
    while changed {
        changed = false;
        for (&pid, &parent) in parents {
            if pid != parent && set.contains(&parent) && set.insert(pid) { changed = true; }
        }
    }
    set
}

fn is_descendant(parents: &HashMap<u32, u32>, pid: u32, ancestors: &HashSet<u32>) -> bool {
    let mut current = pid;
    for _ in 0..64 {
        let Some(&parent) = parents.get(&current) else { return false };
        if parent == 0 || parent == current { return false; }
        if ancestors.contains(&parent) { return true; }
        current = parent;
    }
    false
}

fn send_info(channel: &Channel<InvokeResponseBody>, mode: &str) -> Result<(), String> {
    channel
        .send(InvokeResponseBody::Json(format!("{{\"sampleRate\":{RATE},\"channels\":{CHANNELS},\"mode\":\"{mode}\"}}")))
        .map_err(|error| error.to_string())
}

fn open_client(process_id: u32, include_tree: bool) -> Result<(AudioClient, wasapi::Handle, wasapi::AudioCaptureClient), String> {
    let format = WaveFormat::new(32, 32, SampleType::Float, RATE, CHANNELS, None);
    let mut client = AudioClient::new_application_loopback_client(process_id, include_tree).map_err(|error| error.to_string())?;
    let mode = StreamMode::EventsShared { autoconvert: true, buffer_duration_hns: 200_000 };
    client.initialize_client(&format, Direction::Capture, mode, None).map_err(|error| error.to_string())?;
    let event = client.set_get_eventhandle().map_err(|error| error.to_string())?;
    let capture = client.get_audiocaptureclient().map_err(|error| error.to_string())?;
    client.start_stream().map_err(|error| error.to_string())?;
    Ok((client, event, capture))
}

// window_pid: tek pencere paylaşılıyorsa o pencerenin süreci (GetWindowThreadProcessId; 0 = bulunamadı)
pub fn run(stop: Arc<AtomicBool>, channel: Channel<InvokeResponseBody>, browser_pid: Option<u32>, window_pid: Option<u32>) -> Result<(), String> {
    let build = windows_build();
    if build != 0 && build < MIN_PROCESS_LOOPBACK_BUILD {
        return Err(format!("Bu Windows sürümü (yapı {build}) uygulama sesini ayrı yakalayamıyor; yayın sesi için Windows 10 2004 veya üstü gerekli."));
    }
    let _ = initialize_mta();
    // Ses yakalama MMCSS "Pro Audio" sınıfında: oyun yükünde kopma/çatırtı olmasın
    let _mmcss = crate::wgc_capture::MmcssGuard::new("Pro Audio", 0);
    // Kendi sürecimiz: WebView2 tarayıcı süreci bunun alt süreci, sohbet sesini çalan ses hizmeti de onun alt süreci
    let own = std::process::id();
    let table = process_table();
    let parents: HashMap<u32, u32> = table.iter().map(|(&pid, (parent, _))| (pid, *parent)).collect();
    let own_tree = tree(&parents, own);
    let browser_inside = match browser_pid {
        Some(pid) => own_tree.contains(&pid),
        // Kimlik alınamadıysa WebView2 sürecinin Duckie ağacında olduğu süreç adından doğrulanır;
        // eskiden körü körüne "içeride" sayılıyordu, ağaç dışındaysa sohbet sesi yayına sızıyordu.
        None => own_tree.iter().any(|pid| table.get(pid).is_some_and(|(_, name)| name == "msedgewebview2.exe")),
    };
    if let Some(pid) = window_pid {
        // Pencerenin ağacı Duckie'yi veya WebView2'yi içeriyorsa (pencere Duckie'nin kendisi ya da onu başlatan bir
        // ata) "bu uygulama" yakalaması sohbet seslerini de alır: ses gönderilmez.
        let candidate = HashSet::from([pid]);
        let browser_tree = browser_pid.map(|browser| tree(&parents, browser)).unwrap_or_default();
        let unsafe_target = pid == 0
            || own_tree.contains(&pid)
            || browser_tree.contains(&pid)
            || is_descendant(&parents, own, &candidate)
            || browser_pid.is_some_and(|browser| is_descendant(&parents, browser, &candidate));
        if unsafe_target {
            return Err("Paylaşılan pencerenin sesi sesli sohbetten ayrılamıyor; yayına ses eklenmedi.".into());
        }
        let (client, event, capture) = open_client(pid, true)?;
        send_info(&channel, "window")?;
        return pump(client, event, capture, stop, channel);
    }
    if browser_inside {
        return run_excluding(own, stop, channel);
    }
    let Some(browser) = browser_pid else {
        return Err("Sesli sohbetin çalındığı süreç bulunamadı; sohbet sesleri yayından ayrılamıyor.".into());
    };
    run_including_others(own, browser, stop, channel)
}

// 1) Duckie ağacı hariç her şey (tek istemci)
fn run_excluding(own: u32, stop: Arc<AtomicBool>, channel: Channel<InvokeResponseBody>) -> Result<(), String> {
    let (client, event, capture) = open_client(own, false)?;
    send_info(&channel, "exclude")?;
    pump(client, event, capture, stop, channel)
}

// Tek istemcinin PCM'ini 20 ms'lik parçalarla arayüze aktar
fn pump(client: AudioClient, event: wasapi::Handle, capture: wasapi::AudioCaptureClient, stop: Arc<AtomicBool>, channel: Channel<InvokeResponseBody>) -> Result<(), String> {
    let format_align = 4 * CHANNELS;
    let chunk = CHUNK_FRAMES * format_align;
    let mut queue: VecDeque<u8> = VecDeque::with_capacity(chunk * 4);
    while !stop.load(Ordering::Relaxed) {
        let _ = event.wait_for_event(100);
        if capture.read_from_device_to_deque(&mut queue).is_err() { break; }
        while queue.len() >= chunk {
            let block: Vec<u8> = queue.drain(..chunk).collect();
            if channel.send(InvokeResponseBody::Raw(block)).is_err() {
                let _ = client.stop_stream();
                return Ok(());
            }
        }
    }
    let _ = client.stop_stream();
    Ok(())
}

struct Source {
    buffer: Arc<Mutex<VecDeque<f32>>>,
    alive: Arc<AtomicBool>,
}

// 2) Ses çalan her uygulamayı ayrı yakala ve karıştır (Duckie ve WebView2 ağaçları hariç)
fn run_including_others(own: u32, browser: u32, stop: Arc<AtomicBool>, channel: Channel<InvokeResponseBody>) -> Result<(), String> {
    // Bu Windows'ta uygulama bazlı yakalama çalışıyor mu? Kendi sürecimizle dene.
    drop(open_client(own, true)?);
    send_info(&channel, "include")?;
    let mut sources: HashMap<u32, Source> = HashMap::new();
    let mut last_scan = Instant::now() - Duration::from_secs(10);
    let tick = Duration::from_millis(20);
    let mut next = Instant::now();
    while !stop.load(Ordering::Relaxed) {
        if last_scan.elapsed() > Duration::from_millis(1500) {
            last_scan = Instant::now();
            let parents = process_parents();
            let mut excluded = tree(&parents, own);
            excluded.extend(tree(&parents, browser));
            sources.retain(|_, source| source.alive.load(Ordering::Relaxed));
            for pid in audio_session_pids() {
                if pid == 0 || excluded.contains(&pid) || sources.contains_key(&pid) { continue; }
                // "Bu uygulama ve alt süreçleri" yakalaması, Duckie'nin veya WebView2'nin ATASI olan bir süreçte
                // (ör. explorer.exe, başlatıcı, terminal) sohbet seslerini de içerir: böyle süreçler hiç alınmaz.
                let candidate = HashSet::from([pid]);
                if is_descendant(&parents, own, &candidate) || is_descendant(&parents, browser, &candidate) { continue; }
                // Aynı uygulamanın alt süreci zaten kaynağın ağacındaysa iki kez alma
                let included: HashSet<u32> = sources.keys().copied().collect();
                if is_descendant(&parents, pid, &included) { continue; }
                sources.insert(pid, start_source(pid, stop.clone()));
            }
        }
        next += tick;
        let now = Instant::now();
        if next > now { std::thread::sleep(next - now); } else { next = now; }
        let mut mix = vec![0f32; CHUNK_FRAMES * CHANNELS];
        for source in sources.values() {
            if let Ok(mut buffer) = source.buffer.lock() {
                let take = buffer.len().min(mix.len());
                for (index, sample) in buffer.drain(..take).enumerate() { mix[index] += sample; }
            }
        }
        let mut bytes = Vec::with_capacity(mix.len() * 4);
        for sample in mix { bytes.extend_from_slice(&sample.clamp(-1.0, 1.0).to_le_bytes()); }
        if channel.send(InvokeResponseBody::Raw(bytes)).is_err() { break; }
    }
    Ok(())
}

// Varsayılan hoparlörde ses oturumu olan süreçler
fn audio_session_pids() -> Vec<u32> {
    let mut pids = Vec::new();
    let Ok(enumerator) = DeviceEnumerator::new() else { return pids };
    let Ok(device) = enumerator.get_default_device(Direction::Render) else { return pids };
    let Ok(manager) = device.get_iaudiosessionmanager() else { return pids };
    let Ok(sessions) = manager.get_audiosessionenumerator() else { return pids };
    let count = sessions.get_count().unwrap_or(0);
    for index in 0..count {
        if let Ok(session) = sessions.get_session(index) {
            if let Ok(pid) = session.get_process_id() { if !pids.contains(&pid) { pids.push(pid); } }
        }
    }
    pids
}

fn start_source(pid: u32, stop: Arc<AtomicBool>) -> Source {
    let buffer = Arc::new(Mutex::new(VecDeque::with_capacity(MAX_BUFFERED)));
    let alive = Arc::new(AtomicBool::new(true));
    let (thread_buffer, thread_alive) = (buffer.clone(), alive.clone());
    std::thread::spawn(move || {
        let _ = initialize_mta();
        let _mmcss = crate::wgc_capture::MmcssGuard::new("Pro Audio", 0);
        let result = (|| -> Result<(), String> {
            let (client, event, capture) = open_client(pid, true)?;
            let mut queue: VecDeque<u8> = VecDeque::new();
            while !stop.load(Ordering::Relaxed) {
                let _ = event.wait_for_event(100);
                if capture.read_from_device_to_deque(&mut queue).is_err() { break; }
                // Yalnızca tam stereo kareler (2 x f32); yarım kare kanalları kaydırır
                let usable = queue.len() / 8 * 8;
                if usable == 0 { continue; }
                let bytes: Vec<u8> = queue.drain(..usable).collect();
                if let Ok(mut buffer) = thread_buffer.lock() {
                    for sample in bytes.chunks_exact(4) { buffer.push_back(f32::from_le_bytes([sample[0], sample[1], sample[2], sample[3]])); }
                    // Gecikme birikmesin: en eski örnekleri at
                    while buffer.len() > MAX_BUFFERED { buffer.pop_front(); }
                }
            }
            let _ = client.stop_stream();
            Ok(())
        })();
        if let Err(error) = result { eprintln!("[duckie] {pid} sesi yakalanamadı: {error}"); }
        thread_alive.store(false, Ordering::Relaxed);
    });
    Source { buffer, alive }
}
