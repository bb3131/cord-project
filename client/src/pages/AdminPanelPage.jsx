import PlateFramer from '../components/Admin/PlateFramer'
import OfficialServerStructure from '../components/Admin/OfficialServerStructure'
import { removeBackground } from '../utils/removeBackground'
import { appAlert, appConfirm, appPrompt } from '../utils/appDialog'
import { useEffect, useMemo, useRef, useState } from 'react'
import styles from './AdminPanelPage.module.css'
import { apiUrl } from '../utils/api'
import { CosmeticMedia, Nameplate, refreshNameplateCatalog, useNameplates } from '../components/CosmeticEffects'
import ProfileEditorModal from '../components/Profile/ProfileEditorModal'
import BadgeManagement from './BadgeManagement'
import { setVisibleInterval } from '../utils/visibleInterval'

// Admin calls must follow the same origin as the deployed app so they pass
// through the site's reverse proxy instead of a stale build-time localhost URL.
const API = import.meta.env.DEV ? apiUrl('') : ''


const ADMIN_TABS = [['overview','⌂','Genel Bakış'],['users','♙','Üyeler'],['staff','⚑','Ekip'],['bots','⚙','Botlar'],['shield','⛨','Kalkan'],['badges','✦','Rozetler'],['servers','◈','Sunucular'],['announcements','▤','Duyurular'],['changelogs','↻','Yamalar'],['suggestions','✎','Öneriler'],['support','✳','Destek'],['bot','◉','Duckie botu'],['cosmetics','✧','Çerçeve ve efekt'],['nameplates','▱','İsim plakaları']]
const TAB_SCOPES = { overview: 'genel', users: 'uyeler', staff: 'yoneticiler', bots: 'botlar', shield: 'kalkan', badges: 'rozetler', servers: ['sunucular', 'resmi_sunucu'], announcements: ['duyurular', 'eposta'], changelogs: 'yamalar', suggestions: 'oneriler', support: 'destek', bot: 'duckie_botu', cosmetics: 'kozmetik', nameplates: 'kozmetik' }

export default function AdminPanelPage() {
  const nameplates = useNameplates()
  const [username, setUsername] = useState('')
  const [password, setPassword] = useState('')
  const [challengeToken, setChallengeToken] = useState('')
  const [totpCode, setTotpCode] = useState('')
  const [token, setToken] = useState('')
  const [admin, setAdmin] = useState(null)
  const [overview, setOverview] = useState(null)
  const [servers, setServers] = useState([])
  const [officialServer, setOfficialServer] = useState(null)
  const [editingAdminProfile, setEditingAdminProfile] = useState(false)
  const [editingServerIcon, setEditingServerIcon] = useState(false)
  const [serverTab, setServerTab] = useState('settings')
  const [view, setView] = useState(() => { const linked = window.location.hash.slice(1); return TAB_SCOPES[linked] ? linked : 'overview' })
  const [query, setQuery] = useState('')
  const [userFilter, setUserFilter] = useState('all')
  const [revision, setRevision] = useState(0)
  const [notice, setNotice] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [registerMode, setRegisterMode] = useState(false)
  const [adminKey, setAdminKey] = useState('')
  const [adminEmail, setAdminEmail] = useState('')
  const [announcements, setAnnouncements] = useState([])
  const [changelogs, setChangelogs] = useState([])
  const [suggestions, setSuggestions] = useState([])
  const [botSettings, setBotSettings] = useState({ approvedMessage: '', rejectedMessage: '', profile: { displayName: 'Duckie', username: 'duckie', bio: 'Duckie resmi bildirim hesabı.', avatar: '/assets/duckie-logo.png' } })
  const [announcementTitle, setAnnouncementTitle] = useState('')
  const [announcementContent, setAnnouncementContent] = useState('')
  const [changelogTitle, setChangelogTitle] = useState('')
  const [changelogContent, setChangelogContent] = useState('')
  const [plateDraft, setPlateDraft] = useState({ name: '', label: '', startColor: '#b51630', endColor: '#111216', file: null, focusX: 50, focusY: 50, zoom: 1 })
  const [createdInviteUrl, setCreatedInviteUrl] = useState('')
  const [authNotice, setAuthNotice] = useState('')
  const [operations, setOperations] = useState(null)
  const [campaigns, setCampaigns] = useState([])
  const [warnCategories, setWarnCategories] = useState([])
  const [userInfo, setUserInfo] = useState(null)
  const [warnTarget, setWarnTarget] = useState(null)
  const [coinTarget, setCoinTarget] = useState(null)
  const [coinDraft, setCoinDraft] = useState({ amount: '100', note: '' })
  const [warnDraft, setWarnDraft] = useState({ category: '', note: '' })
  const [announcementTab, setAnnouncementTab] = useState('site')
  const [supportTickets, setSupportTickets] = useState([])
  const [supportOpenCount, setSupportOpenCount] = useState(0)
  const [supportShowAll, setSupportShowAll] = useState(false)
  const [supportThread, setSupportThread] = useState(null)
  const [supportReply, setSupportReply] = useState('')
  const [emailDraft, setEmailDraft] = useState({ audience: 'single', email: '', subject: '', body: '' })
  const officialServerBootstrap = useRef('')

  // Yöneticinin bölüm yetkileri; '*' kök yönetici
  const scopes = admin?.adminScopes || []
  const can = scope => scopes.includes('*') || [scope].flat().some(item => scopes.includes(item))
  const allowedTabs = ADMIN_TABS.filter(([id]) => can(TAB_SCOPES[id]))
  const shownView = can(TAB_SCOPES[view]) ? view : 'denied'
  const openView = id => { setView(id); setQuery(''); try { window.history.replaceState(null, '', `#${id}`) } catch {} }
  // Bağlantıyla gelinmediyse varsayılan bölüm yetkili ilk sekmedir; bağlantıyla gelinen yetkisiz bölümde uyarı gösterilir
  useEffect(() => { if (admin && !window.location.hash && !can(TAB_SCOPES[view]) && allowedTabs.length) setView(allowedTabs[0][0]) }, [admin])
  useEffect(() => {
    if (!token) return
    let active = true
    const headers = { Authorization: `Bearer ${token}` }
    // [ad, yol, gereken bölüm (null: her yönetici), sonuç işleyici]
    const endpoints = [
      ['Yetkiler', '/api/admin/me', null, data => setAdmin(data.user)],
      ['Genel bakış', '/api/admin/overview', ['genel', 'uyeler', 'botlar', 'rozetler', 'eposta'], data => setOverview(data)],
      ['Sunucular', '/api/admin/servers', ['sunucular', 'resmi_sunucu'], data => {
          const officialServers = data.servers || []
          setServers(officialServers)
          if (can('resmi_sunucu') && !officialServers.length && officialServerBootstrap.current !== token) {
            officialServerBootstrap.current = token
            postAdmin('/api/admin/servers', token, {}).then(result => {
              if (!active) return
              setCreatedInviteUrl(result.inviteUrl || '')
              setNotice('Resmi Duckie topluluk sunucusu oluşturuldu.')
              setRevision(value => value + 1)
            }).catch(reason => {
              if (active) setError(reason.message || 'Resmi Duckie sunucusu oluşturulamadı.')
            })
          }
      }],
      ['Duyurular', '/api/admin/announcements', 'duyurular', data => setAnnouncements(data.announcements || [])],
      ['Öneriler', '/api/admin/suggestions', 'oneriler', data => setSuggestions(data.suggestions || [])],
      ['Yamalar', '/api/admin/changelogs', 'yamalar', data => setChangelogs(data.changelogs || [])],
      ['Duckie botu', '/api/admin/bot-settings', 'duckie_botu', data => setBotSettings({ ...(data.settings || {}), profile: data.profile || { displayName: 'Duckie', username: 'duckie', bio: 'Duckie resmi bildirim hesabı.', avatar: '/assets/duckie-logo.png' } })],
      ['Resmi sunucu ayrıntıları', '/api/admin/servers/official', 'resmi_sunucu', data => setOfficialServer(data.server || null)],
      ['Ses ve bağlantı sağlığı', '/api/admin/operations', 'genel', data => setOperations(data)],
      ['E-posta gönderimleri', '/api/admin/email-campaigns', 'eposta', data => setCampaigns(data.campaigns || [])],
      ['Uyarı nedenleri', '/api/admin/warn-categories', 'uyeler', data => setWarnCategories(data.categories || [])],
      ['Destek talepleri', `/api/admin/support/tickets${supportShowAll ? '?status=all' : ''}`, 'destek', data => { setSupportTickets(data.tickets || []); setSupportOpenCount(data.openCount || 0) }],
    ].filter(([, , scope]) => scope === null || can(scope))
    Promise.allSettled(endpoints.map(([, path]) => fetchAdminData(`${API}${path}`, headers))).then(results => {
      if (!active) return
      // Oturum düştüyse (401) veya hesap artık yönetici değilse çıkış yapılır
      const authFailure = results.find((result, index) => result.status === 'rejected' && (result.reason?.status === 401 || (index === 0 && result.reason?.status === 403)))
      if (authFailure) {
        setError('Yönetici oturumunun süresi dolmuş. Lütfen yeniden giriş yap.')
        setToken('')
        return
      }
      results.forEach((result, index) => { if (result.status === 'fulfilled') endpoints[index][3](result.value) })
      const failures = results.flatMap((result, index) => result.status === 'rejected' && !(endpoints[index][1] === '/api/admin/servers/official' && result.reason?.status === 404) ? [`${endpoints[index][0]}: ${result.reason?.message || 'API yanıt vermedi.'}`] : [])
      setError(failures.length ? failures.join(' · ') : '')
    })
    return () => { active = false }
  }, [token, revision, supportShowAll])

  useEffect(() => {
    if (!token || error) return undefined
    return setVisibleInterval(() => setRevision(value => value + 1), 15000)
  }, [token, error])

  const submitLogin = async event => {
    event.preventDefault()
    setBusy(true); setError('')
    try {
      const result = await request('/api/admin/login', { username, password })
      if (result.requiresTotp) setChallengeToken(result.challengeToken)
      else { setToken(result.token); setAdmin(result.user); setPassword('') }
    } catch (reason) { setError(reason.message || 'Giriş başarısız.') }
    finally { setBusy(false) }
  }

  const submitAdminCreate = async event => {
    event.preventDefault(); setBusy(true); setError('')
    try {
      await request('/api/admin/create-account', { username, displayName: username, email: adminEmail, password, adminKey })
      setRegisterMode(false); setAdminKey(''); setError(''); setAuthNotice('Admin hesabı oluşturuldu. Aynı kullanıcı adı ve parolayla giriş yap.')
    } catch (reason) { setError(reason.message || 'Admin hesabı oluşturulamadı.') }
    finally { setBusy(false) }
  }

  const publishAnnouncement = async event => {
    event.preventDefault(); setBusy(true); setError('')
    try {
      await postAdmin('/api/admin/announcements', token, { title: announcementTitle, content: announcementContent })
      setAnnouncementTitle(''); setAnnouncementContent(''); setRevision(value => value + 1)
    } catch (reason) { setError(reason.message || 'Duyuru yayımlanamadı.') }
    finally { setBusy(false) }
  }

  const publishChangelog = async event => {
    event.preventDefault(); setBusy(true); setError('')
    try {
      await postAdmin('/api/admin/changelogs', token, { title: changelogTitle, content: changelogContent })
      setChangelogTitle(''); setChangelogContent(''); setRevision(value => value + 1)
    } catch (reason) { setError(reason.message || 'Yama notu yayımlanamadı.') }
    finally { setBusy(false) }
  }

  const createNameplate = async event => {
    event.preventDefault(); setBusy(true); setError(''); setNotice('')
    try {
      if (!plateDraft.file) throw new Error('Önce görsel veya video seç.')
      const uploadResponse = await fetch(`${API}/api/admin/nameplates/media`, { method: 'POST', headers: { Authorization: `Bearer ${token}`, 'Content-Type': plateDraft.file.type }, body: plateDraft.file })
      const upload = await readJson(uploadResponse)
      const result = await postAdmin('/api/admin/nameplates', token, { name: plateDraft.name, label: plateDraft.label, startColor: plateDraft.startColor, endColor: plateDraft.endColor, videoUrl: upload.videoUrl, focusX: plateDraft.focusX, focusY: plateDraft.focusY, zoom: plateDraft.zoom })
      setPlateDraft({ name: '', label: '', startColor: '#b51630', endColor: '#111216', file: null })
      await refreshNameplateCatalog()
      setNotice(`${result.nameplate.name} isim plakası mağazaya eklendi.`)
    } catch (reason) { setError(reason.message || 'İsim plakası eklenemedi.') }
    finally { setBusy(false) }
  }

  const saveOfficialServer = async event => {
    event.preventDefault(); setBusy(true); setError('')
    try {
      const result = await patchAdmin('/api/admin/servers/official', token, officialServer)
      setOfficialServer(result.server)
      setNotice('Duckie sunucusu ayarları kaydedildi.')
      setRevision(value => value + 1)
    } catch (reason) { setError(reason.message || 'Sunucu ayarları kaydedilemedi.') }
    finally { setBusy(false) }
  }

  // Kategori/kanal kartlarından gelen tek bir değişikliği hemen kaydeder
  const saveOfficialStructure = async structure => {
    setBusy(true); setError(''); setNotice('')
    try {
      const result = await patchAdmin('/api/admin/servers/official', token, { ...officialServer, ...structure })
      setOfficialServer(result.server)
      setNotice('Duckie sunucusunun kategori ve kanalları kaydedildi.')
      setRevision(value => value + 1)
      return true
    } catch (reason) { setError(reason.message || 'Kategori ve kanallar kaydedilemedi.'); return false }
    finally { setBusy(false) }
  }

  const setServerVerified = async server => {
    setBusy(true); setError(''); setNotice('')
    try {
      await patchAdmin(`/api/admin/servers/${encodeURIComponent(server.id)}/verified`, token, { verified: !server.verified })
      setServers(current => current.map(item => item.id === server.id ? { ...item, verified: !server.verified } : item))
      setNotice(`${server.name} sunucusunun doğrulama rozeti ${server.verified ? 'kaldırıldı' : 'verildi'}.`)
    } catch (reason) { setError(reason.message || 'Sunucu doğrulama durumu değiştirilemedi.') }
    finally { setBusy(false) }
  }

  const uploadAdminMedia = async (ownerId, file, kind) => {
    const response = await fetch(`${API}/api/admin/profile-media/${encodeURIComponent(ownerId)}/${kind}`, {
      method: 'PUT',
      headers: { Authorization: `Bearer ${token}`, 'Content-Type': file.type },
      body: file,
    })
    return readJson(response)
  }

  const saveBotProfile = async profile => {
    const result = await patchAdmin('/api/admin/bot-settings', token, { ...botSettings, profile: { ...botSettings.profile, ...profile } })
    setBotSettings(value => ({ ...value, ...result.settings, profile: result.profile || { ...value.profile, ...profile } }))
    setEditingAdminProfile(false)
    setNotice('Duckie bot profili kaydedildi.')
  }

  const saveOfficialIcon = async profile => {
    const updated = { ...officialServer, icon: profile.avatar || '' }
    const result = await patchAdmin('/api/admin/servers/official', token, updated)
    setOfficialServer(result.server)
    setEditingServerIcon(false)
    setNotice('Duckie sunucu simgesi kaydedildi.')
  }


  const reviewSuggestion = async (suggestion, decision) => {
    setBusy(true); setError(''); setNotice('')
    try {
      const result = await patchAdmin(`/api/admin/suggestions/${encodeURIComponent(suggestion.id)}`, token, { decision })
      setNotice(`Öneri kararı verildi ve Duckie DM’i gönderildi.${result.emailSent ? ' E-posta da gönderildi.' : ''}`)
      setRevision(value => value + 1)
    } catch (reason) { setError(reason.message || 'Öneri değerlendirilemedi.') }
    finally { setBusy(false) }
  }

  const saveBotSettings = async event => {
    event.preventDefault(); setBusy(true); setError(''); setNotice('')
    try {
      const result = await patchAdmin('/api/admin/bot-settings', token, botSettings)
      setBotSettings(value => ({ ...value, ...result.settings, profile: result.profile || value.profile }))
      setNotice('Duckie botu profili ve mesaj şablonları kaydedildi.')
    } catch (reason) { setError(reason.message || 'Bot ayarları kaydedilemedi.') }
    finally { setBusy(false) }
  }

  const submitTotp = async event => {
    event.preventDefault()
    setBusy(true); setError('')
    try {
      const result = await request('/api/admin/complete-login', { challengeToken, code: totpCode })
      if (!result.token) throw new Error(result.message || 'Authenticator doğrulaması tamamlanamadı.')
      setToken(result.token); setAdmin(result.user); setChallengeToken(''); setTotpCode('')
    } catch (reason) { setError(reason.message || 'Doğrulama başarısız.') }
    finally { setBusy(false) }
  }

  if (!token) return <main className={styles.loginShell}><div className={styles.loginGlow} /><section className={styles.loginCard}>
    <div className={styles.brand}><span className={styles.brandMark}><img src="/assets/duckie-logo.png" alt="" /></span><span>DUCKIE <b>CONTROL</b></span></div>
    <span className={styles.eyebrow}>Yönetici girişi</span>
    <h1>{challengeToken ? 'Kimliğini doğrula' : registerMode ? 'Admin hesabı oluştur' : 'Yönetim paneli'}</h1>
    <p>{challengeToken ? 'Authenticator uygulamandaki tek kullanımlık kodu gir.' : registerMode ? 'Sunucunun server/.env veya proje kökündeki .env dosyasında tanımlı ADMIN_KEY gerekli (6–128 karakter).' : 'Duckie platformunu yönetmek için yönetici hesabınla giriş yap.'}</p>
    {authNotice && <div className={styles.notice}>{authNotice}</div>}
    <form onSubmit={challengeToken ? submitTotp : registerMode ? submitAdminCreate : submitLogin}>
      {challengeToken ? <label>Authenticator kodu<input autoFocus inputMode="numeric" autoComplete="one-time-code" value={totpCode} onChange={event => setTotpCode(event.target.value)} maxLength={6} placeholder="000000" /></label> : <><label>{registerMode ? 'Admin kullanıcı adı' : 'Admin kullanıcı adı veya e-posta'}<input autoFocus autoComplete="username" value={username} onChange={event => setUsername(event.target.value)} placeholder={registerMode ? 'duckie-admin' : 'Yönetici hesabın'} /></label>{registerMode && <label>E-posta<input type="email" autoComplete="email" value={adminEmail} onChange={event => setAdminEmail(event.target.value)} placeholder="admin@duckie.com.tr" /></label>}<label>Şifre<input type="password" autoComplete={registerMode ? 'new-password' : 'current-password'} value={password} onChange={event => setPassword(event.target.value)} placeholder="••••••••••••••••" /></label>{registerMode && <label>ADMIN_KEY<input type="password" autoComplete="off" value={adminKey} onChange={event => setAdminKey(event.target.value.slice(0, 128))} maxLength={128} placeholder="6–128 karakter" /></label>}</>}
      {error && <div className={styles.error} role="alert">{error}</div>}
      <button disabled={busy || (challengeToken ? totpCode.length < 6 : !username || !password || (registerMode && (adminKey.length < 6 || !adminEmail)))}>{busy ? 'Kontrol ediliyor…' : challengeToken ? 'Doğrula ve devam et' : registerMode ? 'Admin hesabını oluştur' : 'Güvenli giriş yap'}<span>↗</span></button>
    </form>
    {!challengeToken && <button type="button" className={styles.authModeToggle} onClick={() => { setRegisterMode(value => !value); setError('') }}>{registerMode ? 'Zaten hesabın var mı? Admin girişine dön' : 'ADMIN_KEY ile admin hesabı oluştur'}</button>}
    <small className={styles.loginFoot}><i /> Şifrelenmiş oturum · Yalnızca yönetici hesapları</small>
  </section></main>

  const users = overview?.users || []
  const filteredUsers = users.filter(user => `${user.displayName} ${user.username} ${user.email}`.toLocaleLowerCase('tr-TR').includes(query.toLocaleLowerCase('tr-TR')) && (userFilter === 'all' || (userFilter === 'active' && user.active && !user.disabledAt) || (userFilter === 'disabled' && user.disabledAt)))
  const filteredServers = servers.filter(server => `${server.name} ${server.id}`.toLocaleLowerCase('tr-TR').includes(query.toLocaleLowerCase('tr-TR')))
  const changeUserState = async (user, operation) => {
    const reason = operation === 'disable' ? await appPrompt(`${user.displayName || user.username} hesabının kapatılma açıklaması (üyeye e-postayla gönderilir):`, 'Duckie topluluk kurallarının ihlali') : ''
    if (operation === 'disable' && reason === null) return
    const verb = operation === 'disable' ? 'geçici olarak kapatmak' : 'yeniden açmak'
    if (!await appConfirm(`${user.displayName || user.username} hesabını ${verb} istediğine emin misin?`)) return
    setBusy(true); setError(''); setNotice('')
    try {
      const response = await fetch(`${API}/api/admin/users/${encodeURIComponent(user.id)}`, { method: 'PATCH', headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' }, body: JSON.stringify({ operation, reason }) })
      const result = await readJson(response)
      setNotice(operation === 'disable' ? (result.emailSent ? 'Hesap kapatıldı; bilgilendirme e-postası gönderildi.' : 'Hesap kapatıldı. SMTP ayarı olmadığı veya e-posta gönderilemediği için bildirim e-postası gönderilmedi.') : 'Hesap yeniden açıldı.')
      setRevision(value => value + 1)
    } catch (reason) { setError(reason.message || 'Hesap durumu değiştirilemedi.') }
    finally { setBusy(false) }
  }
  const openUserInfo = async user => {
    setError('')
    try { setUserInfo((await adminRequest(`/api/admin/users/${encodeURIComponent(user.id)}/info`, token, 'GET')).user) }
    catch (reason) { setError(reason.message || 'Üye bilgisi alınamadı.') }
  }
  const submitCoins = async event => {
    event.preventDefault()
    const amount = Math.floor(Number(coinDraft.amount))
    if (!coinTarget || !Number.isFinite(amount) || amount < 1) return
    setBusy(true); setError(''); setNotice('')
    try {
      const result = await postAdmin(`/api/admin/users/${encodeURIComponent(coinTarget.id)}/coins`, token, { amount, note: coinDraft.note })
      setNotice(`${coinTarget.displayName || coinTarget.username} hesabına ${amount.toLocaleString('tr-TR')} DuckCoin gönderildi. Yeni bakiye: ${Number(result.coins).toLocaleString('tr-TR')}.`)
      setCoinTarget(null); setCoinDraft({ amount: '100', note: '' })
    } catch (reason) { setError(reason.message || 'DuckCoin gönderilemedi.') }
    finally { setBusy(false) }
  }

  const submitWarning = async event => {
    event.preventDefault()
    if (!warnTarget || !warnDraft.category) return
    setBusy(true); setError(''); setNotice('')
    try {
      const result = await postAdmin(`/api/admin/users/${encodeURIComponent(warnTarget.id)}/warn`, token, warnDraft)
      setNotice(`${warnTarget.displayName || warnTarget.username} uyarıldı. Toplam uyarı: ${result.count}. Duckie botu üyeye bildirim gönderdi.`)
      setWarnTarget(null); setWarnDraft({ category: '', note: '' })
      if (userInfo?.id === warnTarget.id) openUserInfo(warnTarget)
    } catch (reason) { setError(reason.message || 'Uyarı verilemedi.') }
    finally { setBusy(false) }
  }
  const sendEmailCampaign = async event => {
    event.preventDefault()
    if (emailDraft.audience === 'all' && !await appConfirm(`Bu e-posta doğrulanmış tüm üyelere gönderilecek. Devam edilsin mi?`)) return
    setBusy(true); setError(''); setNotice('')
    try {
      const result = await postAdmin('/api/admin/email-campaigns', token, emailDraft)
      setNotice(result.message || 'E-posta gönderimi başlatıldı.')
      setEmailDraft(current => ({ ...current, subject: '', body: '' }))
      setRevision(value => value + 1)
    } catch (reason) { setError(reason.message || 'E-posta gönderilemedi.') }
    finally { setBusy(false) }
  }
  const openSupportTicket = async id => {
    setError('')
    try { setSupportThread(await adminRequest(`/api/admin/support/tickets/${encodeURIComponent(id)}`, token, 'GET')); setSupportReply('') }
    catch (reason) { setError(reason.message || 'Destek talebi açılamadı.') }
  }
  const sendSupportReply = async event => {
    event.preventDefault()
    if (!supportThread || !supportReply.trim()) return
    setBusy(true); setError(''); setNotice('')
    try {
      const result = await postAdmin(`/api/admin/support/tickets/${encodeURIComponent(supportThread.ticket.id)}/messages`, token, { message: supportReply })
      setNotice(result.notified ? 'Yanıt gönderildi; Duckie botu üyeye bildirdi.' : 'Yanıt kaydedildi.')
      await openSupportTicket(supportThread.ticket.id)
      setRevision(value => value + 1)
    } catch (reason) { setError(reason.message || 'Yanıt gönderilemedi.') }
    finally { setBusy(false) }
  }
  const setSupportStatus = async status => {
    if (!supportThread) return
    setBusy(true); setError('')
    try {
      await patchAdmin(`/api/admin/support/tickets/${encodeURIComponent(supportThread.ticket.id)}`, token, { status })
      await openSupportTicket(supportThread.ticket.id)
      setRevision(value => value + 1)
    } catch (reason) { setError(reason.message || 'Talep durumu değiştirilemedi.') }
    finally { setBusy(false) }
  }
  const eligibleEmailCount = (overview?.users || []).filter(user => user.email && user.emailVerified && !user.isAdmin && !user.disabledAt).length
  const announcementShown = !can('duyurular') ? 'email' : !can('eposta') ? 'site' : announcementTab
  return <main className={styles.dashboard}>
    <aside className={styles.navRail}><div className={styles.brandMark}><img src="/assets/duckie-logo.png" alt="" /></div><div className={styles.navDivider} />{allowedTabs.map(([id,icon,label]) => <button key={id} className={view===id?styles.navActive:''} onClick={() => openView(id)} title={label}><span className={styles.navIcon}>{icon}</span><span className={styles.navLabel}>{label}</span>{id === 'users' && overview?.stats?.users != null && <b className={styles.navCount}>{overview.stats.users}</b>}{id === 'support' && supportOpenCount > 0 && <b className={`${styles.navCount} ${styles.navCountAccent}`}>{supportOpenCount}</b>}{id === 'suggestions' && suggestions.some(item => item.status === 'pending') && <b className={`${styles.navCount} ${styles.navCountAccent}`}>{suggestions.filter(item => item.status === 'pending').length}</b>}</button>)}<button className={styles.logout} onClick={async () => { try { await fetch(`${API}/api/admin/logout`, { method: 'POST', headers: { Authorization: `Bearer ${token}` } }) } finally { setToken(''); setAdmin(null); setOverview(null) } }} title="Oturumu kapat">↪</button></aside>
    <section className={styles.dashMain}>
      <header className={styles.dashHeader}><div><span className={styles.eyebrow}>Yönetim paneli</span><h1>{{denied:'Erişim yok',staff:'Ekip',bots:'Botlar',shield:'Kalkan',cosmetics:'Çerçeve ve efekt',overview:'Genel Bakış',users:'Üye Yönetimi',badges:'Rozet yönetimi',servers:'Sunucu Yönetimi',announcements:'Duyurular',changelogs:'Yamalar',suggestions:'Öneri Kutusu',support:'Destek',bot:'Duckie botu',nameplates:'İsim plakaları'}[view]}</h1></div><div className={styles.adminIdentity}><span className={styles.adminAvatar}>{(admin?.displayName || 'A')[0]}</span><span><strong>{admin?.displayName}</strong><small>{scopes.includes('*') ? 'Platform yöneticisi' : 'Bölüm yöneticisi'}</small></span><i /></div></header>
      {error && <div className={styles.error} role="alert"><span>{error}</span><button type="button" className={styles.retryButton} onClick={() => { setError(''); setRevision(value => value + 1) }}>Yeniden dene</button></div>}{notice && <div className={styles.notice}>{notice}</div>}
      {shownView === 'overview' && <><section className={styles.welcome}><div><span className={styles.eyebrow}>Genel bakış<i /></span><h2>Her şey tek merkezde.</h2><p>Kayıtlı üyeleri, canlı oturumları ve toplulukları anlık takip et.</p><button className={styles.primaryAction} onClick={() => setView('users')}>Üye merkezini aç <span>↗</span></button></div><div className={styles.welcomeArt}><video src="/assets/ordek.mp4" autoPlay muted loop playsInline aria-hidden="true" /></div></section><section className={styles.statGrid}>{[['Kayıtlı Üye',overview?.stats?.users ?? '—','♙'],['Şu An Aktif',overview?.stats?.activeUsers ?? '—','●'],['Sunucu',servers.length,'◈'],['Hesabı Kapalı',overview?.stats?.suspendedUsers ?? '—','⌑'],['Doğrulanmış',overview?.stats?.verifiedUsers ?? '—','✓'],['Bekleyen İstek',overview?.stats?.pendingFriendRequests ?? '—','⌁']].map(([label,value,icon])=><article className={styles.statCard} key={label}><span>{icon}</span><small>{label}</small><strong>{value}</strong><i /></article>)}</section><section className={styles.panelCard}><div className={styles.panelHeading}><div><span className={styles.eyebrow}>CANLI DURUM</span><h2>Ses ve bağlantı sağlığı</h2><p>{operations?.turnAvailable ? 'TURN aktarımı etkin; farklı ağlardaki üyeler bağlanabilir.' : 'TURN aktarımı ayarlı değil; farklı ağlardaki üyeler arasında ses geçmeyebilir.'}</p></div></div><div className={styles.opsGrid}>{[['Bağlı oturum', operations?.connectedSockets], ['Aktif ses odası', operations?.activeVoiceRooms], ['Sesteki üye', operations?.voiceParticipants], ['Süren DM araması', operations?.dmCalls], ['Çalan arama', operations?.ringingCalls]].map(([label, value]) => <article key={label} className={styles.opsCard}><small>{label}</small><strong>{value ?? '—'}</strong></article>)}</div>{operations?.rooms?.length ? <div className={styles.rows}>{operations.rooms.map((room, index) => <article key={index} className={styles.serverRow}><span className={styles.serverIcon}>♫</span><span className={styles.rowPrimary}><strong>{room.label}</strong><small>{room.speaking} konuşuyor · {room.streaming} yayında</small></span><span className={styles.serverMetric}>{room.participantCount}<small>kişi</small></span></article>)}</div> : <p className={styles.empty}>Şu anda açık ses odası yok.</p>}</section><section className={styles.panelCard}><div className={styles.panelHeading}><div><span className={styles.eyebrow}>Son kayıtlar</span><h2>Son üyeler</h2></div><button onClick={() => setView('users')}>Tüm üyeler <span>→</span></button></div><UserRows users={users.slice(0,6)} /></section><section className={styles.panelCard}><div className={styles.panelHeading}><div><span className={styles.eyebrow}>Topluluklar</span><h2>Sunucular</h2></div><button onClick={() => setView('servers')}>Tüm sunucular <span>→</span></button></div><ServerRows servers={servers.slice(0,6)} /></section></>}
      {shownView === 'users' && <section className={styles.panelCard}><div className={styles.panelHeading}><div><span className={styles.eyebrow}>Üyeler</span><h2>Tüm kayıtlı üyeler</h2></div><div className={styles.headingTools}><div className={styles.filters}>{[['all','Tümü'],['active','Aktif'],['disabled','Kapalı']].map(([id,label])=><button key={id} className={userFilter===id?styles.filterActive:''} onClick={() => setUserFilter(id)}>{label}</button>)}</div><label className={styles.search}>⌕ <input value={query} onChange={event => setQuery(event.target.value)} placeholder="İsim, kullanıcı adı veya e-posta ara" /></label></div></div><UserRows users={filteredUsers} onToggle={changeUserState} onInfo={openUserInfo} onCoins={user => { setCoinTarget(user); setCoinDraft({ amount: '100', note: '' }) }} onWarn={user => { setWarnTarget(user); setWarnDraft({ category: warnCategories[0] || '', note: '' }) }} busy={busy} /></section>}
      {shownView === 'shield' && <AdminShield token={token} />}
      {shownView === 'staff' && <AdminStaff token={token} scopes={scopes} />}
      {shownView === 'denied' && <section className={styles.panelCard} role="alert"><div className={styles.panelHeading}><div><span className={styles.eyebrow}>Erişim yok</span><h2>Bu bölüm için yetkin yok</h2><p>Bu bölümü görmek için yönetici ekibinden bölüm izni iste.{allowedTabs.length ? '' : ' Hesabına henüz hiçbir bölüm atanmamış.'}</p></div>{allowedTabs.length > 0 && <button type="button" className={styles.primaryAction} onClick={() => openView(allowedTabs[0][0])}>{allowedTabs[0][2]} bölümüne git</button>}</div></section>}
      {shownView === 'cosmetics' && <AdminCosmetics token={token} />}
      {shownView === 'bots' && <AdminBots token={token} bots={overview?.bots || []} onChanged={(botId, disabledAt) => setOverview(current => current ? ({ ...current, bots: (current.bots || []).map(bot => bot.id === botId ? { ...bot, disabledAt } : bot) }) : current)} />}
      {shownView === 'badges' && <BadgeManagement token={token} users={users} onSaved={(userId, badges) => setOverview(current => current ? ({ ...current, users: current.users.map(user => user.id === userId ? { ...user, badges } : user) }) : current)} />}
      {shownView === 'servers' && <>{can('sunucular') && <section className={styles.panelCard}><div className={styles.panelHeading}><div><span className={styles.eyebrow}>SUNUCU YÖNETİMİ</span><h2>Sunucular ve doğrulama</h2><p>Sunucuların doğrulama durumunu ve Duckie topluluğunu buradan yönet.</p></div></div><ServerRows servers={filteredServers} onToggleVerified={setServerVerified} busy={busy} /></section>}{can('resmi_sunucu') && <section className={styles.panelCard}><div className={styles.panelHeading}><div><span className={styles.eyebrow}>RESMİ TOPLULUK</span><h2>Duckie sunucusu</h2><p>Resmi sunucunun bilgilerini, keşfedilebilirliğini ve kanallarını buradan yönet.</p></div></div>{createdInviteUrl && <div className={styles.inviteResult}>Davet bağlantısı <a href={createdInviteUrl}>{createdInviteUrl}</a><button onClick={() => navigator.clipboard?.writeText(createdInviteUrl)}>Kopyala</button></div>}<ServerRows servers={filteredServers.filter(server => server.isOfficial)} />{officialServer && <><div className={styles.filters}><button className={serverTab==='settings'?styles.filterActive:''} onClick={() => setServerTab('settings')}>Sunucu ayarları</button><button className={serverTab==='structure'?styles.filterActive:''} onClick={() => setServerTab('structure')}>Kategoriler ve kanallar</button></div>{serverTab === 'settings' ? <form className={styles.adminComposer} onSubmit={saveOfficialServer}><label>Sunucu adı<input value={officialServer.name} maxLength={80} onChange={event => setOfficialServer(current => ({ ...current, name: event.target.value }))} required /></label><label>Açıklama<textarea value={officialServer.description || ''} maxLength={500} onChange={event => setOfficialServer(current => ({ ...current, description: event.target.value }))} /></label><div className={styles.adminComposer}><strong>Sunucu simgesi</strong>{officialServer.icon && <img src={officialServer.icon} alt="Duckie sunucu simgesi önizlemesi" style={{ width: 88, height: 88, borderRadius: 18, objectFit: 'cover' }} />}<button type="button" className={styles.previewButton} onClick={() => setEditingServerIcon(true)}>Görsel yükle ve kırp</button></div><label>Katılım<select value={officialServer.access || 'invite'} onChange={event => setOfficialServer(current => ({ ...current, access: event.target.value }))}><option value="invite">Davet bağlantısı ile</option><option value="discoverable">Sunucu keşfet bölümünde açık</option></select></label><label><span><input type="checkbox" checked={officialServer.settings?.showMemberList !== false} onChange={event => setOfficialServer(current => ({ ...current, settings: { ...current.settings, showMemberList: event.target.checked } }))} /> Üye listesini göster</span></label><label>Varsayılan bildirimler<select value={officialServer.settings?.defaultNotifications === 'all' ? 'all' : 'mentions'} onChange={event => setOfficialServer(current => ({ ...current, settings: { ...current.settings, defaultNotifications: event.target.value } }))}><option value="mentions">Yalnızca bahsetmeler</option><option value="all">Tüm mesajlar</option></select></label><button disabled={busy}>Ayarları kaydet</button></form> : <OfficialServerStructure server={officialServer} busy={busy} onSave={saveOfficialStructure} styles={styles} />}</>}</section>}</>}
      {shownView === 'announcements' && can('duyurular') && can('eposta') && <div className={`${styles.filters} ${styles.tabBar}`} role="tablist"><button role="tab" aria-selected={announcementTab === 'site'} className={announcementTab === 'site' ? styles.filterActive : ''} onClick={() => setAnnouncementTab('site')}>Uygulama duyuruları</button><button role="tab" aria-selected={announcementTab === 'email'} className={announcementTab === 'email' ? styles.filterActive : ''} onClick={() => setAnnouncementTab('email')}>E-posta gönderimi</button></div>}{shownView === 'announcements' && announcementShown === 'email' && <section className={styles.panelCard}><div className={styles.panelHeading}><div><span className={styles.eyebrow}>TOPLULUĞA HABER VER</span><h2>E-posta gönder</h2><p>Bir kişiye ya da e-postası doğrulanmış tüm üyelere Duckie e-postası gönder. SMTP ayarı gerekir.</p></div></div><form className={styles.adminComposer} onSubmit={sendEmailCampaign}><div className={styles.filters}><button type="button" aria-pressed={emailDraft.audience === 'single'} className={emailDraft.audience === 'single' ? styles.filterActive : ''} onClick={() => setEmailDraft(current => ({ ...current, audience: 'single' }))}>Bir kişiye gönder</button><button type="button" aria-pressed={emailDraft.audience === 'all'} className={emailDraft.audience === 'all' ? styles.filterActive : ''} onClick={() => setEmailDraft(current => ({ ...current, audience: 'all' }))}>Toplu mail gönder · {eligibleEmailCount}</button></div>{emailDraft.audience === 'single' && <input type="email" value={emailDraft.email} onChange={event => setEmailDraft(current => ({ ...current, email: event.target.value }))} placeholder="Üyenin e-posta adresi" required />}<input value={emailDraft.subject} onChange={event => setEmailDraft(current => ({ ...current, subject: event.target.value }))} minLength={3} maxLength={140} placeholder="Konu" required /><textarea value={emailDraft.body} onChange={event => setEmailDraft(current => ({ ...current, body: event.target.value }))} minLength={3} maxLength={10000} placeholder="Mesaj" required /><button disabled={busy}>{emailDraft.audience === 'all' ? 'Toplu gönderimi başlat' : 'E-postayı gönder'}</button></form><div className={styles.adminItemList}>{campaigns.length ? campaigns.map(item => <article key={item.id}><div><strong>{item.subject}</strong><p>{item.audience === 'all' ? 'Toplu gönderim' : 'Tek kişi'} · {item.sent}/{item.total} gönderildi{item.failed ? ` · ${item.failed} başarısız` : ''} · {item.status === 'sending' ? 'Gönderiliyor' : item.status === 'failed' ? 'Başarısız' : 'Tamamlandı'}</p><small>{item.createdBy} · {new Date(item.createdAt).toLocaleString('tr-TR')}</small></div></article>) : <p className={styles.empty}>Henüz e-posta gönderilmedi.</p>}</div></section>}{shownView === 'announcements' && announcementShown === 'site' && <section className={styles.panelCard}><div className={styles.panelHeading}><div><span className={styles.eyebrow}>Duyurular</span><h2>Duyuru yayımla</h2></div></div><form className={styles.adminComposer} onSubmit={publishAnnouncement}><input value={announcementTitle} onChange={event => setAnnouncementTitle(event.target.value)} minLength={3} maxLength={100} placeholder="Duyuru başlığı" required /><textarea value={announcementContent} onChange={event => setAnnouncementContent(event.target.value)} minLength={3} maxLength={4000} placeholder="Duyuru metni" required /><button disabled={busy}>Duyuruyu yayımla</button></form><div className={styles.adminItemList}>{announcements.map(item => <article key={item.id}><div><strong>{item.title}</strong><p>{item.content}</p><small>{new Date(item.createdAt).toLocaleString('tr-TR')}</small></div><button disabled={busy} onClick={async () => { try { await deleteAdmin(`/api/admin/announcements/${encodeURIComponent(item.id)}`, token); setRevision(value => value + 1) } catch (reason) { setError(reason.message) } }}>Kaldır</button></article>)}</div></section>}
      {shownView === 'changelogs' && <section className={styles.panelCard}><div className={styles.panelHeading}><div><span className={styles.eyebrow}>Yama notları</span><h2>Yama notu yayımla</h2></div></div><form className={styles.adminComposer} onSubmit={publishChangelog}><input value={changelogTitle} onChange={event => setChangelogTitle(event.target.value)} minLength={3} maxLength={100} placeholder="Güncelleme başlığı veya sürüm" required /><textarea value={changelogContent} onChange={event => setChangelogContent(event.target.value)} minLength={3} maxLength={3000} placeholder="Kullanıcıların bilmesi gereken kısa değişiklikler" required /><button disabled={busy}>Yama notunu yayımla</button></form><div className={styles.adminItemList}>{changelogs.map(item => <article key={item.id}><div><strong>{item.title}</strong><p>{item.content}</p><small>{new Date(item.createdAt).toLocaleString('tr-TR')}</small></div></article>)}</div></section>}
      {shownView === 'support' && <section className={styles.panelCard}><div className={styles.panelHeading}><div><span className={styles.eyebrow}>Destek</span><h2>Destek talepleri</h2><p>Yanıtsız talepler 24 saat, kapatılan talepler 1 saat sonra silinir. Yanıtlar üyeye Duckie botuyla bildirilir.</p></div><div className={styles.filters}><button className={!supportShowAll ? styles.filterActive : ''} onClick={() => setSupportShowAll(false)}>Açık</button><button className={supportShowAll ? styles.filterActive : ''} onClick={() => setSupportShowAll(true)}>Tümü</button></div></div><div className={styles.supportGrid}><div className={styles.adminItemList}>{supportTickets.length ? supportTickets.map(ticket => <article key={ticket.id} className={supportThread?.ticket?.id === ticket.id ? styles.supportActive : ''}><div><strong>{ticket.kind === 'appeal' ? 'İtiraz · ' : ''}{ticket.subject}</strong><p>{ticket.lastMessage}</p><small>{ticket.displayName} (@{ticket.username}) · {ticket.status === 'open' ? 'Yanıt bekliyor' : ticket.status === 'answered' ? 'Yanıtlandı' : 'Kapatıldı'} · {new Date(ticket.updatedAt).toLocaleString('tr-TR')}</small></div><button type="button" onClick={() => openSupportTicket(ticket.id)}>Aç</button></article>) : <p className={styles.empty}>Bekleyen destek talebi yok.</p>}</div>{supportThread && <article className={styles.supportPanel}><header><div><strong>{supportThread.ticket.subject}</strong><small>{supportThread.ticket.displayName} · {supportThread.ticket.email || 'e-posta yok'}</small></div><span className={styles.reviewActions}>{supportThread.ticket.status !== 'closed' ? <button disabled={busy} onClick={() => setSupportStatus('closed')}>Kapat</button> : <button disabled={busy} onClick={() => setSupportStatus('open')}>Yeniden aç</button>}</span></header><div className={styles.supportMessages}>{supportThread.messages.map(item => <div key={item.id} className={item.authorType === 'admin' ? styles.supportFromAdmin : ''}><small>{item.authorType === 'admin' ? 'Duckie ekibi' : supportThread.ticket.displayName} · {new Date(item.createdAt).toLocaleString('tr-TR')}</small><p>{item.body}</p></div>)}</div>{supportThread.ticket.status !== 'closed' && <form className={styles.adminComposer} onSubmit={sendSupportReply}><textarea value={supportReply} onChange={event => setSupportReply(event.target.value)} maxLength={4000} placeholder="Yanıtın" required /><button disabled={busy || !supportReply.trim()}>Yanıtı gönder</button></form>}</article>}</div></section>}
      {shownView === 'suggestions' && <section className={styles.panelCard}><div className={styles.panelHeading}><div><span className={styles.eyebrow}>Öneriler</span><h2>Öneriler · yalnızca yöneticiler</h2></div></div><div className={styles.adminItemList}>{suggestions.length ? suggestions.map(item => <article key={item.id}><div><strong>{item.serverName} · {item.authorName}</strong><p>{item.content}</p><small>{item.authorEmail} · {new Date(item.createdAt).toLocaleString('tr-TR')} · {item.status === 'pending' ? 'İnceleniyor' : item.status === 'approved' ? 'Onaylandı' : 'Reddedildi'}</small></div>{item.status === 'pending' && <span className={styles.reviewActions}><button disabled={busy} onClick={() => reviewSuggestion(item, 'approved')}>Onayla</button><button disabled={busy} onClick={() => reviewSuggestion(item, 'rejected')}>Reddet</button></span>}</article>) : <p className={styles.empty}>Henüz öneri yok.</p>}</div></section>}
      {shownView === 'bot' && <section className={styles.panelCard}><div className={styles.panelHeading}><div><span className={styles.eyebrow}>Bot mesajları</span><h2>Duckie bot profili ve mesajları</h2><p>Bot resmi hesap rozetiyle görünür. Mesaj şablonlarında <code>{'{name}'}</code> görünen ad, <code>{'{server}'}</code> sunucu adı olur.</p></div><button type="button" className={styles.primaryAction} onClick={() => setEditingAdminProfile(true)}>Bot profilini düzenle</button></div><form className={styles.adminComposer} onSubmit={saveBotSettings}><label>Yeni hesaba hoş geldin<textarea value={botSettings.welcomeMessage || ""} onChange={event => setBotSettings(value => ({ ...value, welcomeMessage: event.target.value }))} minLength={3} maxLength={1000} required /></label><label>Karşılama turu (boş bırakılırsa gönderilmez)<textarea value={botSettings.welcomeTourMessage || ""} onChange={event => setBotSettings(value => ({ ...value, welcomeTourMessage: event.target.value }))} maxLength={1000} /></label><label>İlk adım önerisi (boş bırakılırsa gönderilmez)<textarea value={botSettings.welcomeTipMessage || ""} onChange={event => setBotSettings(value => ({ ...value, welcomeTipMessage: event.target.value }))} maxLength={1000} /></label><label>Öneri onaylandı<textarea value={botSettings.approvedMessage} onChange={event => setBotSettings(value => ({ ...value, approvedMessage: event.target.value }))} minLength={3} maxLength={1000} required /></label><label>Öneri reddedildi<textarea value={botSettings.rejectedMessage} onChange={event => setBotSettings(value => ({ ...value, rejectedMessage: event.target.value }))} minLength={3} maxLength={1000} required /></label><button disabled={busy}>Mesaj şablonlarını kaydet</button></form></section>}
      {editingAdminProfile && <ProfileEditorModal key={`bot-${botSettings.profile?.avatar || ''}-${botSettings.profile?.banner || ''}`} profile={{ ...botSettings.profile, id: 'duckie-system-bot', username: botSettings.profile?.username || 'duckie', displayName: botSettings.profile?.displayName || 'Duckie', bio: botSettings.profile?.bio || 'Duckie resmi bildirim hesabı.', avatar: botSettings.profile?.avatar || '/assets/duckie-logo.png', avatarMediaType: botSettings.profile?.avatarMediaType || '', banner: botSettings.profile?.banner || '', bannerMediaType: botSettings.profile?.bannerMediaType || '', customStatus: botSettings.profile?.customStatus || '', nameplate: botSettings.profile?.nameplate || '', isBot: true, isOfficial: true, verified: true }} title="Duckie bot profilini düzenle" onClose={() => setEditingAdminProfile(false)} uploadMedia={(file, kind) => uploadAdminMedia('duckie-system-bot', file, kind)} onSaveProfile={saveBotProfile} />}
      {editingServerIcon && officialServer && <ProfileEditorModal key={`server-icon-${officialServer.icon || ''}`} profile={{ id: `duckie-server-${officialServer.id}`, username: 'duckie', displayName: officialServer.name, bio: officialServer.description || '', avatar: officialServer.icon || '', avatarMediaType: '', banner: '', customStatus: '' }} title="Duckie sunucu simgesini düzenle" avatarOnly onClose={() => setEditingServerIcon(false)} uploadMedia={(file, kind) => uploadAdminMedia(`duckie-server-${officialServer.id}`, file, kind)} onSaveProfile={saveOfficialIcon} />}
      {shownView === 'nameplates' && <section className={styles.panelCard}><div className={styles.panelHeading}><div><span className={styles.eyebrow}>Kozmetikler</span><h2>Mağaza isim plakaları</h2><p>Görsel (PNG, JPG, GIF, WebP) veya video (MP4, WebM) ekle. Dosya 25 MB sınırında olmalı; seçilen renkler medyanın görünmediği alanın zeminini oluşturur.</p></div></div><form className={styles.adminComposer} onSubmit={createNameplate}><label>Plaka adı<input value={plateDraft.name} onChange={event => setPlateDraft(current => ({ ...current, name: event.target.value }))} maxLength={32} minLength={2} placeholder="Aurora" required /></label><label>Plakada görünen kısa etiket<input value={plateDraft.label} onChange={event => setPlateDraft(current => ({ ...current, label: event.target.value }))} maxLength={20} minLength={2} placeholder="AURORA" required /></label><label>Başlangıç rengi<input type="color" value={plateDraft.startColor} onChange={event => setPlateDraft(current => ({ ...current, startColor: event.target.value }))} /></label><label>Bitiş rengi<input type="color" value={plateDraft.endColor} onChange={event => setPlateDraft(current => ({ ...current, endColor: event.target.value }))} /></label><label>Plaka görseli veya videosu<input type="file" accept="image/png,image/jpeg,image/gif,image/webp,video/mp4,video/webm" onChange={event => setPlateDraft(current => ({ ...current, file: event.target.files?.[0] || null, focusX: 50, focusY: 50, zoom: 1 }))} required /></label><div style={{ gridColumn: '1 / -1' }}><PlateFramer file={plateDraft.file} value={plateDraft} onChange={frame => setPlateDraft(current => ({ ...current, ...frame }))} label={plateDraft.label} startColor={plateDraft.startColor} endColor={plateDraft.endColor} /></div><button disabled={busy}>İsim plakasını mağazaya ekle</button></form><AdminNameplateList token={token} /></section>}
      <footer className={styles.footer}>DUCKIE CONTROL <span>SECURE ADMIN SESSION</span></footer>
      {userInfo && <div className={styles.adminModalBackdrop} role="presentation" onClick={() => setUserInfo(null)}><section className={styles.adminModal} role="dialog" aria-modal="true" aria-label="Üye bilgisi" onClick={event => event.stopPropagation()}><header><div><span className={styles.eyebrow}>ÜYE KARTI</span><h2>{userInfo.displayName || userInfo.username}</h2><small>@{userInfo.username} · {userInfo.email || 'E-posta yok'}</small></div><button type="button" onClick={() => setUserInfo(null)} aria-label="Kapat">×</button></header><dl className={styles.infoGrid}>{[['Durum', userInfo.disabledAt ? 'Hesap kapalı' : userInfo.active ? 'Şu an aktif' : 'Çevrimdışı'], ['Kayıt', userInfo.createdAt ? new Date(userInfo.createdAt).toLocaleString('tr-TR') : '—'], ['E-posta', userInfo.emailVerified ? 'Doğrulandı' : 'Bekliyor'], ['Arkadaş', userInfo.friends], ['Sunucu', userInfo.servers ?? '—'], ['Açık oturum', userInfo.sessions], ['Engellediği', userInfo.blocked], ['Rozet', (userInfo.badges || []).length], ['Uyarı', (userInfo.warnings || []).length]].map(([label, value]) => <div key={label}><dt>{label}</dt><dd>{value}</dd></div>)}</dl>{userInfo.disabledReason && <p className={styles.notice}>Kapatılma nedeni: {userInfo.disabledReason}</p>}<div className={styles.adminItemList}>{(userInfo.warnings || []).slice().reverse().map(item => <article key={item.id}><div><strong>{item.category}</strong>{item.note && <p>{item.note}</p>}<small>{item.by} · {new Date(item.at).toLocaleString('tr-TR')}</small></div></article>)}</div>{!userInfo.isAdmin && <button type="button" className={styles.primaryAction} onClick={() => { setWarnTarget(userInfo); setWarnDraft({ category: warnCategories[0] || '', note: '' }) }}>Uyarı ver</button>}</section></div>}
      {coinTarget && <div className={styles.adminModalBackdrop} role="presentation" onClick={() => setCoinTarget(null)}><form className={styles.adminModal} role="dialog" aria-modal="true" aria-label="DuckCoin gönder" onClick={event => event.stopPropagation()} onSubmit={submitCoins}><header><div><span className={styles.eyebrow}>DUCKCOIN</span><h2>{coinTarget.displayName || coinTarget.username} hesabına gönder</h2><small>Bakiye anında güncellenir, Duckie botu üyeye DM ile haber verir.</small></div><button type="button" onClick={() => setCoinTarget(null)} aria-label="Kapat">×</button></header><div className={styles.adminComposer}><label>Miktar<input type="number" min="1" max="1000000" step="1" value={coinDraft.amount} onChange={event => setCoinDraft(current => ({ ...current, amount: event.target.value }))} required /></label><div className={styles.filters}>{[100, 500, 1000, 5000].map(value => <button type="button" key={value} className={Number(coinDraft.amount) === value ? styles.filterActive : ''} onClick={() => setCoinDraft(current => ({ ...current, amount: String(value) }))}>{value.toLocaleString('tr-TR')}</button>)}</div><label>Not (isteğe bağlı)<input value={coinDraft.note} maxLength={200} onChange={event => setCoinDraft(current => ({ ...current, note: event.target.value }))} placeholder="Örn. etkinlik ödülü" /></label><button disabled={busy || !(Number(coinDraft.amount) >= 1)}>DuckCoin gönder</button></div></form></div>}
      {warnTarget && <div className={styles.adminModalBackdrop} role="presentation" onClick={() => setWarnTarget(null)}><form className={styles.adminModal} role="dialog" aria-modal="true" aria-label="Üyeyi uyar" onClick={event => event.stopPropagation()} onSubmit={submitWarning}><header><div><span className={styles.eyebrow}>SİTE UYARISI</span><h2>{warnTarget.displayName || warnTarget.username} uyarılsın</h2><small>Duckie botu üyeye uyarıyı DM olarak iletir.</small></div><button type="button" onClick={() => setWarnTarget(null)} aria-label="Kapat">×</button></header><div className={styles.adminComposer}><label>Neden<select value={warnDraft.category} onChange={event => setWarnDraft(current => ({ ...current, category: event.target.value }))} required>{warnCategories.map(category => <option key={category} value={category}>{category}</option>)}</select></label><label>Açıklama (isteğe bağlı)<textarea value={warnDraft.note} maxLength={500} onChange={event => setWarnDraft(current => ({ ...current, note: event.target.value }))} placeholder="Üyeye iletilecek kısa açıklama" /></label><button disabled={busy || !warnDraft.category}>Uyarıyı gönder</button></div></form></div>}
    </section>
  </main>
}

async function request(path, body) {
  let response
  try { response = await fetch(`${API}${path}`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) }) }
  catch { throw new Error('Duckie sunucu API’sine ulaşılamadı. VDS’de server sürecinin çalıştığını kontrol et.') }
  return readJson(response)
}
async function fetchAdminData(path, headers) {
  try { return await readJson(await fetch(path, { headers, cache: 'no-store' })) }
  catch (reason) {
    if (reason instanceof TypeError) throw new Error(`${path}: bağlantı kurulamadı. VDS’de Node sunucusunun çalıştığını ve Nginx’in /api/ isteklerini 127.0.0.1:3001’e aktardığını kontrol et.`)
    throw reason
  }
}
async function adminRequest(path, token, method, body) {
  let response
  try { response = await fetch(`${API}${path}`, { method, headers: { Authorization: `Bearer ${token}`, ...(body ? { 'Content-Type': 'application/json' } : {}) }, ...(body ? { body: JSON.stringify(body) } : {}) }) }
  catch { throw new Error('Duckie sunucu API’sine ulaşılamadı.') }
  return readJson(response)
}
function postAdmin(path, token, body) { return adminRequest(path, token, 'POST', body) }
function patchAdmin(path, token, body) { return adminRequest(path, token, 'PATCH', body) }
function deleteAdmin(path, token) { return adminRequest(path, token, 'DELETE') }
async function readJson(response) { const value = await response.json().catch(() => ({})); if (!response.ok) { const error = new Error(value.message || `API isteği başarısız (HTTP ${response.status}).`); error.status = response.status; throw error } return value }
function UserRows({ users, onToggle, onInfo, onWarn, onCoins, busy }) { return <div className={styles.rows}>{users.length ? users.map(user => <article className={styles.userRow} key={user.id}><span className={styles.userAvatar}>{(user.displayName || user.username || '?')[0].toUpperCase()}</span><span className={styles.rowPrimary}><strong>{user.displayName || user.username}{user.isAdmin && <i>ADMIN</i>}</strong><small>{user.isAdmin ? 'Yönetici hesabı · e-posta ile giriş yapmaz' : `@${user.username} · ${user.email || 'E-posta yok'}`}</small></span><span className={`${styles.memberState} ${user.disabledAt ? styles.memberDisabled : user.active ? styles.memberOnline : ''}`}><i />{user.disabledAt ? 'Hesap kapalı' : user.active ? 'Şu an aktif' : 'Çevrimdışı'}</span><span className={`${styles.statusPill} ${user.emailVerified ? styles.verified : ''}`}>{user.emailVerified ? 'Doğrulandı' : 'Bekliyor'}</span><time>{user.createdAt ? new Date(user.createdAt).toLocaleDateString('tr-TR') : '—'}</time>{onInfo && <button type="button" className={styles.rowAction} onClick={() => onInfo(user)}>Bilgi</button>}{onCoins && !user.isAdmin && <button type="button" disabled={busy} className={styles.rowAction} onClick={() => onCoins(user)}>DuckCoin gönder</button>}{onWarn && !user.isAdmin && <button type="button" disabled={busy} className={styles.rowAction} onClick={() => onWarn(user)}>Uyar</button>}{onToggle && !user.isAdmin && <button disabled={busy} className={`${styles.accountAction} ${user.disabledAt ? styles.reopenAction : ''}`} onClick={() => onToggle(user, user.disabledAt ? 'enable' : 'disable')}>{user.disabledAt ? 'Hesabı aç' : 'Hesabı kapat'}</button>}</article>) : <p className={styles.empty}>Eşleşen üye bulunamadı.</p>}</div> }
function ServerRows({ servers, onToggleVerified, busy = false }) { return <div className={styles.rows}>{servers.length ? servers.map(server => <article className={styles.serverRow} key={server.id}><span className={styles.serverIcon}>◈</span><span className={styles.rowPrimary}><strong>{server.name}{server.verified && <i className={styles.verifiedMark}>✓</i>}</strong><small>{server.isOfficial ? 'Duckie sunucusu' : 'Sunucu ID'} · {server.id}</small></span><span className={styles.serverMetric}>{server.memberCount}<small>kayıtlı üye</small></span><span className={styles.serverMetric}>{server.activeMemberCount ?? 0}<small>aktif üye</small></span><span className={styles.serverMetric}>{server.channelCount}<small>kanal</small></span>{onToggleVerified && <button className={styles.accountAction} disabled={busy} onClick={() => onToggleVerified(server)}>{server.verified ? 'Rozeti kaldır' : 'Doğrula'}</button>}</article>) : <p className={styles.empty}>Henüz kayıtlı sunucu bulunamadı.</p>}</div> }


// Kullanıcıların oluşturduğu botlar (üyelerden ayrı)
function AdminBots({ token, bots, onChanged }) {
  const [query, setQuery] = useState('')
  const [filter, setFilter] = useState('all')
  const [busy, setBusy] = useState('')
  const [error, setError] = useState('')
  const term = query.trim().toLocaleLowerCase('tr-TR')
  const list = bots.filter(bot => (filter === 'all' || (filter === 'public' && bot.public) || (filter === 'online' && bot.online) || (filter === 'disabled' && bot.disabledAt)) && (!term || [bot.name, bot.username, bot.owner?.username, bot.id].some(value => String(value || '').toLocaleLowerCase('tr-TR').includes(term))))
  const toggle = async bot => {
    setBusy(bot.id); setError('')
    try {
      const response = await fetch(apiUrl(`/api/admin/bots/${encodeURIComponent(bot.id)}`), { method: 'PATCH', headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' }, body: JSON.stringify({ disabled: !bot.disabledAt }) })
      const result = await response.json().catch(() => ({}))
      if (!response.ok) throw new Error(result.message || 'Bot güncellenemedi.')
      onChanged(bot.id, result.disabledAt)
    } catch (reason) { setError(reason.message) } finally { setBusy('') }
  }
  return <section className={styles.panelCard}>
    <div className={styles.panelHeading}><div><span className={styles.eyebrow}>Botlar</span><h2>Kullanıcıların oluşturduğu botlar</h2><p>{bots.length} bot · {bots.filter(bot => bot.online).length} çevrimiçi · {bots.filter(bot => bot.public).length} herkese açık</p></div>
      <div className={styles.headingTools}><div className={styles.filters}>{[['all', 'Tümü'], ['online', 'Çevrimiçi'], ['public', 'Herkese açık'], ['disabled', 'Askıda']].map(([id, label]) => <button key={id} className={filter === id ? styles.filterActive : ''} onClick={() => setFilter(id)}>{label}</button>)}</div>
        <label className={styles.search}><input value={query} onChange={event => setQuery(event.target.value)} placeholder="Bot veya sahip ara" aria-label="Bot ara" /></label></div></div>
    {error && <p role="alert" style={{ color: '#ff9c9e' }}>{error}</p>}
    {!list.length ? <p>Bot bulunamadı.</p> : <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>{list.map(bot => <article key={bot.id} style={{ display: 'flex', alignItems: 'center', gap: 12, padding: 12, borderRadius: 10, background: 'var(--panel-hover, #2a2633)', opacity: bot.disabledAt ? 0.6 : 1 }}>
      <span style={{ display: 'grid', placeItems: 'center', flex: 'none', width: 40, height: 40, borderRadius: '50%', overflow: 'hidden', background: bot.avatarColor, color: '#fff', fontWeight: 800 }}>{bot.avatar ? <img src={bot.avatar} alt="" style={{ width: '100%', height: '100%', objectFit: 'cover' }} /> : bot.name.slice(0, 1).toUpperCase()}</span>
      <div style={{ flex: 1, minWidth: 0 }}>
        <strong>{bot.name}</strong> <span style={{ padding: '1px 5px', borderRadius: 4, background: 'var(--accent)', color: '#10131b', fontSize: 10, fontWeight: 800 }}>BOT</span> {bot.online && <span style={{ color: '#3ba55c', fontSize: 12 }}>çevrimiçi</span>} {bot.disabledAt && <span style={{ color: '#ff9c9e', fontSize: 12 }}>askıda</span>}
        <div style={{ color: 'var(--text-muted)', fontSize: 12 }}>@{bot.username} · Sahibi: {bot.owner ? `${bot.owner.displayName || bot.owner.username} (@${bot.owner.username})` : 'silinmiş hesap'} · {bot.serverCount} sunucu · {bot.commandCount} komut · {bot.public ? 'Herkese açık' : 'Özel'} · {new Date(bot.createdAt).toLocaleDateString('tr-TR')}</div>
        {bot.description && <div style={{ color: 'var(--text-secondary)', fontSize: 12.5, marginTop: 2 }}>{bot.description}</div>}
      </div>
      <button type="button" className={styles.filterActive} disabled={busy === bot.id} onClick={() => toggle(bot)}>{bot.disabledAt ? 'Askıyı kaldır' : 'Askıya al'}</button>
    </article>)}</div>}
  </section>
}

// DoS / DDoS kalkanı durumu (server/src/shield.js)
function AdminShield({ token }) {
  const [data, setData] = useState(null)
  const [error, setError] = useState('')
  const [ip, setIp] = useState('')
  const [minutes, setMinutes] = useState(60)
  const call = async (path, body) => {
    const response = await fetch(apiUrl(path), { method: body ? 'POST' : 'GET', headers: { Authorization: `Bearer ${token}`, ...(body ? { 'Content-Type': 'application/json' } : {}) }, body: body ? JSON.stringify(body) : undefined, cache: 'no-store' })
    const result = await response.json().catch(() => ({}))
    if (!response.ok) throw new Error(result.message || 'İstek başarısız.')
    return result
  }
  const load = () => call('/api/admin/shield').then(setData).catch(reason => setError(reason.message))
  useEffect(() => { load(); return setVisibleInterval(load, 5000) }, [])
  const act = async (path, body) => { setError(''); try { await call(path, body); await load() } catch (reason) { setError(reason.message) } }
  const cell = { padding: '8px 10px', borderBottom: '1px solid var(--border-subtle)', fontSize: 13, textAlign: 'left' }
  return <section className={styles.panelCard}>
    <div className={styles.panelHeading}><div><span className={styles.eyebrow}>Kalkan</span><h2>DoS / DDoS koruması</h2><p>Uygulama katmanı koruması 5 saniyede bir yenilenir.</p></div></div>
    {error && <p role="alert" style={{ color: '#ff9c9e' }}>{error}</p>}
    {!data ? <p>Yükleniyor…</p> : <>
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill,minmax(150px,1fr))', gap: 10, margin: '12px 0' }}>
        {[['Durum', data.overloaded ? 'Yoğun (yük atılıyor)' : 'Normal'], ['Engellenen istek', data.counters.blocked], ['Yasaklanan', data.counters.banned], ['Yük atılan', data.counters.shed], ['Reddedilen soket', data.counters.socketsRejected], ['Kesilen olay seli', data.counters.socketFloods], ['İzlenen IP', data.trackedIps], ['Tor engeli', data.torBlocking ? `Açık (${data.torExitCount})` : 'Kapalı']].map(([label, value]) => <div key={label} style={{ padding: 12, borderRadius: 10, background: 'var(--panel-hover,#2a2633)' }}><div style={{ color: 'var(--text-muted)', fontSize: 12 }}>{label}</div><strong style={{ fontSize: 18 }}>{value}</strong></div>)}
      </div>
      <form onSubmit={event => { event.preventDefault(); act('/api/admin/shield/ban', { ip: ip.trim(), minutes }); setIp('') }} style={{ display: 'flex', gap: 8, flexWrap: 'wrap', margin: '8px 0 16px' }}>
        <input value={ip} onChange={event => setIp(event.target.value)} placeholder="IP adresi" aria-label="Yasaklanacak IP" style={{ flex: 1, minWidth: 160, padding: '8px 10px', borderRadius: 8, border: '1px solid var(--border-subtle)', background: 'var(--field-bg,#14121a)', color: 'inherit' }} />
        <select value={minutes} onChange={event => setMinutes(Number(event.target.value))} aria-label="Yasak süresi" style={{ padding: '8px 10px', borderRadius: 8, border: '1px solid var(--border-subtle)', background: 'var(--field-bg,#14121a)', color: 'inherit' }}>{[[10, '10 dakika'], [60, '1 saat'], [1440, '1 gün'], [10080, '1 hafta']].map(([value, label]) => <option key={value} value={value}>{label}</option>)}</select>
        <button type="submit" className={styles.filterActive} disabled={!ip.trim()}>Elle yasakla</button>
      </form>
      <h3>Yasaklı adresler ({data.bans.length})</h3>
      {!data.bans.length ? <p>Şu anda yasaklı adres yok.</p> : <table style={{ width: '100%', borderCollapse: 'collapse' }}><thead><tr><th style={cell}>IP</th><th style={cell}>Bitiş</th><th style={cell}>Yasak sayısı</th><th style={cell} /></tr></thead><tbody>{data.bans.map(item => <tr key={item.ip}><td style={cell}><code>{item.ip}</code></td><td style={cell}>{new Date(item.until).toLocaleTimeString('tr-TR')}</td><td style={cell}>{item.bans}</td><td style={cell}><button type="button" className={styles.filterActive} onClick={() => act('/api/admin/shield/unban', { ip: item.ip })}>Yasağı kaldır</button></td></tr>)}</tbody></table>}
      <h3 style={{ marginTop: 16 }}>En yoğun adresler</h3>
      {!data.busiest.length ? <p>Şüpheli yoğunluk yok.</p> : <table style={{ width: '100%', borderCollapse: 'collapse' }}><thead><tr><th style={cell}>IP</th><th style={cell}>Süren istek</th><th style={cell}>Açık soket</th><th style={cell}>Ceza puanı</th></tr></thead><tbody>{data.busiest.map(item => <tr key={item.ip}><td style={cell}><code>{item.ip}</code></td><td style={cell}>{item.inFlight}</td><td style={cell}>{item.sockets}</td><td style={cell}>{item.strikes}</td></tr>)}</tbody></table>}
    </>}
  </section>
}

async function adminJson(path, token, method = 'GET', body) {
  const response = await fetch(apiUrl(path), { method, headers: { Authorization: `Bearer ${token}`, ...(body && !(body instanceof Blob) ? { 'Content-Type': 'application/json' } : body instanceof Blob ? { 'Content-Type': body.type } : {}) }, body: body instanceof Blob ? body : body ? JSON.stringify(body) : undefined, cache: 'no-store' })
  const result = await response.json().catch(() => ({}))
  if (!response.ok) throw new Error(result.message || 'İstek başarısız.')
  return result
}

// Ekip: yönetici hesapları ve her birinin görebileceği/yönetebileceği bölümler
function AdminStaff({ token, scopes }) {
  const [staff, setStaff] = useState([])
  const [catalog, setCatalog] = useState([])
  const [form, setForm] = useState({ username: '', displayName: '', password: '', adminScopes: [] })
  const [editing, setEditing] = useState(null)
  const [error, setError] = useState('')
  const [notice, setNotice] = useState('')
  const load = () => adminJson('/api/admin/staff', token).then(result => { setStaff(result.staff || []); setCatalog(result.catalog || []) }).catch(reason => setError(reason.message))
  useEffect(() => { load() }, [])
  // Yalnızca kendi sahip olduğun bölümleri verebilirsin
  const grantable = scopes.includes('*') ? catalog : catalog.filter(scope => scopes.includes(scope.id))
  const scopeLabel = ids => ids.includes('*') ? 'Tüm bölümler' : ids.map(id => catalog.find(scope => scope.id === id)?.label || id).join(', ') || 'Bölüm yok'
  const create = async event => {
    event.preventDefault(); setError(''); setNotice('')
    if (!form.adminScopes.length) return setError('En az bir bölüm seç.')
    try { await adminJson('/api/admin/staff', token, 'POST', form); setNotice(`${form.username} oluşturuldu. /admin-panel adresinden bu kullanıcı adı ve parolayla girebilir.`); setForm({ username: '', displayName: '', password: '', adminScopes: [] }); load() }
    catch (reason) { setError(reason.message) }
  }
  const saveScopes = async () => {
    setError(''); setNotice('')
    if (!editing.adminScopes.length) return setError('En az bir bölüm seç.')
    try { await adminJson(`/api/admin/staff/${editing.id}`, token, 'PATCH', { adminScopes: editing.adminScopes }); setNotice('Yetkiler kaydedildi.'); setEditing(null); load() }
    catch (reason) { setError(reason.message) }
  }
  const remove = async item => { if (!window.confirm(`${item.username || item.displayName} silinsin mi?`)) return; try { await adminJson(`/api/admin/staff/${item.id}`, token, 'DELETE'); load() } catch (reason) { setError(reason.message) } }
  const field = { padding: '9px 11px', borderRadius: 8, border: '1px solid var(--border-subtle)', background: 'var(--field-bg,#14121a)', color: 'inherit', font: 'inherit' }
  return <section className={styles.panelCard}>
    <div className={styles.panelHeading}><div><span className={styles.eyebrow}>Ekip</span><h2>Yönetici hesapları</h2><p>Yeni yöneticinin hangi bölümleri görüp yönetebileceğini seç. Yalnızca kendi yetkin olan bölümleri verebilirsin; seçilmeyen bölümler o hesapta gizlenir.</p></div></div>
    {error && <p role="alert" style={{ color: '#ff9c9e' }}>{error}</p>}
    {notice && <p role="status" style={{ color: '#7fd99a' }}>{notice}</p>}
    <form onSubmit={create} style={{ margin: '8px 0 16px' }}>
      <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
        <input style={field} value={form.username} onChange={event => setForm(current => ({ ...current, username: event.target.value }))} placeholder="Kullanıcı adı" aria-label="Kullanıcı adı" required />
        <input style={field} value={form.displayName} onChange={event => setForm(current => ({ ...current, displayName: event.target.value }))} placeholder="Görünen ad" aria-label="Görünen ad" />
        <input style={field} type="password" value={form.password} onChange={event => setForm(current => ({ ...current, password: event.target.value }))} placeholder="Parola (en az 10 karakter)" aria-label="Parola" autoComplete="new-password" required minLength={10} />
      </div>
      <ScopePicker catalog={grantable} root={scopes.includes('*')} value={form.adminScopes} onChange={adminScopes => setForm(current => ({ ...current, adminScopes }))} />
      <button type="submit" className={styles.filterActive}>Hesap oluştur</button>
    </form>
    {!staff.length ? <p>Henüz yönetici hesabı yok.</p> : staff.map(item => <article key={item.id} style={{ padding: 12, marginBottom: 6, borderRadius: 10, background: 'var(--panel-hover,#2a2633)' }}>
      <div style={{ display: 'flex', alignItems: 'center', gap: 12, flexWrap: 'wrap' }}>
        <div style={{ flex: 1, minWidth: 180 }}><strong>{item.displayName}</strong> {item.username && <span style={{ color: 'var(--text-muted)' }}>@{item.username}</span>}{item.self && <span style={{ color: 'var(--text-muted)' }}> · sen</span>}<div style={{ color: 'var(--text-muted)', fontSize: 12 }}>{scopeLabel(item.adminScopes)} · {new Date(item.createdAt).toLocaleDateString('tr-TR')}</div></div>
        {item.editable && <button type="button" className={styles.rowAction} onClick={() => setEditing(editing?.id === item.id ? null : { id: item.id, adminScopes: item.adminScopes.includes('*') ? ['*'] : item.adminScopes })}>{editing?.id === item.id ? 'Vazgeç' : 'Yetkileri düzenle'}</button>}
        {item.editable && <button type="button" className={styles.dangerButton} onClick={() => remove(item)}>Sil</button>}
      </div>
      {editing?.id === item.id && <div><ScopePicker catalog={grantable} root={scopes.includes('*')} value={editing.adminScopes} onChange={adminScopes => setEditing(current => ({ ...current, adminScopes }))} /><button type="button" className={styles.filterActive} onClick={saveScopes}>Yetkileri kaydet</button></div>}
    </article>)}
  </section>
}

// Bölüm seçimi: "Tümü" kök yöneticide '*' (sonradan eklenecek bölümler dahil), diğerlerinde verebildiği bölümlerin hepsi
function ScopePicker({ catalog, root, value, onChange }) {
  const ids = catalog.map(scope => scope.id)
  const all = value.includes('*') || (ids.length > 0 && ids.every(id => value.includes(id)))
  const toggle = (id, checked) => { const base = value.includes('*') ? ids : value; onChange(checked ? [...new Set([...base, id])] : base.filter(item => item !== id)) }
  return <fieldset className={styles.scopePicker}>
    <legend>Görebileceği ve yönetebileceği bölümler</legend>
    <label className={styles.scopeAll}><input type="checkbox" checked={all} onChange={event => onChange(event.target.checked ? (root ? ['*'] : ids) : [])} /><span><strong>Tümü</strong><small>{root ? 'Tam yetkili yönetici; ileride eklenecek bölümler de dahil.' : 'Senin yetkin olan bölümlerin hepsi.'}</small></span></label>
    {catalog.map(scope => <label key={scope.id}><input type="checkbox" checked={value.includes('*') || value.includes(scope.id)} onChange={event => toggle(scope.id, event.target.checked)} /><span><strong>{scope.label}</strong><small>{scope.description}</small></span></label>)}
  </fieldset>
}

// Avatar dekorasyonları ve profil efektleri ekleme (şeffaf PNG/GIF/WebP veya WebM)
function AdminCosmetics({ token }) {
  const [items, setItems] = useState([])
  const [kind, setKind] = useState('decoration')
  const [name, setName] = useState('')
  const [description, setDescription] = useState('')
  const [file, setFile] = useState(null)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [notice, setNotice] = useState('')
  const load = () => adminJson('/api/cosmetics', token).then(result => setItems(result.cosmetics || [])).catch(reason => setError(reason.message))
  useEffect(() => { load() }, [])
  const preview = useMemo(() => file ? URL.createObjectURL(file) : '', [file])
  useEffect(() => () => { if (preview) URL.revokeObjectURL(preview) }, [preview])
  const create = async event => {
    event.preventDefault(); setError(''); setNotice('')
    if (!file) return setError('Görsel veya video seç.')
    setBusy(true)
    try {
      const cleaned = await removeBackground(file).catch(() => ({ file }))
      const uploaded = await adminJson('/api/admin/cosmetics/media', token, 'POST', cleaned.file)
      await adminJson('/api/admin/cosmetics', token, 'POST', { kind, name, description, mediaUrl: uploaded.mediaUrl, mediaType: uploaded.mediaType, blend: cleaned.blend })
      setNotice(`${name} mağazaya eklendi.`); setName(''); setDescription(''); setFile(null); load()
    } catch (reason) { setError(reason.message) } finally { setBusy(false) }
  }
  const remove = async item => { if (!window.confirm(`${item.name} mağazadan kaldırılsın mı?`)) return; try { setItems((await adminJson(`/api/admin/cosmetics/${item.id}`, token, 'DELETE')).cosmetics) } catch (reason) { setError(reason.message) } }
  const edit = async item => {
    const name = window.prompt('Yeni ad', item.name); if (name === null) return
    const description = window.prompt('Kısa açıklama', item.description || ''); if (description === null) return
    try { setItems((await adminJson(`/api/admin/cosmetics/${item.id}`, token, 'PATCH', { name, description })).cosmetics); setNotice('Kaydedildi.') } catch (reason) { setError(reason.message) }
  }
  const field = { padding: '9px 11px', borderRadius: 8, border: '1px solid var(--border-subtle)', background: 'var(--field-bg,#14121a)', color: 'inherit', font: 'inherit' }
  const media = (item, size) => <CosmeticMedia item={item} style={{ width: size, height: size, objectFit: 'contain' }} />
  return <section className={styles.panelCard}>
    <div className={styles.panelHeading}><div><span className={styles.eyebrow}>Kozmetikler</span><h2>Avatar dekorasyonları ve profil efektleri</h2><p>Dekorasyon avatarın çevresine, efekt profil kartının üstüne şeffaf katman olarak çizilir. PNG, GIF, WebP veya WebM (en çok 10 MB); düz renkli arka plan yüklerken otomatik kaldırılır. Dekorasyon için kare (ör. 256×256) ve ortası boş görsel kullan.</p></div></div>
    {error && <p role="alert" style={{ color: '#ff9c9e' }}>{error}</p>}
    {notice && <p role="status" style={{ color: '#7fd99a' }}>{notice}</p>}
    <form onSubmit={create} style={{ display: 'grid', gap: 10, maxWidth: 560, margin: '8px 0 20px' }}>
      <div style={{ display: 'flex', gap: 8 }}>{[['decoration', 'Avatar dekorasyonu'], ['effect', 'Profil efekti']].map(([id, label]) => <button key={id} type="button" className={kind === id ? styles.filterActive : styles.ghostButton} onClick={() => setKind(id)}>{label}</button>)}</div>
      <input style={field} value={name} onChange={event => setName(event.target.value)} placeholder="Ad" aria-label="Ad" maxLength={32} required />
      <input style={field} value={description} onChange={event => setDescription(event.target.value)} placeholder="Kısa açıklama" aria-label="Açıklama" maxLength={120} />
      <input type="file" accept="image/png,image/gif,image/webp,video/webm,video/mp4" onChange={event => setFile(event.target.files?.[0] || null)} aria-label="Dosya" />
      {preview && <div style={{ display: 'grid', placeItems: 'center', width: 140, height: 140, borderRadius: 12, background: '#0b0a10' }}>{file?.type.startsWith('video/') ? <video src={preview} autoPlay muted loop playsInline style={{ width: 120, height: 120, objectFit: 'contain' }} /> : <img src={preview} alt="" style={{ width: 120, height: 120, objectFit: 'contain' }} />}</div>}
      <button type="submit" className={styles.filterActive} disabled={busy || name.trim().length < 2 || !file}>{busy ? 'Yükleniyor…' : 'Mağazaya ekle'}</button>
    </form>
    {['decoration', 'effect'].map(group => <div key={group}>
      <h3>{group === 'decoration' ? 'Avatar dekorasyonları' : 'Profil efektleri'}</h3>
      {!items.filter(item => item.kind === group).length ? <p>Eklenmiş öğe yok.</p> : <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill,minmax(160px,1fr))', gap: 10, marginBottom: 16 }}>{items.filter(item => item.kind === group).map(item => <article key={item.id} style={{ display: 'grid', gap: 6, justifyItems: 'center', padding: 12, borderRadius: 10, background: 'var(--panel-hover,#2a2633)' }}>
        {media(item, 96)}<strong>{item.name}</strong><small style={{ color: 'var(--text-muted)' }}>{item.description || item.createdBy}</small>
        <div className={styles.itemActions}><button type="button" className={styles.ghostButton} onClick={() => edit(item)}>Düzenle</button><button type="button" className={styles.dangerButton} onClick={() => remove(item)}>Kaldır</button></div>
      </article>)}</div>}
    </div>)}
  </section>
}

// Mağazadaki tüm isim plakaları (yerleşik + eklenen): düzenle ve kaldır
function AdminNameplateList({ token }) {
  const plates = useNameplates()
  const [editing, setEditing] = useState(null)
  const [error, setError] = useState('')
  const save = async event => {
    event.preventDefault(); setError('')
    try { await adminJson(`/api/admin/nameplates/${editing.id}`, token, 'PATCH', { name: editing.name, label: editing.label, ...(editing.startColor ? { startColor: editing.startColor, endColor: editing.endColor } : {}), ...(plates.find(plate => plate.id === editing.id)?.videoUrl ? { focusX: editing.focusX, focusY: editing.focusY, zoom: editing.zoom } : {}) }); setEditing(null); refreshNameplateCatalog() }
    catch (reason) { setError(reason.message) }
  }
  const remove = async plate => {
    if (!window.confirm(`${plate.name} mağazadan kaldırılsın mı? Takmış olanlarda da görünmez olur.`)) return
    try { await adminJson(`/api/admin/nameplates/${plate.id}`, token, 'DELETE'); refreshNameplateCatalog() } catch (reason) { setError(reason.message) }
  }
  return <div className={styles.plateList}>
    <h3>Mağazadaki plakalar ({plates.length})</h3>
    {error && <p role="alert" className={styles.formError}>{error}</p>}
    {plates.map(plate => <article key={plate.id} className={styles.plateRow}>
      <div className={styles.platePreviewBox}><Nameplate nameplate={plate.id} wide /></div>
      {editing?.id === plate.id ? <form className={styles.plateEdit} onSubmit={save}>
        <input value={editing.name} onChange={event => setEditing(current => ({ ...current, name: event.target.value }))} maxLength={32} minLength={2} aria-label="Plaka adı" required />
        <input value={editing.label} onChange={event => setEditing(current => ({ ...current, label: event.target.value }))} maxLength={20} minLength={2} aria-label="Etiket" required />
        {editing.startColor && <><input type="color" value={editing.startColor} onChange={event => setEditing(current => ({ ...current, startColor: event.target.value }))} aria-label="Başlangıç rengi" /><input type="color" value={editing.endColor} onChange={event => setEditing(current => ({ ...current, endColor: event.target.value }))} aria-label="Bitiş rengi" /></>}
        <button type="submit" className={styles.primaryButton}>Kaydet</button><button type="button" className={styles.ghostButton} onClick={() => setEditing(null)}>Vazgeç</button>
        {plate.videoUrl && <div style={{ flexBasis: '100%' }}><PlateFramer path={plate.videoUrl} value={editing} onChange={frame => setEditing(current => ({ ...current, ...frame }))} label={editing.label} startColor={editing.startColor} endColor={editing.endColor} /></div>}
      </form> : <><div className={styles.plateInfo}><strong>{plate.name}</strong><small>{plate.label}{plate.builtIn ? ' · yerleşik' : ''}</small></div>
        <div className={styles.itemActions}><button type="button" className={styles.ghostButton} onClick={() => setEditing({ id: plate.id, name: plate.name, label: plate.label, startColor: plate.startColor || '', endColor: plate.endColor || '', focusX: plate.focusX ?? 50, focusY: plate.focusY ?? 50, zoom: plate.zoom ?? 1 })}>Düzenle</button><button type="button" className={styles.dangerButton} onClick={() => remove(plate)}>Kaldır</button></div></>}
    </article>)}
  </div>
}
