// JSON sonucundan okunur Markdown rapor üretir. Tek başına: node report.mjs results/x.json (aynı adla .md yazar)
import { readFileSync, writeFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
const v = x => (x == null ? '—' : typeof x === 'object' ? JSON.stringify(x) : String(x))
const table = (head, rows) => [`| ${head.join(' | ')} |`, `| ${head.map(() => '---').join(' | ')} |`, ...rows.map(r => `| ${r.map(v).join(' | ')} |`)].join('\n')
const ok = b => (b ? 'GEÇTİ' : 'KALDI')

export function failedChecks(result) {
  const failed = []
  for (const c of result.scenarios.A?.checks || []) if (!c.ok) failed.push(`A (tüm ekran): ${c.name}`)
  for (const c of result.scenarios.A2?.checks || []) if (!c.ok) failed.push(`A2 (pencere): ${c.name}`)
  for (const x of result.scenarios.L?.variants || []) for (const c of x.checks) if (!c.ok) failed.push(`L sızıntı benzetimi restrictOwnAudio=${x.leak} (negatif kontrol): ${c.name}`)
  for (const c of result.scenarios.L?.checks || []) if (!c.ok) failed.push(`L: ${c.name}`)
  for (const c of result.scenarios.DM?.checks || []) if (!c.ok) failed.push(`DM E2EE: ${c.name}`)
  for (const c of result.scenarios.M?.checks || []) if (!c.ok) failed.push(`Medya E2EE: ${c.name}`)
  for (const r of result.scenarios.B?.runs || []) {
    if (!r.restart.match.resolution) failed.push(`B ${r.name}: çözünürlük uyuşmuyor`)
    if (!r.restart.match.fps) failed.push(`B ${r.name}: fps uyuşmuyor`)
  }
  for (const r of result.scenarios.D?.runs || []) if (r.resumeMsForContinuingViewer === null) failed.push(`D ${r.quality}: yayın yeniden başlayınca izlemeye devam eden A'ya 20 sn içinde görüntü gelmedi${r.stuckOnLoading ? ' ("Yayın bağlantısı kuruluyor…" takılı)' : ''}`)
  if (result.scenarios.Cdiag) failed.push('C: A ekranında yayın görüntüsü yok, kare aralığı uygulama öğesinde ölçülemedi')
  for (const r of result.scenarios.C?.runs || []) if ((r.receiver?.freezeCount ?? 1) > 0) failed.push(`C ${r.name}: ${r.receiver?.freezeCount ?? '?'} donma (${r.receiver?.totalFreezesDuration ?? '?'} sn)`)
  for (const d of result.streamDrops || []) failed.push(`Yayın kendiliğinden bitti (${d.where}); test yeniden başlattı`)
  const T = result.scenarios.T
  if (T && T.okCount < T.clicks.length) failed.push(`T: ${T.clicks.length - T.okCount}/${T.clicks.length} izle tıklamasında ilk kare gelmedi`)
  for (const c of result.scenarios.F?.cycles || []) {
    if (c.error) failed.push(`F döngü ${c.cycle}: ${c.error}`)
    if (c.stayerFreezeCount) failed.push(`F döngü ${c.cycle}: kalan izleyici ${c.stayer} ${c.stayerFreezeCount} donma`)
    if (!c.stayerSameTrack) failed.push(`F döngü ${c.cycle}: kalan izleyici ${c.stayer} görüntüsü kesildi/yeniden kuruldu`)
    if (c.encoderToStayerMaxStallMs >= 1000) failed.push(`F döngü ${c.cycle}: ${c.stayer}'ye kodlama ${c.encoderToStayerMaxStallMs} ms durdu`)
    for (const k of ['rejoinWatch', 'toggleWatch']) if (c[k] && !c[k].ok) failed.push(`F döngü ${c.cycle}: ${c.churner} ${k === 'rejoinWatch' ? 'yeniden katılınca' : 'izle aç/kapa'} ilk kare yok (${c[k].reason})`)
  }
  return failed
}

function audioSection(out, title, A) {
  out.push('', title, '')
  out.push(table(['Dinleyen', 'Kimden', 'İz', 'mid', 'Duyulan', '300', '600', '900', '1200', 'taban'], A.rows.map(r => [r.listener, r.from, r.role === 'share' ? 'yayın sesi' : 'mikrofon', r.mid, r.heard, r.db[300], r.db[600], r.db[900], r.db[1200], r.floor])))
  if (A.xcorr?.length) {
    out.push('', 'Çapraz ilinti (10 ms zarf, Pearson r, gecikme 0-2 sn içinde en büyük |r|):', '')
    out.push(table(['İzleyen', 'Karşılaştırma', '|r| en büyük', 'r', 'gecikme ms'], A.xcorr.map(r => [r.viewer, r.what, r.maxAbsR, r.r, r.lagMs])))
  }
  out.push('', table(['Kontrol', 'Sonuç', 'Ayrıntı'], A.checks.map(c => [c.name, ok(c.ok), c.detail])))
}

export function renderMarkdown(result) {
  const out = []
  out.push(`# Duckie e2e yayın raporu — ${result.label}`, '')
  out.push(`- Uygulama kaynağı: ${result.appSource}`)
  out.push(`- Başlangıç: ${result.startedAt}, bitiş: ${result.finishedAt}`)
  out.push(`- Makine: ${result.host.platform}, ${result.host.cpus} çekirdek (${result.host.cpuModel}), ${result.host.memGB} GB RAM`)
  out.push(`- Tarayıcı: Chromium ${result.browser || '?'} (headless, sahte medya, yazılım kodlama)`)
  out.push(`- Süreler (sn): ${JSON.stringify(result.durations)}${result.quick ? ' — KISA KOŞU' : ''}${result.leakSim ? ' — sızıntı benzetimi açık' : ''}`)
  if (result.errors.length) out.push('', '## Koşu hataları', '', '```', ...result.errors, '```')
  if (result.streamDrops?.length) out.push('', '## Beklenmeyen yayın bitişleri', '', ...result.streamDrops.map(d => `- ${d.at} ${d.where}: son durdurma kayıtları \`${JSON.stringify(d.lastStops)}\``))
  const failed = failedChecks(result)
  out.push('', `**Başarısız kontrol sayısı: ${failed.length}**`, ...failed.map(f => `- ${f}`))

  const M = result.scenarios.M
  if (M) {
    out.push('', `## M) Ses ve yayın uçtan uca şifreleme (kare şifreleme ${M.frames ? 'açık' : 'kapalı'}, dönüşüm: ${M.transform})`, '')
    out.push(table(['Kontrol', 'Sonuç', 'Ayrıntı'], M.checks.map(c => [c.name, ok(c.ok), String(c.detail || '').slice(0, 220)])))
    if (M.crypto) out.push('', `Kare şifreleme işçisi (${M.crypto.seconds} sn, 1080p30): S ${M.crypto.S.encrypted} kare şifreledi, ${M.crypto.S.cryptoMs} ms (işçi %${M.crypto.S.workerBusyPct}); A ${M.crypto.A.decrypted} kare çözdü, ${M.crypto.A.cryptoMs} ms (işçi %${M.crypto.A.workerBusyPct}), doğrulama hatası ${M.crypto.A.authFailed}, anahtarsız ${M.crypto.A.missingKey}.`)
  }
  const A = result.scenarios.A
  if (A) {
    out.push('', '## A) Ses matrisi', '')
    out.push('Ton: S=300 Hz mikrofon, A=600 Hz, B=900 Hz (mikrofonlar konuşma gibi aç/kapa zarfıyla: 100-300 ms ses, 50-400 ms sus), S yayın sesi=1200 Hz. Eşik: ≥ -60 dB ve gürültü tabanının ≥ 20 dB üstü.')
    out.push(`Çapraz ilinti: gürültü düzeyi |r| < 0.3; pozitif kontrol (diğer izleyicinin mikrofon izi) |r| ≥ 0.4 olmalı.`)
    out.push(`S'nin getDisplayMedia ses kısıtı: \`${JSON.stringify(A.displayAudioConstraints)}\``)
    audioSection(out, '### A1) Tüm ekran paylaşımı (displaySurface: monitor)', A)
  }
  const A2 = result.scenarios.A2
  if (A2) audioSection(out, '### A2) Tek pencere paylaşımı (displaySurface: window; Windows Chrome gibi ses izi vermez)', A2)

  const L = result.scenarios.L
  if (L?.variants?.length) {
    out.push('', '## L) Sızıntı benzetimi (negatif kontrol)', '')
    out.push('S\'nin sahte sistem sesi, Windows 10 Chrome sistem döngüsü gibi S\'nin aldığı A ve B seslerini de karıştırır. Beklenen: uygulama ya sistem sesini atar (getSettings().restrictOwnAudio !== true) ya da sızıntı koruması susturur; A ve B kendi seslerini yayında duymamalı.', '')
    out.push(table(['getSettings().restrictOwnAudio', 'ölçüm anında sistem sesi', 'sızıntı bekçisi', 'S giden yayın sesinde duyulan', 'Sonuç'], L.variants.map(x => [x.reportedRestrictOwnAudio, x.appKeptSystemAudio ? 'gönderiliyor' : 'yok/kesildi', x.guard ? `kesti (${x.detectMs} ms, skor ${x.guard.score})` : '—', x.outgoingShareHeard.map(o => `→${o.to}: ${o.heard.join(',') || '-'}`).join('; ') || 'iz yok', ok(x.pass)])))
    for (const x of L.variants) audioSection(out, `### L) restrictOwnAudio=${x.leak}`, x)
  } else if (L?.checks) {
    // --leak / --leak-viewer tek başına koşu
    out.push('', `## L) Sızıntı bekçisi${L.mode === 'viewer' ? ' (izleyici, 900 ms gecikmeli sızıntı)' : ''}`, '')
    out.push("S'nin sahte sistem sesi alınan konuşmaları (A=600 Hz, B=900 Hz, konuşma gibi aç/kapa) karıştırır ama restrictOwnAudio:true bildirir.", '')
    out.push(table(['Kontrol', 'Sonuç', 'Ayrıntı'], L.checks.map(c => [c.name, ok(c.ok), c.detail])))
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
  if (C?.runs?.length) {
    out.push('', '## C) Donma (uzun yayın, A tarafı)', '')
    const fr = (k, x) => [k, x.seconds, `${x.sender.frameHeightMedian}p@${x.sender.fpsMedian}`, x.receiver?.freezeCount, x.receiver?.totalFreezesDuration, x.receiver?.framesDropped, x.receiver?.packetsLost, x.frameIntervals?.mean, x.frameIntervals?.p95, x.frameIntervals?.p99, x.frameIntervals?.max, x.frameIntervals?.over100ms, x.frameIntervals?.over250ms, x.frameIntervals?.over1000ms, x.sender.bitrateKbpsMedian, x.receiver?.fpsMedian]
    out.push(table(['Koşu', 'sn', 'S çıkış', 'freezeCount', 'donma sn', 'framesDropped', 'packetsLost', 'kare arası ort ms', 'p95', 'p99', 'max', '>100ms', '>250ms', '>1s', 'S kbps', 'A fps'], [...C.runs.map(r => fr(r.name, r)), ...(C.throttled ? [fr('CDP 2 Mbps / 50 ms', C.throttled)] : [])]))
    if (result.scenarios.Cdiag) out.push('', `A arayüzünde video yoktu; tanı: \`${JSON.stringify(result.scenarios.Cdiag)}\``)
    if (C.throttled) out.push('', 'Not: Chromium\'da Network.emulateNetworkConditions WebRTC UDP akışına uygulanmaz; bu satır zayıf ağı temsil etmez.')
  }

  const D = result.scenarios.D
  if (D) {
    out.push('', '## D) İlk kare ve yeniden başlatma', '')
    out.push('İlk iki satır ilk "Yayını İzle" tıklaması; sonrakiler yayıncı yayını durdurup yeniden başlattıktan sonra A için ölçülür: önce izlemeyi bırakmamış A\'ya görüntünün kendiliğinden dönme süresi, sonra "Yayından Çık" + "Yayını İzle" ile yeni ilk kare.', '')
    out.push(table(['İzleyen', 'Kalite', 'yeniden başlatma→görüntü (izlemeye devam) ms', 'tıklama→ilk kare ms (rVFC)', 'video öğesi→ilk kare ms', 'ilk kare boyutu', 'tıklama→tam çözünürlük ms'], D.runs.map(r => { const f = r.frames?.[r.frames.length - 1] || {}; return [r.viewer, r.quality, 'resumeMsForContinuingViewer' in r ? (r.resumeMsForContinuingViewer ?? `YOK${r.stuckOnLoading ? ' (kuruluyor… takılı)' : ''}`) : 'n/a', f.clickToFirstFrameMs, f.attachToFirstFrameMs, f.width ? `${f.width}x${f.height}` : '—', r.clickToFullResMs] })))
    for (const r of D.runs.filter(r => r.resumeMsForContinuingViewer === null)) out.push('', `- ${r.quality} tanı (A arayüz/RTP): \`${JSON.stringify(r.diagFinal)}\``, `- ${r.quality} tanı (A ses motoru): \`${JSON.stringify(r.engineA)}\``, `- ${r.quality} tanı (S ses motoru): \`${JSON.stringify(r.engineS)}\``)
  }

  const T = result.scenarios.T
  if (T) {
    const churnWatch = (result.scenarios.F?.cycles || []).flatMap(c => [c.rejoinWatch, c.toggleWatch]).filter(x => x?.ok).map(x => x.clickToFirstFrameMs).sort((a, b) => a - b)
    const q = (s, p) => s.length ? s[Math.min(s.length - 1, Math.ceil(p * s.length) - 1)] : null
    out.push('', `## T) Tıklama → ilk kare (${T.quality})`, '')
    out.push(table(['Örneklem', 'n', 'p50 ms', 'p95 ms', 'max ms'], [['Yayından Çık + Yayını İzle (A/B dönüşümlü)', `${T.okCount}/${T.clicks.length}`, T.p50, T.p95, T.max], ['F döngüsü içinde (yeniden katılım + aç/kapa)', churnWatch.length, q(churnWatch, 0.5), q(churnWatch, 0.95), churnWatch.at(-1) ?? null]]))
    out.push('', `Tekil değerler: ${T.clicks.map(c => `${c.viewer}:${c.ok ? c.clickToFirstFrameMs : 'YOK'}`).join(', ')}`)
  }

  const F = result.scenarios.F
  if (F?.cycles?.length) {
    out.push('', '## F) Katıl/ayrıl + izle aç/kapa döngüsü (yayın sürerken)', '')
    out.push('Her döngüde bir izleyici ses kanalından ayrılır, yeniden katılır, yayını izler, izlemeyi kapatıp açar; diğeri izlemeyi sürdürür. "Kodlayıcı" S\'nin kalan izleyiciye giden framesEncoded artışıdır (250 ms örnek).', '')
    out.push(table(['Döngü', 'değişen', 'kalan', 'sn', 'yeniden katılım→ilk kare ms', 'aç/kapa→ilk kare ms', 'kalan: donma', 'kalan: donma sn', 'kalan: çözülen fps', 'kodlayıcı→kalan fps', 'en uzun kodlama duraklaması ms', 'hata'], F.cycles.map(c => [c.cycle, c.churner, c.stayer, c.seconds, c.rejoinWatch?.ok ? c.rejoinWatch.clickToFirstFrameMs : c.rejoinWatch?.reason, c.toggleWatch?.ok ? c.toggleWatch.clickToFirstFrameMs : c.toggleWatch?.reason, c.stayerFreezeCount, c.stayerFreezeSec, c.stayerDecodedFps, c.encoderToStayerFps, c.encoderToStayerMaxStallMs, c.error])))
    const p = result.scenarios.E?.perPhase?.find(x => x.phase === 'F-churn')
    if (p) out.push('', `S CPU (döngü boyunca): ort ${p.S?.cpuCorePctAvg} / en çok ${p.S?.cpuCorePctMax} (% tek çekirdek), RAM ${p.S?.memMBAvg} MB.`)
  }

  const E = result.scenarios.E
  if (E?.perPhase?.length) {
    out.push('', '## E) Kaynak kullanımı (her kullanıcının Chromium süreç ağacı)', '')
    out.push(`CPU % tek çekirdeğe göre (100 = 1 çekirdek dolu). Makine ${result.host.cpus} çekirdek.`, '')
    out.push(table(['Aşama', 'örnek', 'S CPU ort/max', 'S RAM MB', 'A CPU ort/max', 'A RAM MB', 'B CPU ort/max', 'B RAM MB'], E.perPhase.map(p => [p.phase, p.samples, `${p.S?.cpuCorePctAvg}/${p.S?.cpuCorePctMax}`, p.S?.memMBAvg, `${p.A?.cpuCorePctAvg}/${p.A?.cpuCorePctMax}`, p.A?.memMBAvg, `${p.B?.cpuCorePctAvg}/${p.B?.cpuCorePctMax}`, p.B?.memMBAvg])))
  }

  out.push('', '## Kapsam dışı', '')
  out.push('- Masaüstü (Tauri/WebView2) yolu, WASAPI süreç dışlama ile sistem sesi yakalama ve native yakalayıcı test edilmedi; yalnızca tarayıcı getDisplayMedia yolu sınandı.')
  out.push('- Sahte "sistem sesi" 1200 Hz osilatördür. Sohbet sesinin karışması restrictOwnAudio istenmediğinde (ya da --leak-sim ile her durumda) taklit edilir; tarayıcının gerçek dışlama davranışı ölçülmez.')
  out.push('- Pencere paylaşımı yolu yalnızca displaySurface değeri ve ses izinin yokluğuyla taklit edilir; gerçek pencere seçici yoktur.')
  out.push('- Gerçek GPU / donanım kodlayıcı yok: headless Chromium yazılım kodlayıcı kullanır; fps sınırı makineye bağlıdır.')
  out.push('- Tüm eşler aynı makinede, loopback üzerinden bağlanır; gerçek ağ kaybı/gecikmesi yoktur.')
  return out.join('\n') + '\n'
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1] && process.argv[2]) {
  const file = process.argv[2]
  writeFileSync(file.replace(/\.json$/, '.md'), renderMarkdown(JSON.parse(readFileSync(file, 'utf8'))))
}
