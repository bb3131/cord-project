// Windows Graphics Capture (WGC) ile ekran / pencere yakalama.
//
// Eski yöntem (GDI BitBlt / PrintWindow + tek iş parçacığında JPEG) 1080p'de kare başına 40–80 ms
// sürüyordu; seçilen kare hızına ulaşamıyor, yayın takılıyordu. WGC kareleri doğrudan GPU'dan,
// ekranın yenilenme hızında verir (Discord ve OBS'nin kullandığı yöntem). Bu dosya:
//   * kareyi GPU'dan CPU'ya kopyalar (yalnızca yeni kare geldiğinde),
//   * ölçekleme ve JPEG kodlamayı birden çok iş parçacığına dağıtır (kare hızı korunur),
//   * kodlayıcılar yetişemezse bekletmek yerine o kareyi atlar (gecikme birikmez).
// Her kare "DK" + 2 boş bayt + sıra numarası (u32, little endian) başlığıyla gönderilir; arayüz
// sıra numarasıyla eski kalan kareleri atar.

use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::mpsc::{sync_channel, Receiver, TrySendError};
use std::sync::{Arc, Mutex};
use std::time::{Duration, Instant};
use tauri::ipc::{Channel, InvokeResponseBody};
use windows::core::{factory, Interface};
use windows::Graphics::Capture::{Direct3D11CaptureFramePool, GraphicsCaptureItem};
use windows::Graphics::DirectX::Direct3D11::IDirect3DDevice;
use windows::Graphics::DirectX::DirectXPixelFormat;
use windows::Graphics::SizeInt32;
use windows::Win32::Foundation::{HMODULE, HWND, POINT};
use windows::Win32::Graphics::Direct3D::D3D_DRIVER_TYPE_HARDWARE;
use windows::Win32::Graphics::Direct3D11::{
    D3D11CreateDevice, ID3D11Device, ID3D11DeviceContext, ID3D11Texture2D, D3D11_BOX, D3D11_CPU_ACCESS_READ,
    D3D11_CREATE_DEVICE_BGRA_SUPPORT, D3D11_MAPPED_SUBRESOURCE, D3D11_MAP_READ, D3D11_SDK_VERSION, D3D11_TEXTURE2D_DESC,
    D3D11_USAGE_STAGING,
};
use windows::Win32::Graphics::Dxgi::Common::{DXGI_FORMAT_B8G8R8A8_UNORM, DXGI_SAMPLE_DESC};
use windows::Win32::Graphics::Dxgi::{IDXGIAdapter, IDXGIDevice};
use windows::Win32::Graphics::Gdi::{MonitorFromPoint, MONITOR_DEFAULTTONEAREST};
use windows::Win32::System::WinRT::Direct3D11::{CreateDirect3D11DeviceFromDXGIDevice, IDirect3DDxgiInterfaceAccess};
use windows::Win32::System::WinRT::Graphics::Capture::IGraphicsCaptureItemInterop;
use windows::Win32::System::WinRT::{RoInitialize, RO_INIT_MULTITHREADED};
use windows::Win32::UI::WindowsAndMessaging::IsWindow;

pub enum WgcTarget {
    Monitor { center_x: i32, center_y: i32 },
    Window(isize),
}

struct Job {
    seq: u32,
    width: u32,
    height: u32,
    pixels: Vec<u8>,
    out_width: u32,
    out_height: u32,
}

// Kaynağı hedef yüksekliğe sığdır (büyütme yok); boyutlar çift sayı olmalı (kodlayıcılar için)
fn output_size(width: u32, height: u32, max_height: u32) -> (u32, u32) {
    let out_height = (height.min(max_height).max(2)) & !1;
    let out_width = (((width as u64 * out_height as u64) / height.max(1) as u64) as u32).max(2) & !1;
    (out_width, out_height)
}

// Çift doğrusal (bilinear) küçültme, BGRA. Sabit noktalı aritmetik; 1440p→1080p birkaç ms.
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

struct Capture {
    device: ID3D11Device,
    context: ID3D11DeviceContext,
    d3d_device: IDirect3DDevice,
    item: GraphicsCaptureItem,
    pool: Direct3D11CaptureFramePool,
    _session: windows::Graphics::Capture::GraphicsCaptureSession,
    pool_size: SizeInt32,
    staging: Option<(ID3D11Texture2D, u32, u32)>,
}

impl Capture {
    fn new(target: &WgcTarget) -> windows::core::Result<Self> {
        unsafe {
            let _ = RoInitialize(RO_INIT_MULTITHREADED);
            let mut device: Option<ID3D11Device> = None;
            let mut context: Option<ID3D11DeviceContext> = None;
            D3D11CreateDevice(
                None::<&IDXGIAdapter>,
                D3D_DRIVER_TYPE_HARDWARE,
                HMODULE::default(),
                D3D11_CREATE_DEVICE_BGRA_SUPPORT,
                None,
                D3D11_SDK_VERSION,
                Some(&mut device),
                None,
                Some(&mut context),
            )?;
            let device = device.ok_or_else(windows::core::Error::empty)?;
            let context = context.ok_or_else(windows::core::Error::empty)?;
            let dxgi: IDXGIDevice = device.cast()?;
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
            // Sarı çerçeve (Windows 11) ve imleç: başarısız olursa (eski Windows) önemsizdir
            let _ = session.SetIsBorderRequired(false);
            let _ = session.SetIsCursorCaptureEnabled(true);
            session.StartCapture()?;
            Ok(Capture { device, context, d3d_device, item, pool, _session: session, pool_size: size, staging: None })
        }
    }

    // En yeni kareyi (varsa) BGRA olarak döndürür; satır boşlukları atılmış, sıkı paketlenmiş
    fn latest(&mut self) -> Option<(u32, u32, Vec<u8>)> {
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
            let width = (content.Width as u32).min(desc.Width);
            let height = (content.Height as u32).min(desc.Height);
            let needs_new = match &self.staging { Some((_, w, h)) => *w != width || *h != height, None => true };
            if needs_new {
                let staging_desc = D3D11_TEXTURE2D_DESC {
                    Width: width,
                    Height: height,
                    MipLevels: 1,
                    ArraySize: 1,
                    Format: DXGI_FORMAT_B8G8R8A8_UNORM,
                    SampleDesc: DXGI_SAMPLE_DESC { Count: 1, Quality: 0 },
                    Usage: D3D11_USAGE_STAGING,
                    BindFlags: 0,
                    CPUAccessFlags: D3D11_CPU_ACCESS_READ.0 as u32,
                    MiscFlags: 0,
                };
                let mut staging: Option<ID3D11Texture2D> = None;
                self.device.CreateTexture2D(&staging_desc, None, Some(&mut staging)).ok()?;
                self.staging = Some((staging?, width, height));
            }
            let (staging, _, _) = self.staging.as_ref()?;
            let region = D3D11_BOX { left: 0, top: 0, front: 0, right: width, bottom: height, back: 1 };
            self.context.CopySubresourceRegion(staging, 0, 0, 0, 0, &texture, 0, Some(&region));
            drop(frame);
            let mut mapped = D3D11_MAPPED_SUBRESOURCE::default();
            self.context.Map(staging, 0, D3D11_MAP_READ, 0, Some(&mut mapped)).ok()?;
            let row = (width * 4) as usize;
            let mut pixels = vec![0u8; row * height as usize];
            let source = mapped.pData as *const u8;
            for y in 0..height as usize {
                std::ptr::copy_nonoverlapping(source.add(y * mapped.RowPitch as usize), pixels.as_mut_ptr().add(y * row), row);
            }
            self.context.Unmap(staging, 0);
            Some((width, height, pixels))
        }
    }
}

// WGC ile yakalamayı başlatır. Hata dönerse çağıran eski (GDI) yönteme düşer.
// Başarılı olursa yakalama `stop` işaretlenene veya pencere kapanana kadar bu iş parçacığında sürer.
pub fn run(target: WgcTarget, fps: u32, max_height: u32, stop: Arc<AtomicBool>, channel: Channel<InvokeResponseBody>, ready: std::sync::mpsc::Sender<Result<(), String>>) {
    let mut capture = match Capture::new(&target) {
        Ok(capture) => capture,
        Err(error) => { let _ = ready.send(Err(error.to_string())); return; }
    };
    let _ = ready.send(Ok(()));
    let quality: u8 = if max_height >= 1440 { 82 } else { 86 };
    let workers = std::thread::available_parallelism().map(|count| count.get()).unwrap_or(4).saturating_sub(1).clamp(2, 4);
    let (sender, receiver) = sync_channel::<Job>(workers);
    let receiver = Arc::new(Mutex::new(receiver));
    let failed = Arc::new(AtomicBool::new(false));
    let mut threads = Vec::new();
    for _ in 0..workers {
        let (jobs, channel, failed) = (receiver.clone(), channel.clone(), failed.clone());
        threads.push(std::thread::spawn(move || encoder_worker(jobs, channel, quality, failed)));
    }
    let interval = Duration::from_secs_f64(1.0 / fps.clamp(5, 60) as f64);
    let mut next_tick = Instant::now();
    let mut seq: u32 = 0;
    let mut last_alive_check = Instant::now();
    let window = match target { WgcTarget::Window(hwnd) => Some(hwnd), _ => None };
    while !stop.load(Ordering::Relaxed) && !failed.load(Ordering::Relaxed) {
        if let Some((width, height, pixels)) = capture.latest() {
            let (out_width, out_height) = output_size(width, height, max_height);
            seq = seq.wrapping_add(1);
            match sender.try_send(Job { seq, width, height, pixels, out_width, out_height }) {
                Ok(()) | Err(TrySendError::Full(_)) => {}
                Err(TrySendError::Disconnected(_)) => break,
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
        // Sabit aralıklı saat: işlem süresi ne olursa olsun kareler eşit aralıkla alınır
        next_tick += interval;
        let now = Instant::now();
        if next_tick > now { std::thread::sleep(next_tick - now); } else { next_tick = now; }
    }
    drop(sender);
    let _ = capture.item.Size();
    for thread in threads { let _ = thread.join(); }
}
