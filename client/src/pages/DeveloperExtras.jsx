import { useEffect, useState } from 'react'
import { developerRequest } from './DeveloperPage'
import styles from './DeveloperPage.module.css'

// Portalın ek bölümleri: etkileşim adresi, OAuth2 yönlendirmeleri ve gizli anahtar, mağaza ürünleri,
// gömülü etkinlik adresi, mesaj içeriği izni. Sunucu: server/src/platformFeatures.js
function useAppSettings(appId) {
  const [settings, setSettings] = useState(null)
  const [error, setError] = useState('')
  const [notice, setNotice] = useState('')
  const [busy, setBusy] = useState(false)
  useEffect(() => { setSettings(null); developerRequest(`/api/developer/bots/${appId}/settings`).then(result => setSettings(result.settings)).catch(reason => setError(reason.message)) }, [appId])
  const save = async (patch, success = 'Kaydedildi.') => {
    setBusy(true); setError(''); setNotice('')
    try { setSettings((await developerRequest(`/api/developer/bots/${appId}/settings`, { method: 'PATCH', body: JSON.stringify(patch) })).settings); setNotice(success); return true }
    catch (reason) { setError(reason.message); return false } finally { setBusy(false) }
  }
  return { settings, error, notice, busy, save, setError, setNotice }
}
const Messages = ({ error, notice }) => <>{error && <p className={styles.error} role="alert">{error}</p>}{notice && <p className={styles.notice} role="status">{notice}</p>}</>

export function InteractionsSection({ app }) {
  const { settings, error, notice, busy, save } = useAppSettings(app.id)
  const [url, setUrl] = useState('')
  useEffect(() => { if (settings) setUrl(settings.interactionsUrl) }, [settings?.interactionsUrl])
  if (!settings) return <section><h1>Etkileşimler</h1><Messages error={error} /></section>
  return <section>
    <h1>Etkileşimler</h1>
    <p className={styles.lead}>Etkileşimleri Gateway yerine kendi sunucuna HTTP isteğiyle de alabilirsin. Adres tanımlıysa bot çevrimdışıyken bile komutlar çalışır.</p>
    <Messages error={error} notice={notice} />
    <div className={styles.card}>
      <h2>Etkileşim uç noktası</h2>
      <p className={styles.muted}>Kaydederken adrese imzalı bir <code>{'{ "type": "ping" }'}</code> isteği gönderilir; <code>{'{ "type": "pong" }'}</code> dönmelidir. Her istekte <code>X-Signature-Ed25519</code> ve <code>X-Signature-Timestamp</code> başlıklarını aşağıdaki açık anahtarla doğrula.</p>
      <div className={styles.url}><input value={url} onChange={event => setUrl(event.target.value)} placeholder="https://botum.example.com/interactions" aria-label="Etkileşim adresi" style={{ flex: 1, border: 0, background: 'transparent' }} /><button type="button" className={styles.primary} disabled={busy} onClick={() => save({ interactionsUrl: url.trim() }, url.trim() ? 'Adres doğrulandı ve kaydedildi.' : 'Adres kaldırıldı.')}>Kaydet</button></div>
      <h3>Açık anahtar (Ed25519)</h3>
      <div className={styles.url}><code>{settings.publicKey}</code><button type="button" className={styles.primary} onClick={() => navigator.clipboard?.writeText(settings.publicKey).catch(() => {})}>Kopyala</button></div>
    </div>
    <div className={styles.card}>
      <h2>Mesaj içeriği izni</h2>
      <label className={styles.toggle}><span><strong>Mesaj içeriğini oku</strong><small>Kapalıyken bot, kendisinden bahsedilmeyen mesajların içeriğini (metin, ek, embed) boş alır. Yalnızca komutlarla çalışan botlar için kapat.</small></span><input type="checkbox" role="switch" checked={settings.messageContentIntent} disabled={busy} onChange={event => save({ messageContentIntent: event.target.checked })} /></label>
    </div>
  </section>
}

export function OAuthExtras({ app }) {
  const { settings, error, notice, busy, save, setError, setNotice } = useAppSettings(app.id)
  const [uris, setUris] = useState('')
  const [secret, setSecret] = useState('')
  useEffect(() => { if (settings) setUris(settings.redirectUris.join('\n')) }, [settings?.redirectUris?.join('\n')])
  const reset = async () => {
    setError(''); setNotice('')
    try { setSecret((await developerRequest(`/api/developer/bots/${app.id}/client-secret`, { method: 'POST' })).clientSecret); setNotice('Yeni gizli anahtar üretildi. Şimdi kopyala; bir daha gösterilmez.') }
    catch (reason) { setError(reason.message) }
  }
  if (!settings) return <Messages error={error} />
  return <>
    <Messages error={error} notice={notice} />
    <div className={styles.card}>
      <h2>Kullanıcı yetkilendirmesi</h2>
      <p className={styles.muted}>Kullanıcılar "Duckie ile giriş yap" ile uygulamana kimliklerini ve izin verdikleri bilgileri paylaşabilir. Kapsamlar: <code>identify</code>, <code>email</code>, <code>guilds</code>, <code>connections</code>.</p>
      <h3>Gizli anahtar (client secret)</h3>
      {secret ? <div className={styles.url}><code>{secret}</code><button type="button" className={styles.primary} onClick={() => navigator.clipboard?.writeText(secret).catch(() => {})}>Kopyala</button></div> : <p className={styles.muted}>{settings.hasClientSecret ? 'Gizli anahtar oluşturuldu; güvenlik için yeniden gösterilmez.' : 'Henüz gizli anahtar yok.'}</p>}
      <button type="button" className={styles.primary} onClick={reset}>{settings.hasClientSecret ? 'Gizli anahtarı sıfırla' : 'Gizli anahtar oluştur'}</button>
      <h3>Yönlendirme adresleri</h3>
      <p className={styles.muted}>Her satıra bir adres (en çok 10). Yetkilendirme isteğindeki <code>redirect_uri</code> bunlardan biriyle birebir eşleşmeli.</p>
      <textarea rows={3} value={uris} onChange={event => setUris(event.target.value)} placeholder="https://uygulamam.example.com/callback" aria-label="Yönlendirme adresleri" />
      <button type="button" className={styles.primary} disabled={busy} onClick={() => save({ redirectUris: uris.split('\n').map(item => item.trim()).filter(Boolean) })}>Adresleri kaydet</button>
    </div>
  </>
}

export function StoreSection({ app }) {
  const { settings, error, notice, busy, save } = useAppSettings(app.id)
  const [skus, setSkus] = useState([])
  useEffect(() => { if (settings) setSkus(settings.skus) }, [settings])
  const change = (index, patch) => setSkus(list => list.map((item, itemIndex) => itemIndex === index ? { ...item, ...patch } : item))
  if (!settings) return <section><h1>Mağaza</h1><Messages error={error} /></section>
  return <section>
    <h1>Mağaza</h1>
    <p className={styles.lead}>Uygulamanın içinde satılan ürünler. Kullanıcılar DuckCoin ile öder; tutar hesabına eklenir. Satın alınca botuna <code>entitlement:create</code> olayı gelir.</p>
    <Messages error={error} notice={notice} />
    {skus.map((sku, index) => <div key={sku.id || index} className={styles.card}>
      <div className={styles.fields}>
        <label>Ürün adı<input value={sku.name} maxLength={60} onChange={event => change(index, { name: event.target.value })} /></label>
        <label>Açıklama<input value={sku.description || ''} maxLength={200} onChange={event => change(index, { description: event.target.value })} /></label>
        <div className={styles.row}>
          <label>Tür<select value={sku.type} onChange={event => change(index, { type: event.target.value })}><option value="durable">Kalıcı</option><option value="consumable">Tüketilebilir</option><option value="subscription">Abonelik</option></select></label>
          <label>Fiyat (DuckCoin)<input type="number" min={1} max={1000000} value={sku.price} onChange={event => change(index, { price: Number(event.target.value) })} /></label>
          {sku.type === 'subscription' && <label>Süre (gün)<input type="number" min={1} max={365} value={sku.periodDays || 30} onChange={event => change(index, { periodDays: Number(event.target.value) })} /></label>}
        </div>
        {sku.id && <p className={styles.muted}>Ürün kimliği: <code>{sku.id}</code></p>}
        <button type="button" className={styles.dangerButton} onClick={() => setSkus(list => list.filter((_, itemIndex) => itemIndex !== index))}>Ürünü kaldır</button>
      </div>
    </div>)}
    <div className={styles.row}>
      {skus.length < 50 && <button type="button" className={styles.primary} onClick={() => setSkus(list => [...list, { name: 'Yeni ürün', description: '', type: 'durable', price: 10 }])}>Ürün ekle</button>}
      <button type="button" className={styles.primary} disabled={busy} onClick={() => save({ skus })}>Mağazayı kaydet</button>
    </div>
  </section>
}

export function ActivitySection({ app }) {
  const { settings, error, notice, busy, save } = useAppSettings(app.id)
  const [url, setUrl] = useState('')
  useEffect(() => { if (settings) setUrl(settings.activityUrl) }, [settings?.activityUrl])
  if (!settings) return <section><h1>Etkinlik</h1><Messages error={error} /></section>
  return <section>
    <h1>Gömülü etkinlik</h1>
    <p className={styles.lead}>Ses kanalında herkesin birlikte kullandığı bir web uygulaması (oyun, izleme odası, çizim tahtası). Botun bulunduğu sunucularda ses görünümündeki "Etkinlik" düğmesinden başlatılır.</p>
    <Messages error={error} notice={notice} />
    <div className={styles.card}>
      <h2>Etkinlik adresi</h2>
      <p className={styles.muted}>Sayfan <code>instance_id</code>, <code>channel_id</code>, <code>server_id</code> parametreleriyle açılır. <code>{"window.parent.postMessage({ cmd: 'ready' }, '*')"}</code> ile bağlamı, <code>{"{ cmd: 'authorize' }"}</code> ile kullanıcıyı tanımak için kod alırsın.</p>
      <div className={styles.url}><input value={url} onChange={event => setUrl(event.target.value)} placeholder="https://oyunum.example.com/" aria-label="Etkinlik adresi" style={{ flex: 1, border: 0, background: 'transparent' }} /><button type="button" className={styles.primary} disabled={busy} onClick={() => save({ activityUrl: url.trim() })}>Kaydet</button></div>
    </div>
  </section>
}

// Davet bağlantısı oluşturucu: kapsamlar, botun kendi rolüne verilecek izinler ve kullanıcı hesabına kurulum
export const INVITE_PERMISSIONS = [
  ['viewChannels', 'Kanalları görme'], ['sendMessages', 'Mesaj gönderme'], ['embedLinks', 'Embed gönderme'], ['attachFiles', 'Dosya ekleme'],
  ['addReactions', 'Tepki ekleme'], ['readMessageHistory', 'Geçmişi okuma'], ['manageMessages', 'Mesajları yönetme'], ['manageThreads', 'Alt başlıkları yönetme'],
  ['createPublicThreads', 'Alt başlık açma'], ['mentionEveryone', '@everyone kullanma'], ['useApplicationCommands', 'Komut kullanma'],
  ['kickMembers', 'Üye atma'], ['banMembers', 'Üye yasaklama'], ['moderateMembers', 'Zaman aşımı verme'], ['manageNicknames', 'Takma ad yönetme'],
  ['manageRoles', 'Rolleri yönetme'], ['manageChannels', 'Kanalları yönetme'], ['manageWebhooks', "Webhook'ları yönetme"], ['manageExpressions', 'İfadeleri yönetme'],
  ['manageEvents', 'Etkinlikleri yönetme'], ['viewAuditLog', 'Denetim kaydını görme'], ['createInvites', 'Davet oluşturma'], ['manageServer', 'Sunucuyu yönetme'],
  ['connect', 'Sese bağlanma'], ['speak', 'Seste konuşma'], ['useSoundboard', 'Ses efekti çalma'], ['administrator', 'Yönetici (tüm izinler)'],
]
export function InviteBuilder({ app, baseUrl }) {
  const { settings, error, notice, busy, save } = useAppSettings(app.id)
  const [picked, setPicked] = useState([])
  useEffect(() => { if (settings) setPicked(settings.installPermissions || []) }, [settings?.installPermissions?.join(',')])
  const url = `${baseUrl}/oauth2/authorize?client_id=${app.id}&scope=bot%20applications.commands${picked.length ? `&permissions=${picked.join(',')}` : ''}`
  const toggle = id => setPicked(current => current.includes(id) ? current.filter(item => item !== id) : [...current, id])
  if (!settings) return <div className={styles.card}><Messages error={error} /><p className={styles.muted}>Yükleniyor…</p></div>
  return <div className={styles.card}>
    <h2>Davet bağlantısı ve izinler</h2>
    <p className={styles.muted}>Seçtiğin izinler, bot sunucuya eklenince botun adını taşıyan kendi rolüne verilir. Ekleyen kişide olmayan izinler verilmez.</p>
    <div className={styles.permissionGrid}>{INVITE_PERMISSIONS.map(([id, label]) => <label key={id}><input type="checkbox" checked={picked.includes(id)} onChange={() => toggle(id)} /> {label}</label>)}</div>
    <div className={styles.url}><code>{url}</code><button type="button" className={styles.primary} onClick={() => navigator.clipboard?.writeText(url)}>Kopyala</button></div>
    <button type="button" className={styles.primary} disabled={busy} onClick={() => save({ installPermissions: picked }, 'Varsayılan izinler kaydedildi.')}>İzinleri varsayılan yap</button>
    <label className={styles.toggleRow}><input type="checkbox" checked={settings.userInstall} disabled={busy} onChange={event => save({ userInstall: event.target.checked }, event.target.checked ? 'Kullanıcılar uygulamayı hesabına kurabilir.' : 'Kullanıcı hesabına kurulum kapatıldı.')} /> Kullanıcılar uygulamayı kendi hesabına kurabilsin (komutların integrationTypes alanında "user" olmalı)</label>
    <Messages error={error} notice={notice} />
  </div>
}
