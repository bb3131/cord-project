// Windows Graphics Capture (WGC) ile ekran / pencere yakalama.
//
// Eski yöntem (GDI BitBlt / PrintWindow + tek iş parçacığında JPEG) 1080p'de kare başına 40–80 ms
// sürüyordu; seçilen kare hızına ulaşamıyor, yayın takılıyordu. WGC kareleri doğrudan GPU'dan,
// ekranın yenilenme hızında verir (Discord ve OBS'nin kullandığı yöntem).
//
// Asıl yol (düşük işlemci yükü):
//   * ölçekleme ve BGRA -> NV12 dönüşümü GPU'da (D3D11 VideoProcessor) yapılır,
//   * CPU'ya yalnızca NV12 kare okunur (1080p'de ~3 MB) ve doğrudan WebView2'nin paylaşılan
//     belleğine (CreateSharedBuffer) yazılır; JPEG kodlama / çözme ve IPC kopyası yoktur,
//   * arayüz `sharedbufferreceived` olayında kareyi VideoFrame olarak alır.
// Her tamponun sonunda bir bayrak vardır: Rust kareyi yazınca 1 yapar, arayüz kareyi kopyalayınca 0 yapar.
// Boş tampon yoksa kare atlanır (gecikme birikmez).
//
// Yedek yol (eski WebView2 çalışma zamanı veya GPU dönüştürücüsü yoksa): kare BGRA okunur, birden çok iş
// parçacığında ölçeklenip JPEG kodlanır ve Tauri kanalıyla gönderilir. Her JPEG kare "DK" + 2 boş bayt +
// sıra numarası (u32, little endian) başlığı taşır; arayüz sıra numarasıyla eski kalan kareleri atar.
//
// GPU'yu yoğun kullanan bir oyun veya video açıkken takılmamak için:
//   * kareler yalnızca seçilen kare hızında işlenir; arada gelenler GPU'ya hiç dokunmadan atılır
//     (Windows 11 24H2+: MinUpdateInterval ile Windows fazla kareyi hiç üretmez),
//   * GPU'dan okuma bekletmez: 3 staging dokusu sırayla kullanılır, kare GPU'da bitince (DO_NOT_WAIT) okunur.
//     Eskiden Map, kopyalamanın hemen ardından çağrılıyor ve GPU oyunla meşgulken yakalama iş parçacığı
//     onlarca ms bekliyordu,
//   * yakalama aygıtının GPU iş önceliği yükseltilir (oyunun önceliğine dokunulmaz), iş parçacığı MMCSS
//     "Capture" görevine alınır,
//   * arayüz iş parçacığına aynı anda en çok bir kare gönderimi bekler; meşgulse yeni kare GPU işinden önce atılır.

use std::collections::VecDeque;
use std::ffi::c_void;
use std::mem::ManuallyDrop;
use std::sync::atomic::{AtomicBool, AtomicU32, Ordering};
use std::sync::mpsc::{sync_channel, Receiver, SyncSender, TrySendError};
use std::sync::{Arc, Mutex};
use std::thread::JoinHandle;
use std::time::{Duration, Instant};
use tauri::ipc::{Channel, InvokeResponseBody};
use webview2_com::Microsoft::Web::WebView2::Win32::{
    ICoreWebView2Environment12, ICoreWebView2SharedBuffer, ICoreWebView2_17, COREWEBVIEW2_SHARED_BUFFER_ACCESS_READ_WRITE,
};
use windows::core::{factory, Interface, PCWSTR};
use windows::Foundation::TimeSpan;
use windows::Graphics::Capture::{Direct3D11CaptureFrame, Direct3D11CaptureFramePool, GraphicsCaptureItem, GraphicsCaptureSession};
use windows::Graphics::DirectX::Direct3D11::IDirect3DDevice;
use windows::Graphics::DirectX::DirectXPixelFormat;
use windows::Graphics::SizeInt32;
use windows::Win32::Foundation::{HMODULE, HWND, POINT};
use windows::Win32::Graphics::Direct3D::D3D_DRIVER_TYPE_HARDWARE;
use windows::Win32::Graphics::Direct3D11::{
    D3D11CreateDevice, ID3D11Device, ID3D11DeviceContext, ID3D11Texture2D, ID3D11VideoContext, ID3D11VideoContext1, ID3D11VideoDevice,
    ID3D11VideoProcessor, ID3D11VideoProcessorInputView, ID3D11VideoProcessorOutputView, D3D11_BIND_RENDER_TARGET, D3D11_BIND_SHADER_RESOURCE,
    D3D11_BOX, D3D11_CPU_ACCESS_READ, D3D11_CREATE_DEVICE_BGRA_SUPPORT, D3D11_CREATE_DEVICE_FLAG, D3D11_CREATE_DEVICE_VIDEO_SUPPORT,
    D3D11_MAPPED_SUBRESOURCE, D3D11_MAP_FLAG_DO_NOT_WAIT, D3D11_MAP_READ, D3D11_SDK_VERSION, D3D11_TEX2D_VPIV, D3D11_TEX2D_VPOV, D3D11_TEXTURE2D_DESC, D3D11_USAGE,
    D3D11_USAGE_DEFAULT, D3D11_USAGE_STAGING, D3D11_VIDEO_FRAME_FORMAT_PROGRESSIVE, D3D11_VIDEO_PROCESSOR_CONTENT_DESC,
    D3D11_VIDEO_PROCESSOR_INPUT_VIEW_DESC, D3D11_VIDEO_PROCESSOR_INPUT_VIEW_DESC_0, D3D11_VIDEO_PROCESSOR_OUTPUT_VIEW_DESC,
    D3D11_VIDEO_PROCESSOR_OUTPUT_VIEW_DESC_0, D3D11_VIDEO_PROCESSOR_STREAM, D3D11_VIDEO_USAGE_OPTIMAL_SPEED, D3D11_VPIV_DIMENSION_TEXTURE2D,
    D3D11_VPOV_DIMENSION_TEXTURE2D,
};
use windows::Win32::Graphics::Dxgi::Common::{
    DXGI_COLOR_SPACE_RGB_FULL_G22_NONE_P709, DXGI_COLOR_SPACE_YCBCR_STUDIO_G22_LEFT_P709, DXGI_FORMAT, DXGI_FORMAT_B8G8R8A8_UNORM,
    DXGI_FORMAT_NV12, DXGI_RATIONAL, DXGI_SAMPLE_DESC,
};
use windows::Win32::Graphics::Dxgi::{IDXGIAdapter, IDXGIDevice, DXGI_ERROR_WAS_STILL_DRAWING};
use windows::Win32::Graphics::Gdi::{MonitorFromPoint, MONITOR_DEFAULTTONEAREST};
use windows::Win32::System::WinRT::Direct3D11::{CreateDirect3D11DeviceFromDXGIDevice, IDirect3DDxgiInterfaceAccess};
use windows::Win32::System::WinRT::Graphics::Capture::IGraphicsCaptureItemInterop;
use windows::Win32::System::WinRT::{RoInitialize, RO_INIT_MULTITHREADED};
use windows::Win32::UI::WindowsAndMessaging::{GetForegroundWindow, GetWindowThreadProcessId, IsWindow};

// İmzalar lib.rs'tekiyle aynı (clashing_extern_declarations uyarısı olmasın)
#[link(name = "kernel32")]
extern "system" {
    fn OpenProcess(access: u32, inherit_handle: i32, process_id: u32) -> *mut c_void;
    fn QueryFullProcessImageNameW(process: *mut c_void, flags: u32, exe_name: *mut u16, size: *mut u32) -> i32;
    fn CloseHandle(handle: *mut c_void) -> i32;
}

#[link(name = "avrt")]
extern "system" {
    fn AvSetMmThreadCharacteristicsW(task: *const u16, task_index: *mut u32) -> *mut c_void;
    fn AvSetMmThreadPriority(handle: *mut c_void, priority: i32) -> i32;
    fn AvRevertMmThreadCharacteristics(handle: *mut c_void) -> i32;
}

// İş parçacığını bir MMCSS görevine alır; düşünce geri alır. Yakalama: "Capture" + görev içinde düşük öncelik
// (AVRT_PRIORITY_LOW = -1): kare zamanında alınır ama oyunun iş parçacıklarıyla yarışmaz.
// Sistem sesi iş parçacığı için: MmcssGuard::new("Pro Audio", 0)
pub(crate) struct MmcssGuard(*mut c_void);

impl MmcssGuard {
    pub(crate) fn new(task: &str, priority: i32) -> Self {
        let task: Vec<u16> = task.encode_utf16().chain(std::iter::once(0)).collect();
        let mut index = 0u32;
        let handle = unsafe { AvSetMmThreadCharacteristicsW(task.as_ptr(), &mut index) };
        if !handle.is_null() && priority != 0 { unsafe { AvSetMmThreadPriority(handle, priority) }; }
        MmcssGuard(handle)
    }
}

impl Drop for MmcssGuard {
    fn drop(&mut self) {
        if !self.0.is_null() { unsafe { AvRevertMmThreadCharacteristics(self.0) }; }
    }
}

// Dizi/film oynatan uygulamalar: kopya korumalı içerik bunlarda siyah yakalanır
const MEDIA_APPS: &[&str] = &[
    "chrome.exe", "msedge.exe", "firefox.exe", "opera.exe", "opera_gx.exe", "brave.exe", "vivaldi.exe", "yandex.exe",
    "applicationframehost.exe", "netflix.exe", "vlc.exe", "mpc-hc.exe", "mpc-hc64.exe", "mpc-be.exe", "mpc-be64.exe",
    "potplayer.exe", "potplayer64.exe", "potplayermini.exe", "potplayermini64.exe", "wmplayer.exe", "microsoft.media.player.exe",
    "video.ui.exe", "disneyplus.exe", "primevideo.exe",
];

fn is_media_window(hwnd: HWND) -> bool {
    unsafe {
        let mut pid = 0u32;
        GetWindowThreadProcessId(hwnd, Some(&mut pid));
        if pid == 0 { return false; }
        // PROCESS_QUERY_LIMITED_INFORMATION
        let process = OpenProcess(0x1000, 0, pid);
        if process.is_null() { return false; }
        let mut buffer = [0u16; 520];
        let mut size = buffer.len() as u32;
        let ok = QueryFullProcessImageNameW(process, 0, buffer.as_mut_ptr(), &mut size) != 0;
        CloseHandle(process);
        if !ok { return false; }
        let path = String::from_utf16_lossy(&buffer[..size as usize]).to_lowercase();
        let name = path.rsplit('\\').next().unwrap_or("");
        MEDIA_APPS.contains(&name)
    }
}

// Ortadaki bölgenin (kenarlardan %20 içeride) Y değerleri koyu ve neredeyse sabit mi. Kopya korumalı video
// yakalamada siyah gelir; pencerenin geri kalanı (sekme çubuğu vb.) görünse de video alanı ortadadır.
fn center_is_blank(y_plane: &[u8], pitch: usize, width: usize, height: usize) -> bool {
    if width < 10 || height < 10 || y_plane.len() < pitch * height { return false; }
    let (mut low, mut high) = (u8::MAX, 0u8);
    for row_step in 0..9 {
        let row = height / 5 + row_step * (height * 3 / 5) / 8;
        let line = &y_plane[row.min(height - 1) * pitch..];
        for column_step in 0..48 {
            let value = line[(width / 5 + column_step * (width * 3 / 5) / 47).min(width - 1)];
            low = low.min(value);
            high = high.max(value);
        }
    }
    // Sınırlı aralıkta siyah = 16; gerçek karanlık sahnelerde gren / sıkıştırma gürültüsü bu farkı aşar
    high <= 24 && high - low <= 4
}

#[cfg(test)]
mod tests {
    use super::center_is_blank;

    #[test]
    fn blank_detection() {
        let (width, height, pitch) = (64usize, 48usize, 80usize);
        let mut plane = vec![16u8; pitch * height];
        assert!(center_is_blank(&plane, pitch, width, height));
        for row in 0..height { for column in width / 4..width * 3 / 4 { plane[row * pitch + column] = (row * 3 + column) as u8; } }
        assert!(!center_is_blank(&plane, pitch, width, height));
        // Kenarlar parlak, orta siyah (pencerede oynayan korumalı video)
        let mut windowed = vec![200u8; pitch * height];
        for row in height / 5..height * 4 / 5 + 1 { for column in width / 5..width * 4 / 5 + 1 { windowed[row * pitch + column] = 16; } }
        assert!(center_is_blank(&windowed, pitch, width, height));
    }
}

pub enum WgcTarget {
    Monitor { center_x: i32, center_y: i32 },
    Window(isize),
}

// İşlemci zorlanınca arayüzün koyduğu üst sınırlar (0 = sınır yok). Yeni yakalama başlarken sıfırlanır.
static FPS_LIMIT: AtomicU32 = AtomicU32::new(0);
static HEIGHT_LIMIT: AtomicU32 = AtomicU32::new(0);

pub fn set_limits(fps: u32, max_height: u32) {
    FPS_LIMIT.store(fps, Ordering::Relaxed);
    HEIGHT_LIMIT.store(max_height, Ordering::Relaxed);
}

fn limited(selected: u32, limit: &AtomicU32, floor: u32) -> u32 {
    match limit.load(Ordering::Relaxed) {
        0 => selected,
        value => selected.min(value.max(floor)),
    }
}

struct Job {
    seq: u32,
    width: u32,
    height: u32,
    pixels: Vec<u8>,
    out_width: u32,
    out_height: u32,
}

// Kaynağı hedef yüksekliğe sığdır (büyütme yok); boyutlar çift sayı olmalı (kodlayıcılar ve NV12 için)
fn output_size(width: u32, height: u32, max_height: u32) -> (u32, u32) {
    let out_height = (height.min(max_height).max(2)) & !1;
    let out_width = (((width as u64 * out_height as u64) / height.max(1) as u64) as u32).max(2) & !1;
    (out_width, out_height)
}

// Çift doğrusal (bilinear) küçültme, BGRA. Sabit noktalı aritmetik; 1440p→1080p birkaç ms. (Yalnızca yedek yol)
fn scale_bgra(src: &[u8], sw: u32, sh: u32, dw: u32, dh: u32) -> Vec<u8> {
    let mut out = vec![0u8; (dw * dh * 4) as usize];
    let x_ratio = ((sw.saturating_sub(1)) << 16) / dw.max(1);
    let y_ratio = ((sh.saturating_sub(1)) << 16) / dh.max(1);
    let stride = (sw * 4) as usize;
    for y in 0..dh {
        let sy = y * y_ratio;
        let y0 = (sy >> 16) as usize;
        let y1 = (y0 + 1).min(sh as usize - 1);
        let fy = sy & 0xffff;
        let row0 = &src[y0 * stride..y0 * stride + stride];
        let row1 = &src[y1 * stride..y1 * stride + stride];
        let out_row = &mut out[(y * dw * 4) as usize..((y + 1) * dw * 4) as usize];
        for x in 0..dw {
            let sx = x * x_ratio;
            let x0 = (sx >> 16) as usize;
            let x1 = (x0 + 1).min(sw as usize - 1);
            let fx = sx & 0xffff;
            for c in 0..4 {
                let a = row0[x0 * 4 + c] as u32;
                let b = row0[x1 * 4 + c] as u32;
                let d = row1[x0 * 4 + c] as u32;
                let e = row1[x1 * 4 + c] as u32;
                let top = (a * (0x10000 - fx) + b * fx) >> 16;
                let bottom = (d * (0x10000 - fx) + e * fx) >> 16;
                out_row[(x * 4) as usize + c] = ((top * (0x10000 - fy) + bottom * fy) >> 16) as u8;
            }
        }
    }
    out
}

fn encoder_worker(jobs: Arc<Mutex<Receiver<Job>>>, channel: Channel<InvokeResponseBody>, quality: u8, failed: Arc<AtomicBool>) {
    loop {
        let job = {
            let guard = match jobs.lock() { Ok(guard) => guard, Err(_) => return };
            match guard.recv() { Ok(job) => job, Err(_) => return }
        };
        let pixels = if job.out_width != job.width || job.out_height != job.height {
            scale_bgra(&job.pixels, job.width, job.height, job.out_width, job.out_height)
        } else {
            job.pixels
        };
        let mut output = Vec::with_capacity((job.out_width * job.out_height / 5) as usize + 8);
        output.extend_from_slice(&[b'D', b'K', 0, 0]);
        output.extend_from_slice(&job.seq.to_le_bytes());
        let encoder = jpeg_encoder::Encoder::new(&mut output, quality);
        if encoder.encode(&pixels, job.out_width as u16, job.out_height as u16, jpeg_encoder::ColorType::Bgra).is_err() {
            continue;
        }
        if channel.send(InvokeResponseBody::Raw(output)).is_err() {
            failed.store(true, Ordering::SeqCst);
            return;
        }
    }
}

// Yedek yolun JPEG kodlayıcı havuzu; yalnızca paylaşılan bellek kullanılamazsa açılır
struct JpegPool {
    sender: Option<SyncSender<Job>>,
    threads: Vec<JoinHandle<()>>,
    failed: Arc<AtomicBool>,
}

impl JpegPool {
    fn start(channel: &Channel<InvokeResponseBody>, max_height: u32) -> Self {
        let quality: u8 = if max_height >= 1440 { 82 } else { 86 };
        let workers = std::thread::available_parallelism().map(|count| count.get()).unwrap_or(4).saturating_sub(1).clamp(2, 4);
        let (sender, receiver) = sync_channel::<Job>(workers);
        let receiver = Arc::new(Mutex::new(receiver));
        let failed = Arc::new(AtomicBool::new(false));
        let threads = (0..workers)
            .map(|_| {
                let (jobs, channel, failed) = (receiver.clone(), channel.clone(), failed.clone());
                std::thread::spawn(move || encoder_worker(jobs, channel, quality, failed))
            })
            .collect();
        JpegPool { sender: Some(sender), threads, failed }
    }

    // false: arayüz kanalı kapandı, yakalama bitmeli
    fn push(&self, job: Job) -> bool {
        match self.sender.as_ref().map(|sender| sender.try_send(job)) {
            Some(Ok(())) | Some(Err(TrySendError::Full(_))) => true,
            _ => false,
        }
    }
}

impl Drop for JpegPool {
    fn drop(&mut self) {
        self.sender = None;
        for thread in self.threads.drain(..) { let _ = thread.join(); }
    }
}

unsafe fn texture(device: &ID3D11Device, width: u32, height: u32, format: DXGI_FORMAT, usage: D3D11_USAGE, bind: u32, cpu: u32) -> windows::core::Result<ID3D11Texture2D> {
    let desc = D3D11_TEXTURE2D_DESC {
        Width: width,
        Height: height,
        MipLevels: 1,
        ArraySize: 1,
        Format: format,
        SampleDesc: DXGI_SAMPLE_DESC { Count: 1, Quality: 0 },
        Usage: usage,
        BindFlags: bind,
        CPUAccessFlags: cpu,
        MiscFlags: 0,
    };
    let mut result: Option<ID3D11Texture2D> = None;
    unsafe { device.CreateTexture2D(&desc, None, Some(&mut result))? };
    result.ok_or_else(windows::core::Error::empty)
}

// GPU'da bekleyen (okunmayı bekleyen) bir kare
#[derive(Clone, Copy)]
struct Pending {
    index: usize,
    seq: u32,
    timestamp: u128,
}

// GPU'da aynı anda en çok bu kadar kare dönüştürülür; hepsi doluysa GPU yetişemiyordur, yeni kare atılır
const STAGING: usize = 3;

// GPU'da ölçekleme + BGRA -> NV12 (BT.709, sınırlı aralık). Boyut değişince yeniden kurulur.
// Ölçekleme ve renk dönüşümü tek VideoProcessorBlt ile, doğrudan hedef boyuta yapılır (çoğu GPU'da video motorunda).
struct Converter {
    in_size: (u32, u32),
    out_size: (u32, u32),
    processor: ID3D11VideoProcessor,
    input: ID3D11Texture2D,
    input_view: ID3D11VideoProcessorInputView,
    output: ID3D11Texture2D,
    output_view: ID3D11VideoProcessorOutputView,
    staging: Vec<ID3D11Texture2D>,
    next_staging: usize,
    in_flight: VecDeque<Pending>,
}

impl Converter {
    unsafe fn new(device: &ID3D11Device, video: &ID3D11VideoDevice, context: &ID3D11VideoContext, in_size: (u32, u32), out_size: (u32, u32)) -> windows::core::Result<Self> {
        unsafe {
            let rate = DXGI_RATIONAL { Numerator: 60, Denominator: 1 };
            let desc = D3D11_VIDEO_PROCESSOR_CONTENT_DESC {
                InputFrameFormat: D3D11_VIDEO_FRAME_FORMAT_PROGRESSIVE,
                InputFrameRate: rate,
                InputWidth: in_size.0,
                InputHeight: in_size.1,
                OutputFrameRate: rate,
                OutputWidth: out_size.0,
                OutputHeight: out_size.1,
                Usage: D3D11_VIDEO_USAGE_OPTIMAL_SPEED,
            };
            let enumerator = video.CreateVideoProcessorEnumerator(&desc)?;
            let processor = video.CreateVideoProcessor(&enumerator, 0)?;
            // WGC dokusu doğrudan kullanılmaz: havuzdaki dokular döner ve içerik alanı dokudan küçük olabilir
            let input = texture(device, in_size.0, in_size.1, DXGI_FORMAT_B8G8R8A8_UNORM, D3D11_USAGE_DEFAULT, (D3D11_BIND_RENDER_TARGET.0 | D3D11_BIND_SHADER_RESOURCE.0) as u32, 0)?;
            let output = texture(device, out_size.0, out_size.1, DXGI_FORMAT_NV12, D3D11_USAGE_DEFAULT, D3D11_BIND_RENDER_TARGET.0 as u32, 0)?;
            let staging = (0..STAGING)
                .map(|_| texture(device, out_size.0, out_size.1, DXGI_FORMAT_NV12, D3D11_USAGE_STAGING, 0, D3D11_CPU_ACCESS_READ.0 as u32))
                .collect::<windows::core::Result<Vec<_>>>()?;
            let input_desc = D3D11_VIDEO_PROCESSOR_INPUT_VIEW_DESC {
                FourCC: 0,
                ViewDimension: D3D11_VPIV_DIMENSION_TEXTURE2D,
                Anonymous: D3D11_VIDEO_PROCESSOR_INPUT_VIEW_DESC_0 { Texture2D: D3D11_TEX2D_VPIV { MipSlice: 0, ArraySlice: 0 } },
            };
            let mut input_view = None;
            video.CreateVideoProcessorInputView(&input, &enumerator, &input_desc, Some(&mut input_view))?;
            let output_desc = D3D11_VIDEO_PROCESSOR_OUTPUT_VIEW_DESC {
                ViewDimension: D3D11_VPOV_DIMENSION_TEXTURE2D,
                Anonymous: D3D11_VIDEO_PROCESSOR_OUTPUT_VIEW_DESC_0 { Texture2D: D3D11_TEX2D_VPOV { MipSlice: 0 } },
            };
            let mut output_view = None;
            video.CreateVideoProcessorOutputView(&output, &enumerator, &output_desc, Some(&mut output_view))?;
            context.VideoProcessorSetStreamFrameFormat(&processor, 0, D3D11_VIDEO_FRAME_FORMAT_PROGRESSIVE);
            context.VideoProcessorSetStreamAutoProcessingMode(&processor, 0, false);
            // Renk alanı açıkça verilmezse sürücü BT.601 seçebiliyor; arayüz VideoFrame'i BT.709 olarak işaretler
            if let Ok(context1) = context.cast::<ID3D11VideoContext1>() {
                context1.VideoProcessorSetStreamColorSpace1(&processor, 0, DXGI_COLOR_SPACE_RGB_FULL_G22_NONE_P709);
                context1.VideoProcessorSetOutputColorSpace1(&processor, DXGI_COLOR_SPACE_YCBCR_STUDIO_G22_LEFT_P709);
            }
            Ok(Converter {
                in_size,
                out_size,
                processor,
                input,
                input_view: input_view.ok_or_else(windows::core::Error::empty)?,
                output,
                output_view: output_view.ok_or_else(windows::core::Error::empty)?,
                staging,
                next_staging: 0,
                in_flight: VecDeque::new(),
            })
        }
    }

    fn gpu_full(&self) -> bool { self.in_flight.len() >= STAGING }

    // Kopyalama + dönüştürme + staging kopyasını GPU kuyruğuna koyar; CPU GPU'yu beklemez.
    // Çağıran önce gpu_full() bakar: GPU önceki kareleri bitirmediyse kare buraya hiç gelmez.
    unsafe fn submit(&mut self, context: &ID3D11DeviceContext, video: &ID3D11VideoContext, source: &ID3D11Texture2D, seq: u32, timestamp: u128) -> windows::core::Result<()> {
        unsafe {
            let (in_width, in_height) = self.in_size;
            let region = D3D11_BOX { left: 0, top: 0, front: 0, right: in_width, bottom: in_height, back: 1 };
            context.CopySubresourceRegion(&self.input, 0, 0, 0, 0, source, 0, Some(&region));
            let mut streams = [D3D11_VIDEO_PROCESSOR_STREAM { Enable: true.into(), pInputSurface: ManuallyDrop::new(Some(self.input_view.clone())), ..Default::default() }];
            let blit = video.VideoProcessorBlt(&self.processor, &self.output_view, 0, &streams);
            ManuallyDrop::drop(&mut streams[0].pInputSurface);
            blit?;
            let index = self.next_staging;
            self.next_staging = (index + 1) % STAGING;
            context.CopyResource(&self.staging[index], &self.output);
            // Komutlar hemen GPU'ya gitsin; yoksa sürücü bir sonraki Map'e kadar biriktirebilir
            context.Flush();
            self.in_flight.push_back(Pending { index, seq, timestamp });
            Ok(())
        }
    }

    // En eski bekleyen kare GPU'da bittiyse (beklemeden, DO_NOT_WAIT) NV12 olarak (Y, ardından UV; satır boşluksuz)
    // `dst(pending)`'nin verdiği adrese yazar. `dst` None dönerse kare atılır. Ok(None): GPU henüz bitirmedi.
    // Dönüş: (kare, yazıldı mı, orta bölge siyah mı)
    unsafe fn read_ready(&mut self, context: &ID3D11DeviceContext, check_blank: bool, dst: impl FnOnce() -> Option<*mut u8>) -> windows::core::Result<Option<(Pending, bool, bool)>> {
        unsafe {
            let Some(pending) = self.in_flight.front().copied() else { return Ok(None) };
            let staging = &self.staging[pending.index];
            let mut mapped = D3D11_MAPPED_SUBRESOURCE::default();
            match context.Map(staging, 0, D3D11_MAP_READ, D3D11_MAP_FLAG_DO_NOT_WAIT.0 as u32, Some(&mut mapped)) {
                Ok(()) => {}
                Err(error) if error.code() == DXGI_ERROR_WAS_STILL_DRAWING => return Ok(None),
                Err(error) => { self.in_flight.pop_front(); return Err(error); }
            }
            self.in_flight.pop_front();
            let (width, height) = (self.out_size.0 as usize, self.out_size.1 as usize);
            let pitch = mapped.RowPitch as usize;
            let source = mapped.pData as *const u8;
            let blank = check_blank && center_is_blank(std::slice::from_raw_parts(source, pitch * height), pitch, width, height);
            let written = match dst() {
                Some(dst) => {
                    // NV12 eşlemesinde UV düzlemi, Y düzleminin (RowPitch x yükseklik) hemen ardından gelir
                    for row in 0..height + height / 2 {
                        std::ptr::copy_nonoverlapping(source.add(row * pitch), dst.add(row * width), width);
                    }
                    true
                }
                None => false,
            };
            context.Unmap(staging, 0);
            Ok(Some((pending, written, blank)))
        }
    }
}

// WebView2 COM nesneleri yalnızca arayüz iş parçacığında (with_webview içinde) kullanılır
struct UiOnly<T>(T);
unsafe impl<T> Send for UiOnly<T> {}

const RING: usize = 3;

// Yeniden kullanılan paylaşılan bellek tamponları. Her tamponun sonundaki 4 baytlık bayrak:
// 1 = kare arayüze gönderildi, 0 = arayüz kareyi kopyaladı, tampon yeniden yazılabilir.
struct SharedRing {
    webview: tauri::Webview,
    buffers: Arc<Mutex<UiOnly<Vec<ICoreWebView2SharedBuffer>>>>,
    slots: Vec<usize>,
    frame_bytes: usize,
    flag_offset: usize,
    next: usize,
    stalled_since: Option<Instant>,
    // Arayüz iş parçacığında henüz çalışmamış bir gönderim var: yenisi kuyruğa eklenmez (kare atılır)
    ui_pending: Arc<AtomicBool>,
}

impl SharedRing {
    fn new(webview: &tauri::Webview, frame_bytes: usize) -> Result<Self, String> {
        let flag_offset = (frame_bytes + 15) & !15;
        let size = (flag_offset + 16) as u64;
        let buffers = Arc::new(Mutex::new(UiOnly(Vec::new())));
        let list = buffers.clone();
        let (sender, receiver) = std::sync::mpsc::channel();
        webview
            .with_webview(move |platform| {
                let Ok(mut list) = list.lock() else { return };
                let result = unsafe {
                    (|| -> windows::core::Result<Vec<usize>> {
                        let core: ICoreWebView2_17 = platform.controller().CoreWebView2()?.cast()?;
                        let environment: ICoreWebView2Environment12 = core.Environment()?.cast()?;
                        let mut slots = Vec::new();
                        for _ in 0..RING {
                            let buffer = environment.CreateSharedBuffer(size)?;
                            let mut pointer = std::ptr::null_mut();
                            buffer.Buffer(&mut pointer)?;
                            list.0.push(buffer);
                            slots.push(pointer as usize);
                        }
                        Ok(slots)
                    })()
                };
                if result.is_err() {
                    for buffer in list.0.drain(..) { unsafe { let _ = buffer.Close(); } }
                }
                let _ = sender.send(result.map_err(|error| error.to_string()));
            })
            .map_err(|error| error.to_string())?;
        let slots = receiver.recv_timeout(Duration::from_secs(3)).map_err(|_| "paylaşılan bellek oluşturulamadı (zaman aşımı)".to_string())??;
        Ok(SharedRing { webview: webview.clone(), buffers, slots, frame_bytes, flag_offset, next: 0, stalled_since: None, ui_pending: Arc::new(AtomicBool::new(false)) })
    }

    fn flag(&self, slot: usize) -> &AtomicU32 {
        unsafe { &*((self.slots[slot] + self.flag_offset) as *const AtomicU32) }
    }

    fn ui_busy(&self) -> bool { self.ui_pending.load(Ordering::Acquire) }

    fn has_free_slot(&self) -> bool { (0..RING).any(|slot| self.flag(slot).load(Ordering::Acquire) == 0) }

    fn free_slot(&mut self) -> Option<usize> {
        if self.ui_busy() { return None; }
        let slot = (0..RING).map(|step| (self.next + step) % RING).find(|slot| self.flag(*slot).load(Ordering::Acquire) == 0)?;
        self.next = (slot + 1) % RING;
        Some(slot)
    }

    fn post(&self, slot: usize, json: String) {
        self.flag(slot).store(1, Ordering::Release);
        self.ui_pending.store(true, Ordering::Release);
        let buffers = self.buffers.clone();
        let flag_address = self.slots[slot] + self.flag_offset;
        let ui_pending = self.ui_pending.clone();
        let posted = self.webview.with_webview(move |platform| {
            ui_pending.store(false, Ordering::Release);
            let Ok(list) = buffers.lock() else { return };
            // Halka kapatıldıysa (boyut değişti) bellek artık geçersiz: dokunma
            let Some(buffer) = list.0.get(slot) else { return };
            let wide: Vec<u16> = json.encode_utf16().chain(std::iter::once(0)).collect();
            let sent = unsafe {
                platform
                    .controller()
                    .CoreWebView2()
                    .and_then(|core| core.cast::<ICoreWebView2_17>())
                    .and_then(|core| core.PostSharedBufferToScript(buffer, COREWEBVIEW2_SHARED_BUFFER_ACCESS_READ_WRITE, PCWSTR(wide.as_ptr())))
            };
            if sent.is_err() {
                unsafe { (*(flag_address as *const AtomicU32)).store(0, Ordering::Release) };
            }
        });
        if posted.is_err() {
            self.flag(slot).store(0, Ordering::Release);
            self.ui_pending.store(false, Ordering::Release);
        }
    }
}

impl Drop for SharedRing {
    fn drop(&mut self) {
        let buffers = self.buffers.clone();
        let _ = self.webview.with_webview(move |_| {
            if let Ok(mut list) = buffers.lock() {
                for buffer in list.0.drain(..) { unsafe { let _ = buffer.Close(); } }
            }
        });
    }
}

// GPU dönüştürücüsü + paylaşılan bellek halkası (asıl yol)
struct SharedPath {
    webview: tauri::Webview,
    video: ID3D11VideoDevice,
    video_context: ID3D11VideoContext,
    converter: Option<Converter>,
    ring: Option<SharedRing>,
    // Meşguliyet yüzünden atılan kareler (toplam); arayüz bunu otomatik kalite ayarında kullanır
    drops: u32,
    // Pencere paylaşımında pencere; ekran paylaşımında None (öndeki pencereye bakılır)
    window: Option<isize>,
    last_blank_check: Instant,
    blank_since: Option<Instant>,
    blank_decided: bool,
    blank: bool,
}

impl SharedPath {
    fn new(webview: tauri::Webview, video: ID3D11VideoDevice, video_context: ID3D11VideoContext, window: Option<isize>) -> Self {
        SharedPath { webview, video, video_context, converter: None, ring: None, drops: 0, window, last_blank_check: Instant::now(), blank_since: None, blank_decided: false, blank: false }
    }

    // Ok(false): GPU, arayüz veya tamponlar meşgul; kare GPU'ya hiç dokunmadan atıldı. Err: bu yol kullanılamıyor.
    fn submit(&mut self, capture: &Capture, source: &ID3D11Texture2D, in_size: (u32, u32), out_size: (u32, u32), seq: u32, timestamp: u128) -> Result<bool, String> {
        if self.converter.as_ref().map_or(true, |converter| converter.in_size != in_size || converter.out_size != out_size) {
            self.converter = None;
            self.converter = Some(unsafe { Converter::new(&capture.device, &self.video, &self.video_context, in_size, out_size) }.map_err(|error| error.to_string())?);
        }
        let frame_bytes = (out_size.0 * out_size.1 * 3 / 2) as usize;
        if self.ring.as_ref().map_or(true, |ring| ring.frame_bytes != frame_bytes) {
            self.ring = None;
            self.ring = Some(SharedRing::new(&self.webview, frame_bytes)?);
        }
        let (Some(converter), Some(ring)) = (self.converter.as_mut(), self.ring.as_mut()) else { return Ok(false) };
        // Arayüz gönderimi hiç çalışmıyorsa (ui_pending takılı kaldı) da aynı yedek yola geçilir; yoksa görüntü sessizce donardı
        if !ring.has_free_slot() || ring.ui_busy() {
            // Arayüz tamponları hiç geri vermiyorsa (dinleyici yok / eski sayfa) yedek yola geç
            let since = *ring.stalled_since.get_or_insert_with(Instant::now);
            if since.elapsed() > Duration::from_secs(4) { return Err("arayüz paylaşılan tamponları geri vermiyor".into()); }
            self.drops = self.drops.wrapping_add(1);
            return Ok(false);
        }
        ring.stalled_since = None;
        if converter.gpu_full() {
            self.drops = self.drops.wrapping_add(1);
            return Ok(false);
        }
        unsafe { converter.submit(&capture.context, &self.video_context, source, seq, timestamp) }.map_err(|error| error.to_string())?;
        Ok(true)
    }

    fn waiting(&self) -> bool { self.converter.as_ref().is_some_and(|converter| !converter.in_flight.is_empty()) }

    // GPU'da biten en eski kareyi arayüze gönderir (bekleme yok)
    fn poll(&mut self, capture: &Capture) -> Result<(), String> {
        let check_blank = self.last_blank_check.elapsed() >= Duration::from_millis(250);
        let (Some(converter), Some(ring)) = (self.converter.as_mut(), self.ring.as_mut()) else { return Ok(()) };
        let mut slot = None;
        let result = unsafe {
            converter.read_ready(&capture.context, check_blank, || {
                slot = ring.free_slot();
                slot.map(|slot| ring.slots[slot] as *mut u8)
            })
        }
        .map_err(|error| error.to_string())?;
        let Some((pending, written, blank_now)) = result else { return Ok(()) };
        let out_size = converter.out_size;
        if check_blank {
            self.last_blank_check = Instant::now();
            if !blank_now {
                (self.blank_since, self.blank_decided, self.blank) = (None, false, false);
            } else if !self.blank_decided && self.blank_since.get_or_insert_with(Instant::now).elapsed() > Duration::from_secs(3) {
                // ~3 sn süren siyah: kaynak tarayıcı / oynatıcıysa içerik büyük olasılıkla kopya korumalıdır
                let window = self.window.unwrap_or_else(|| unsafe { GetForegroundWindow() }.0 as isize);
                self.blank = is_media_window(HWND(window as *mut _));
                self.blank_decided = true;
            }
        }
        let (Some(slot), true) = (slot, written) else {
            self.drops = self.drops.wrapping_add(1);
            return Ok(());
        };
        let json = format!(
            "{{\"duckie\":1,\"seq\":{},\"width\":{},\"height\":{},\"format\":\"NV12\",\"timestamp\":{},\"flag\":{},\"drops\":{},\"blank\":{}}}",
            pending.seq, out_size.0, out_size.1, pending.timestamp, ring.flag_offset, self.drops, u8::from(self.blank)
        );
        ring.post(slot, json);
        Ok(())
    }
}

struct Capture {
    device: ID3D11Device,
    context: ID3D11DeviceContext,
    video: Option<(ID3D11VideoDevice, ID3D11VideoContext)>,
    d3d_device: IDirect3DDevice,
    item: GraphicsCaptureItem,
    pool: Direct3D11CaptureFramePool,
    session: GraphicsCaptureSession,
    pool_size: SizeInt32,
    staging: Option<(ID3D11Texture2D, u32, u32)>,
}

unsafe fn create_device(flags: D3D11_CREATE_DEVICE_FLAG) -> windows::core::Result<(ID3D11Device, ID3D11DeviceContext)> {
    let mut device: Option<ID3D11Device> = None;
    let mut context: Option<ID3D11DeviceContext> = None;
    unsafe {
        D3D11CreateDevice(None::<&IDXGIAdapter>, D3D_DRIVER_TYPE_HARDWARE, HMODULE::default(), flags, None, D3D11_SDK_VERSION, Some(&mut device), None, Some(&mut context))?;
    }
    Ok((device.ok_or_else(windows::core::Error::empty)?, context.ok_or_else(windows::core::Error::empty)?))
}

impl Capture {
    fn new(target: &WgcTarget) -> windows::core::Result<Self> {
        unsafe {
            let _ = RoInitialize(RO_INIT_MULTITHREADED);
            // Video desteği (VideoProcessor) olmadan da çalışabilsin: o durumda yalnızca yedek yol kullanılır
            let (device, context) = create_device(D3D11_CREATE_DEVICE_BGRA_SUPPORT | D3D11_CREATE_DEVICE_VIDEO_SUPPORT)
                .or_else(|_| create_device(D3D11_CREATE_DEVICE_BGRA_SUPPORT))?;
            let video = device.cast::<ID3D11VideoDevice>().ok().zip(context.cast::<ID3D11VideoContext>().ok());
            let dxgi: IDXGIDevice = device.cast()?;
            // Yalnızca bu (yakalama) aygıtının GPU iş önceliği: oyun GPU'yu doldururken kopya/dönüştürme sırada
            // beklemesin (OBS da aynısını yapar). Oyunun önceliği değişmez; olmazsa (yetki/sürücü) önemsiz.
            let _ = dxgi.SetGPUThreadPriority(7);
            let d3d_device: IDirect3DDevice = CreateDirect3D11DeviceFromDXGIDevice(&dxgi)?.cast()?;
            let interop = factory::<GraphicsCaptureItem, IGraphicsCaptureItemInterop>()?;
            let item: GraphicsCaptureItem = match target {
                WgcTarget::Window(hwnd) => interop.CreateForWindow(HWND(*hwnd as *mut _))?,
                WgcTarget::Monitor { center_x, center_y } => {
                    let monitor = MonitorFromPoint(POINT { x: *center_x, y: *center_y }, MONITOR_DEFAULTTONEAREST);
                    interop.CreateForMonitor(monitor)?
                }
            };
            let size = item.Size()?;
            let pool = Direct3D11CaptureFramePool::CreateFreeThreaded(&d3d_device, DirectXPixelFormat::B8G8R8A8UIntNormalized, 2, size)?;
            let session = pool.CreateCaptureSession(&item)?;
            // Sarı çerçeve (Windows 11) ve imleç: başarısız olursa (eski Windows) önemsizdir. İkisi de DWM'nin
            // zaten yaptığı birleştirmenin parçası; kare başına ek maliyetleri ölçülemeyecek kadar küçük.
            let _ = session.SetIsBorderRequired(false);
            let _ = session.SetIsCursorCaptureEnabled(true);
            session.StartCapture()?;
            Ok(Capture { device, context, video, d3d_device, item, pool, session, pool_size: size, staging: None })
        }
    }

    // En yeni kare (varsa): kare nesnesi (işlem bitene kadar tutulmalı), dokusu ve içerik boyutu
    fn latest(&mut self) -> Option<(Direct3D11CaptureFrame, ID3D11Texture2D, u32, u32)> {
        let mut newest = None;
        while let Ok(frame) = self.pool.TryGetNextFrame() {
            newest = Some(frame);
        }
        let frame = newest?;
        let content = frame.ContentSize().ok()?;
        if content.Width < 2 || content.Height < 2 {
            return None;
        }
        // Pencere boyutu değişti: havuzu yeni boyuta göre kur
        if content.Width != self.pool_size.Width || content.Height != self.pool_size.Height {
            let _ = self.pool.Recreate(&self.d3d_device, DirectXPixelFormat::B8G8R8A8UIntNormalized, 2, content);
            self.pool_size = content;
        }
        unsafe {
            let access: IDirect3DDxgiInterfaceAccess = frame.Surface().ok()?.cast().ok()?;
            let texture: ID3D11Texture2D = access.GetInterface().ok()?;
            let mut desc = D3D11_TEXTURE2D_DESC::default();
            texture.GetDesc(&mut desc);
            // NV12 dönüşümü çift boyut ister
            let width = (content.Width as u32).min(desc.Width) & !1;
            let height = (content.Height as u32).min(desc.Height) & !1;
            Some((frame, texture, width, height))
        }
    }

    // Yedek yol: kareyi BGRA olarak okur; satır boşlukları atılmış, sıkı paketlenmiş
    fn read_bgra(&mut self, texture: &ID3D11Texture2D, width: u32, height: u32) -> Option<Vec<u8>> {
        unsafe {
            let needs_new = match &self.staging { Some((_, w, h)) => *w != width || *h != height, None => true };
            if needs_new {
                let staging = texture_for_read(&self.device, width, height)?;
                self.staging = Some((staging, width, height));
            }
            let (staging, _, _) = self.staging.as_ref()?;
            let region = D3D11_BOX { left: 0, top: 0, front: 0, right: width, bottom: height, back: 1 };
            self.context.CopySubresourceRegion(staging, 0, 0, 0, 0, texture, 0, Some(&region));
            let mut mapped = D3D11_MAPPED_SUBRESOURCE::default();
            self.context.Map(staging, 0, D3D11_MAP_READ, 0, Some(&mut mapped)).ok()?;
            let row = (width * 4) as usize;
            let mut pixels = vec![0u8; row * height as usize];
            let source = mapped.pData as *const u8;
            for y in 0..height as usize {
                std::ptr::copy_nonoverlapping(source.add(y * mapped.RowPitch as usize), pixels.as_mut_ptr().add(y * row), row);
            }
            self.context.Unmap(staging, 0);
            Some(pixels)
        }
    }
}

unsafe fn texture_for_read(device: &ID3D11Device, width: u32, height: u32) -> Option<ID3D11Texture2D> {
    unsafe { texture(device, width, height, DXGI_FORMAT_B8G8R8A8_UNORM, D3D11_USAGE_STAGING, 0, D3D11_CPU_ACCESS_READ.0 as u32).ok() }
}

// WGC ile yakalamayı başlatır. Hata dönerse çağıran eski (GDI) yönteme düşer.
// Başarılı olursa yakalama `stop` işaretlenene veya pencere kapanana kadar bu iş parçacığında sürer.
// `webview` verilirse kareler paylaşılan bellekle (NV12) gönderilir; olmazsa JPEG kanalı kullanılır.
pub fn run(
    target: WgcTarget,
    fps: u32,
    max_height: u32,
    stop: Arc<AtomicBool>,
    channel: Channel<InvokeResponseBody>,
    webview: Option<tauri::Webview>,
    ready: std::sync::mpsc::Sender<Result<(), String>>,
) {
    let mut capture = match Capture::new(&target) {
        Ok(capture) => capture,
        Err(error) => { let _ = ready.send(Err(error.to_string())); return; }
    };
    let _ = ready.send(Ok(()));
    set_limits(0, 0);
    let _mmcss = MmcssGuard::new("Capture", -1);
    let window = match target { WgcTarget::Window(hwnd) => Some(hwnd), _ => None };
    let mut shared = match (webview, capture.video.clone()) {
        (Some(webview), Some((video, video_context))) => Some(SharedPath::new(webview, video, video_context, window)),
        _ => None,
    };
    let mut jpeg: Option<JpegPool> = None;
    let started = Instant::now();
    let mut next_tick = Instant::now();
    let mut seq: u32 = 0;
    let mut last_alive_check = Instant::now();
    let mut update_fps = 0;
    while !stop.load(Ordering::Relaxed) && !jpeg.as_ref().is_some_and(|pool| pool.failed.load(Ordering::Relaxed)) {
        // Önce GPU'da biten kareyi gönder (hazır değilse beklemeden geç)
        if let Some(path) = shared.as_mut() {
            if let Err(error) = path.poll(&capture) {
                eprintln!("[duckie] Paylaşılan bellekle kare gönderilemedi, JPEG yoluna geçiliyor: {error}");
                shared = None;
            }
        }
        let fps_now = limited(fps, &FPS_LIMIT, 10).clamp(5, 60);
        if fps_now != update_fps {
            // Windows 11 24H2+: Windows seçilen hızdan fazla kare üretmez (144/240 Hz ekranda boşa kopya olmaz).
            // Aralık %80: saat kaymasında kare kaçırılmasın. Eski Windows'ta hata döner, fazla kareler aşağıda atılır.
            let _ = capture.session.SetMinUpdateInterval(TimeSpan { Duration: 8_000_000 / fps_now as i64 });
            update_fps = fps_now;
        }
        let now = Instant::now();
        if now >= next_tick {
            // Sabit aralıklı saat: işlem süresi ne olursa olsun kareler eşit aralıkla alınır
            next_tick += Duration::from_secs_f64(1.0 / fps_now as f64);
            if next_tick < now { next_tick = now; }
            let height_now = limited(max_height, &HEIGHT_LIMIT, 360);
            // Yalnızca en yeni kare alınır; aradaki kareler GPU işi yapılmadan havuza geri döner
            if let Some((frame, texture, width, height)) = capture.latest() {
                let out_size = output_size(width, height, height_now);
                seq = seq.wrapping_add(1);
                if let Some(path) = shared.as_mut() {
                    if let Err(error) = path.submit(&capture, &texture, (width, height), out_size, seq, started.elapsed().as_micros()) {
                        eprintln!("[duckie] Paylaşılan bellekle kare gönderilemedi, JPEG yoluna geçiliyor: {error}");
                        shared = None;
                    }
                }
                if shared.is_none() {
                    let pool = jpeg.get_or_insert_with(|| JpegPool::start(&channel, max_height));
                    if let Some(pixels) = capture.read_bgra(&texture, width, height) {
                        if !pool.push(Job { seq, width, height, pixels, out_width: out_size.0, out_height: out_size.1 }) { break; }
                    }
                }
                // Kopya komutu kuyrukta; WGC yüzeyi kapatılabilir (OBS de kopyadan hemen sonra kapatır)
                drop(frame);
            }
        }
        // Pencere kapandıysa arayüze bitti bilgisi (boş mesaj) gönder
        if last_alive_check.elapsed() > Duration::from_millis(500) {
            last_alive_check = Instant::now();
            if let Some(hwnd) = window {
                if unsafe { !IsWindow(Some(HWND(hwnd as *mut _))).as_bool() } {
                    let _ = channel.send(InvokeResponseBody::Raw(Vec::new()));
                    break;
                }
            }
        }
        // GPU'da bekleyen kare varsa kısa aralıklarla bak (gecikme birikmesin), yoksa sonraki kareye kadar uyu
        let now = Instant::now();
        let mut wake = next_tick;
        if shared.as_ref().is_some_and(|path| path.waiting()) { wake = wake.min(now + Duration::from_millis(5)); }
        if wake > now { std::thread::sleep(wake - now); }
    }
    // Paylaşılan tamponlar arayüz iş parçacığında kapatılır (SharedRing::drop)
    drop(shared);
    drop(jpeg);
    let _ = capture.item.Size();
}
