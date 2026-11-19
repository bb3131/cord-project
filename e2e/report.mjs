// JSON sonucundan okunur Markdown rapor üretir. Tek başına: node report.mjs results/x.json (aynı adla .md yazar)
import { readFileSync, writeFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
const v = x => (x == null ? '—' : typeof x === 'object' ? JSON.stringify(x) : String(x))
const table = (head, rows) => [`| ${head.join(' | ')} |`, `| ${head.map(() => '---').join(' | ')} |`, ...rows.map(r => `| ${r.map(v).join(' | ')} |`)].join('\n')
const ok = b => (b ? 'GEÇTİ' : 'KALDI')

export function failedChecks(result) {
  const failed = []
  for (const c of result.scenarios.A?.checks || []) if (!c.ok) failed.push(`A: ${c.name}`)
  for (const c of result.scenarios.L?.checks || []) if (!c.ok) failed.push(`L: ${c.name}`)
  for (const r of result.scenarios.B?.runs || []) {
    if (!r.restart.match.resolution) failed.push(`B ${r.name}: çözünürlük uyuşmuyor`)
    if (!r.restart.match.fps) failed.push(`B ${r.name}: fps uyuşmuyor`)
  }
  for (const r of result.scenarios.D?.runs || []) if (r.resumeMsForContinuingViewer === null) failed.push(`D ${r.quality}: yayın yeniden başlayınca izlemeye devam eden A'ya 20 sn içinde görüntü gelmedi${r.stuckOnLoading ? ' ("Yayın bağlantısı kuruluyor…" takılı)' : ''}`)
  if (result.scenarios.Cdiag) failed.push('C: A ekranında yayın görüntüsü yok, kare aralığı ölçülemedi')
  return failed
}

export function renderMarkdown(result) {
  const out = []
  out.push(`# Duckie e2e yayın raporu — ${result.label}`, '')
  out.push(`- Uygulama kaynağı: ${result.appSource}`)
  out.push(`- Başlangıç: ${result.startedAt}, bitiş: ${result.finishedAt}`)
  out.push(`- Makine: ${result.host.platform}, ${result.host.cpus} çekirdek (${result.host.cpuModel}), ${result.host.memGB} GB RAM`)
  out.push(`- Tarayıcı: Chromium ${result.browser || '?'} (headless, sahte medya, yazılım kodlama)`)
  out.push(`- Süreler (sn): ${JSON.stringify(result.durations)}${result.quick ? ' — KISA KOŞU' : ''}`)
  if (result.errors.length) out.push('', '## Koşu hataları', '', '```', ...result.errors, '```')
  const failed = failedChecks(result)
  out.push('', `**Başarısız kontrol sayısı: ${failed.length}**`, ...failed.map(f => `- ${f}`))

  const L = result.scenarios.L
  if (L) {
    out.push('', '## L) Sızıntı benzetimi', '')
    out.push("S'nin sahte sistem sesi alınan konuşmaları (A=600 Hz, B=900 Hz, konuşma gibi aç/kapa) karıştırır ama restrictOwnAudio:true bildirir.", '')
    out.push(table(['Kontrol', 'Sonuç', 'Ayrıntı'], L.checks.map(c => [c.name, ok(c.ok), c.detail])))
  }

  const A = result.scenarios.A
  if (A) {
    out.push('', '## A) Ses matrisi', '')
    out.push(`Ton: S=300 Hz mikrofon, A=600 Hz, B=900 Hz, S yayın sesi=1200 Hz. Eşik: ≥ -60 dB ve gürültü tabanının ≥ 20 dB üstü.`)
    out.push(`S'nin getDisplayMedia ses kısıtı: \`${JSON.stringify(A.displayAudioConstraints)}\``, '')
    out.push(table(['Dinleyen', 'Kimden', 'İz', 'mid', 'Duyulan', '300', '600', '900', '1200', 'taban'], A.rows.map(r => [r.listener, r.from, r.role === 'share' ? 'yayın sesi' : 'mikrofon', r.mid, r.heard, r.db[300], r.db[600], r.db[900], r.db[1200], r.floor])))
    out.push('', table(['Kontrol', 'Sonuç', 'Ayrıntı'], A.checks.map(c => [c.name, ok(c.ok), c.detail])))
  }

  const B = result.scenarios.B
  if (B?.runs?.length) {
    out.push('', '## B) Kalite (seçilen ↔ gerçekleşen)', '')
    const row = (r, k) => { const x = r[k]; return [r.name, k === 'liveChange' ? 'canlı değişim' : 'yeniden başlatma', `${x.sender.frameWidthMedian}x${x.sender.frameHeightMedian}`, x.sender.fpsMedian, x.sender.captureFpsMedian, x.sender.bitrateKbpsMedian, x.sender.availableOutgoingKbpsMedian, Object.entries(x.sender.qualityLimitationReasons).map(([a, b]) => `${a}:${b}`).join(' '), x.sender.encoderImplementation, x.sender.codec, x.receiver ? `${x.receiver.frameWidthMedian}x${x.receiver.frameHeightMedian}` : '—', x.receiver?.fpsMedian, ok(x.match.resolution), ok(x.match.fps)] }
    out.push(table(['Seçim', 'Yol', 'S çıkış çöz.', 'S fps', 'yakalama fps', 'kbps', 'tahmini bant kbps', 'qualityLimitationReason (örnek sayısı)', 'kodlayıcı', 'kodek', 'A giriş çöz.', 'A fps', 'çöz. eşleşti', 'fps eşleşti'], B.runs.flatMap(r => [row(r, 'liveChange'), row(r, 'restart')])))
    out.push('', table(['Seçim', 'A framesDecoded', 'framesDropped', 'freezeCount', 'toplam donma sn', 'jitter ms', 'packetsLost', 'jitter buffer ms', 'çözücü'], B.runs.map(r => { const x = r.restart.receiver || {}; return [r.name, x.framesDecoded, x.framesDropped, x.freezeCount, x.totalFreezesDuration, x.jitterMsMedian, x.packetsLost, x.jitterBufferMsAvg, x.decoderImplementation] })))
    out.push('', 'Gönderici parametreleri (A bağlantısı, yeniden başlatma sonrası):', '')
    for (const r of B.runs) out.push(`- ${r.name}: yakalama isteği \`${JSON.stringify(r.restart.captureRequest)}\`; encodings \`${JSON.stringify(r.restart.senderParams)}\``)
    out.push('', 'qualityLimitationDurations (sn, yeniden başlatma, son örnek):', '')
    for (const r of B.runs) out.push(`- ${r.name}: \`${JSON.stringify(r.restart.sender.qualityLimitationDurations)}\``)
  }

  const C = result.scenarios.C
  if (C) {
    out.push('', '## C) Donma', '')
    const fr = (k, x) => [k, x.seconds, x.receiver?.freezeCount, x.receiver?.totalFreezesDuration, x.receiver?.framesDropped, x.receiver?.packetsLost, x.frameIntervals?.mean, x.frameIntervals?.p95, x.frameIntervals?.p99, x.frameIntervals?.max, x.frameIntervals?.over100ms, x.frameIntervals?.over250ms, x.frameIntervals?.over1000ms, x.sender.bitrateKbpsMedian, x.receiver?.fpsMedian]
    out.push(table(['Koşu', 'sn', 'freezeCount', 'donma sn', 'framesDropped', 'packetsLost', 'kare arası ort ms', 'p95', 'p99', 'max', '>100ms', '>250ms', '>1s', 'S kbps', 'A fps'], [fr('normal', C.normal), fr('CDP 2 Mbps / 50 ms', C.throttled)]))
    if (result.scenarios.Cdiag) out.push('', `A arayüzünde video yoktu (kare aralıkları ${C.normal.frameIntervals?.ownTestElement ? 'testin kendi <video> öğesiyle, alınan iz doğrudan bağlanarak' : 'ölçülemedi'}); tanı: \`${JSON.stringify(result.scenarios.Cdiag)}\`, motor: \`${JSON.stringify(result.scenarios.CdiagEngine)}\``)
    const n = C.normal.sender, t = C.throttled.sender
    const affected = (t.bitrateKbpsMedian ?? 0) < 0.8 * (n.bitrateKbpsMedian ?? 0) || ((t.availableOutgoingKbpsMedian || Infinity) <= 2200 && (n.availableOutgoingKbpsMedian || 0) > 2200)
    out.push('', `S bit hızı normal/kısıtlı: ${n.bitrateKbpsMedian}/${t.bitrateKbpsMedian} kbps; tahmini bant normal/kısıtlı: ${n.availableOutgoingKbpsMedian}/${t.availableOutgoingKbpsMedian} kbps.`)
    out.push(`CDP ağ kısıtlaması (2 Mbps yukarı, 50 ms) WebRTC'yi etkiledi mi: **${affected ? 'evet' : 'hayır'}**. Chromium'da Network.emulateNetworkConditions HTTP katmanına uygulanır; WebRTC UDP akışına uygulanmaz. Zayıf ağ koşulu bu düzenekle sınanamıyor (OS düzeyi kısıtlama, ör. clumsy/NetLimiter, ya da TURN üzerinden kısıtlı aktarım gerekir).`)
  }

  const D = result.scenarios.D
  if (D) {
    out.push('', '## D) İlk kare', '')
    out.push('İlk iki satır ilk "Yayını İzle" tıklaması; sonrakiler yayıncı yayını durdurup yeniden başlattıktan sonra A için ölçülür: önce izlemeyi bırakmamış A\'ya görüntünün kendiliğinden dönme süresi, sonra "Yayından Çık" + "Yayını İzle" ile yeni ilk kare.', '')
    out.push(table(['İzleyen', 'Kalite', 'yeniden başlatma→görüntü (izlemeye devam) ms', 'tıklama→ilk kare ms (rVFC)', 'video öğesi→ilk kare ms', 'ilk kare boyutu', 'tıklama→tam çözünürlük ms'], D.runs.map(r => { const f = r.frames?.[r.frames.length - 1] || {}; return [r.viewer, r.quality, 'resumeMsForContinuingViewer' in r ? (r.resumeMsForContinuingViewer ?? `YOK${r.stuckOnLoading ? ' (kuruluyor… takılı)' : ''}`) : 'n/a', f.clickToFirstFrameMs, f.attachToFirstFrameMs, f.width ? `${f.width}x${f.height}` : '—', r.clickToFullResMs] })))
    for (const r of D.runs.filter(r => r.resumeMsForContinuingViewer === null)) out.push('', `- ${r.quality} tanı (A arayüz/RTP): \`${JSON.stringify(r.diagFinal)}\``, `- ${r.quality} tanı (A ses motoru): \`${JSON.stringify(r.engineA)}\``, `- ${r.quality} tanı (S ses motoru): \`${JSON.stringify(r.engineS)}\``)
  }

  const E = result.scenarios.E
  if (E?.perPhase?.length) {
    out.push('', '## E) Kaynak kullanımı (her kullanıcının Chromium süreç ağacı)', '')
    out.push(`CPU % tek çekirdeğe göre (100 = 1 çekirdek dolu). Makine ${result.host.cpus} çekirdek.`, '')
    out.push(table(['Aşama', 'örnek', 'S CPU ort/max', 'S RAM MB', 'A CPU ort/max', 'A RAM MB', 'B CPU ort/max', 'B RAM MB'], E.perPhase.map(p => [p.phase, p.samples, `${p.S?.cpuCorePctAvg}/${p.S?.cpuCorePctMax}`, p.S?.memMBAvg, `${p.A?.cpuCorePctAvg}/${p.A?.cpuCorePctMax}`, p.A?.memMBAvg, `${p.B?.cpuCorePctAvg}/${p.B?.cpuCorePctMax}`, p.B?.memMBAvg])))
  }

  out.push('', '## Kapsam dışı', '')
  out.push('- Masaüstü (Tauri/WebView2) yolu, WASAPI süreç dışlama ile sistem sesi yakalama ve native yakalayıcı test edilmedi; yalnızca tarayıcı getDisplayMedia yolu sınandı.')
  out.push('- Sahte "sistem sesi" saf 1200 Hz osilatördür. Gerçek bir sekme/ekran yakalamasında sayfanın kendi çaldığı sesin karışması, `restrictOwnAudio` istenmediğinde taklit edilir; tarayıcının gerçek dışlama davranışı ölçülmez.')
  out.push('- Gerçek GPU / donanım kodlayıcı yok: headless Chromium yazılım kodlayıcı kullanır; fps sınırı makineye bağlıdır.')
  out.push('- Tüm eşler aynı makinede, loopback üzerinden bağlanır; gerçek ağ kaybı/gecikmesi yoktur.')
  return out.join('\n') + '\n'
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1] && process.argv[2]) {
  const file = process.argv[2]
  writeFileSync(file.replace(/\.json$/, '.md'), renderMarkdown(JSON.parse(readFileSync(file, 'utf8'))))
}
