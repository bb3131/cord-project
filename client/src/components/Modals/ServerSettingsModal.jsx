import { useEffect, useRef, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import useStore from '../../store/useStore'
import Avatar from '../Avatar/Avatar'
import ServerTagIcon, { SERVER_TAG_ICONS } from '../ServerTagIcon'
import ServerOwnerCrown from '../ServerOwnerCrown'
import { registerGuildInvite, createGuildInvite, releaseGuildInvite, inviteUrl, isValidInviteCode, normalizeInviteCode } from '../../utils/guildInvites'
import { apiUrl } from '../../utils/api'
import { AppStore } from '../Platform/PlatformParts'
import { getAuthToken } from '../../utils/authSession'
import styles from './ServerSettingsModal.module.css'

const NAV = [
  { heading: 'SUNUCU', items: [['profile', 'Sunucu Profili'], ['tag', 'Sunucu Etiketi'], ['join', 'Katılım'], ['boosts', 'Özel Davet Bağlantısı']] },
  { heading: 'İFADE', items: [['stickers', 'Çıkartmalar'], ['voice', 'Ses Paneli']] },
  { heading: 'KİŞİLER', items: [['members', 'Üyeler'], ['roles', 'Roller'], ['invites', 'Davetler'], ['access', 'Erişim']] },
  { heading: 'UYGULAMALAR', items: [['integrations', 'Entegrasyonlar'], ['directory', 'Uygulama Dizini']] },
  { heading: 'MODERASYON', items: [['safety', 'Güvenlik Kurulumu'], ['audit', 'Denetim Kaydı'], ['rules', 'Yasaklar'], ['automod', 'AutoMod']] },
  { heading: '', items: [['community', 'Topluluğu Etkinleştir'], ['template', 'Sunucu Şablonu'], ['delete', 'Sunucuyu Sil']] },
]

const BANNERS = [
  'linear-gradient(145deg,#141414,#46464b)', 'linear-gradient(145deg,#ff168b,#ff72c7)',
  'linear-gradient(145deg,#ef161c,#fa7861)', 'linear-gradient(145deg,#e65315,#ffb050)',
  'linear-gradient(145deg,#eebc20,#ffef65)', 'linear-gradient(145deg,#70378a,#d68add)',
  'linear-gradient(145deg,#0098e8,#74e8ff)', 'linear-gradient(145deg,#31cdb7,#a8fff0)',
  'linear-gradient(145deg,#326000,#a7d34a)', 'linear-gradient(145deg,#252525,#666)',
]
const ROLE_COLORS = ['#ed4245', '#f0b232', '#43b581', '#00b0f4', '#5865f2', '#eb459e', '#9b59b6', '#1abc9c', '#e67e22', '#95a5a6', '#34495e', '#ffffff']
const ROLE_STYLES = [['solid', 'Katı'], ['gradient', 'Gradyan'], ['holographic', 'Holografik']]
const everyoneLast = roles => {
  const ordered = [...(roles || [])]
  const index = ordered.findIndex(item => item.name === '@everyone')
  if (index >= 0 && index !== ordered.length - 1) ordered.push(...ordered.splice(index, 1))
  return ordered
}

export default function ServerSettingsModal({ server, onClose }) {
  const [section, setSection] = useState('profile')
  const [selectedRoleId, setSelectedRoleId] = useState(server.roles?.find(item => item.name !== '@everyone')?.id || server.roles?.find(item => item.name === '@everyone')?.id || '')
  const [deleteText, setDeleteText] = useState('')
  const [inviteMaxUses, setInviteMaxUses] = useState('Sınırsız')
  const [inviteDuration, setInviteDuration] = useState('7d')
  const [notice, setNotice] = useState('')
  const [inviteShareLink, setInviteShareLink] = useState('')
  const fileRef = useRef(null)
  const navigate = useNavigate()
  const updateServer = useStore(state => state.updateServer)
  const deleteServerRequest = useStore(state => state.deleteServer)
  const claimServerTag = useStore(state => state.claimServerTag)
  const setMemberRole = useStore(state => state.setMemberRole)
  const refreshJoinedServers = useStore(state => state.refreshJoinedServers)
  const me = useStore(state => state.me)
  const role = server.roles?.find(item => item.id === selectedRoleId) || server.roles?.[0]
  const settings = server.settings || {}
  const members = server.members || []
  const invites = server.invites || []

  useEffect(() => {
    const onKey = event => { if (event.key === 'Escape') onClose() }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [onClose])

  useEffect(() => {
    const ordered = everyoneLast(server.roles)
    setSelectedRoleId(current => ordered.some(item => item.id === current) ? current : ordered[0]?.id || '')
  }, [server.id])

  const save = (updates, label) => updateServer(server.id, updates, label)
  const saveSettings = updates => save({ settings: { ...settings, ...updates } }, 'Sunucu katılım ayarları güncellendi')
  const flash = text => { setNotice(text); window.setTimeout(() => setNotice(''), 2500) }
  const upload = (file, done, max = 512 * 1024) => {
    if (!file) return
    if (file.size > max) { flash(`Dosya en fazla ${Math.round(max / 1024)} KB olabilir.`); return }
    const reader = new FileReader()
    reader.onload = () => done(String(reader.result))
    reader.readAsDataURL(file)
  }
  const updateRole = updates => {
    if (!role) return
    save({ roles: everyoneLast((server.roles || []).map(item => item.id === role.id ? { ...item, ...updates } : item)) }, 'Rol ayarları güncellendi')
  }
  const moveRole = (roleId, direction) => {
    const next = everyoneLast(server.roles)
    const index = next.findIndex(item => item.id === roleId)
    const target = index + direction
    if (index < 0 || target < 0 || target >= next.length || next[index]?.name === '@everyone' || next[target]?.name === '@everyone') return
    ;[next[index], next[target]] = [next[target], next[index]]
    save({ roles: next }, 'Rol sırası güncellendi')
  }
  const moveRoleTo = (roleId, targetRoleId, position) => {
    const next = everyoneLast(server.roles)
    const sourceIndex = next.findIndex(item => item.id === roleId)
    const targetIndex = next.findIndex(item => item.id === targetRoleId)
    if (sourceIndex < 0 || targetIndex < 0 || sourceIndex === targetIndex || next[sourceIndex]?.name === '@everyone' || next[targetIndex]?.name === '@everyone') return
    const [moving] = next.splice(sourceIndex, 1)
    const adjustedTargetIndex = next.findIndex(item => item.id === targetRoleId)
    const insertIndex = adjustedTargetIndex + (position === 'after' ? 1 : 0)
    next.splice(insertIndex, 0, moving)
    save({ roles: next }, 'Rol sırası güncellendi')
  }
  const addRole = () => {
    const created = { id: crypto.randomUUID(), name: 'Yeni Rol', color: '#9b7cff', style: 'solid', icon: '', permissions: [] }
    const next = everyoneLast(server.roles)
    const everyoneIndex = next.findIndex(item => item.name === '@everyone')
    next.splice(everyoneIndex < 0 ? next.length : everyoneIndex, 0, created)
    save({ roles: next }, 'Rol oluşturuldu')
    setSelectedRoleId(created.id)
  }
  const deleteRole = roleId => {
    if (server.roles?.find(item => item.id === roleId)?.name === '@everyone') { flash('Varsayılan rol silinemez.'); return }
    const next = everyoneLast(server.roles.filter(item => item.id !== roleId))
    save({ roles: next, members: members.map(member => ({ ...member, roleIds: (member.roleIds || []).filter(id => id !== roleId) })) }, 'Rol silindi')
    setSelectedRoleId(next.find(item => item.name !== '@everyone')?.id || next[0]?.id || '')
  }
  const addUpload = (kind, file, limit) => upload(file, data => {
    const list = server[kind] || []
    save({ [kind]: [...list, { id: crypto.randomUUID(), name: file.name.replace(/\.[^.]+$/, ''), type: file.type, data, createdAt: Date.now() }] }, kind === 'stickers' ? 'Çıkartma yüklendi' : 'Ses paneli dosyası eklendi')
  }, limit)
  const addInvite = async () => {
    const code = crypto.randomUUID().replaceAll('-', '').slice(0, 12)
    const expiresAt = inviteDuration === 'never' ? null : Date.now() + ({ '7d': 7 * 24 * 60 * 60 * 1000, '1d': 24 * 60 * 60 * 1000, '1h': 60 * 60 * 1000 }[inviteDuration] || 0)
    const invite = { code, createdAt: Date.now(), expiresAt, maxUses: inviteMaxUses === 'Sınırsız' ? null : Number(inviteMaxUses), uses: 0, createdBy: me?.username }
    const next = { ...server, invites: [...invites, invite] }
    const link = await createGuildInvite(next, code)
    if (!link.ok) { flash(link.error); return }
    save({ invites: next.invites }, 'Davet bağlantısı oluşturuldu')
    setInviteShareLink(link.url)
    try { await navigator.clipboard.writeText(link.url); flash('Davet bağlantısı oluşturuldu ve kopyalandı.') }
    catch { flash('Davet bağlantısı oluşturuldu. Aşağıdaki alandan seçip kopyalayabilirsin.') }
  }
  const deleteServer = async () => {
    if (deleteText !== server.name) return
    const result = await deleteServerRequest(server.id)
    if (!result?.ok) { flash(result?.message || 'Sunucu silinemedi.'); return }
    onClose()
    navigate('/friends')
  }
  const changeText = (field, value, label) => save({ [field]: value }, label)
  const handleAsset = (field, event) => upload(event.target.files?.[0], data => changeText(field, data, field === 'icon' ? 'Sunucu simgesi güncellendi' : 'Sunucu görseli güncellendi'))

  return (
    <div className={styles.overlay} onMouseDown={event => { if (event.target === event.currentTarget) onClose() }}>
      <div className={styles.shell} role="dialog" aria-modal="true" aria-label={`${server.name} sunucu ayarları`}>
        <aside className={styles.sidebar}>
          <div className={styles.sidebarTitle}>{server.name.toLocaleUpperCase('tr-TR')}</div>
          {NAV.map(group => <div className={styles.navGroup} key={group.items[0][0]}>
            {group.heading && <div className={styles.navHeading}>{group.heading}</div>}
            {group.items.map(([id, label]) => <button key={id} className={`${styles.navItem} ${section === id ? styles.navActive : ''} ${id === 'delete' ? styles.navDanger : ''}`} onClick={() => { setSection(id); if (id === 'members') refreshJoinedServers() }}>{label}</button>)}
          </div>)}
        </aside>
        <main className={styles.main}>
          <button className={styles.close} onClick={onClose} aria-label="Ayarları kapat">×<small>ESC</small></button>
          {notice && <div className={styles.toast} role="status">{notice}</div>}
          {section === 'profile' && <>
            <PageTitle title="Sunucu Profili" description="Sunucunun davet bağlantılarında ve profilinde nasıl görüneceğini özelleştir." />
            <div className={styles.profileLayout}><div className={styles.formColumn}>
              <Field label="Ad"><input className={styles.input} defaultValue={server.name} maxLength={40} onBlur={event => { const value = event.target.value.trim(); if (value) changeText('name', value, 'Sunucu adı güncellendi') }} /></Field>
              <Divider />
              <Field label="Simge"><p className={styles.muted}>512×512 boyutlarında bir görsel kullan. En fazla 512 KB.</p><input ref={fileRef} className={styles.hidden} type="file" accept="image/*" onChange={event => handleAsset('icon', event)} /><button className={styles.primary} onClick={() => fileRef.current?.click()}>Sunucu simgesini değiştir</button>{server.icon && <button className={styles.subtle} onClick={() => changeText('icon', '', 'Sunucu simgesi kaldırıldı')}>Simgeyi kaldır</button>}</Field>
              <Divider />
              <Field label="Afiş"><div className={styles.bannerGrid}>{BANNERS.map((banner, index) => <button key={banner} aria-label={`Afiş ${index + 1}`} className={`${styles.bannerSwatch} ${server.banner === banner ? styles.swatchActive : ''}`} style={{ background: banner }} onClick={() => changeText('banner', banner, 'Sunucu afişi güncellendi')} />)}</div><input className={styles.hidden} id="server-banner-upload" type="file" accept="image/*" onChange={event => handleAsset('banner', event)} /><label className={styles.uploadLink} htmlFor="server-banner-upload">Görsel afiş yükle</label></Field>
              <Divider />
              <Field label="Özellikler"><p className={styles.muted}>Sunucunun ilgi alanlarını ve kişiliğini anlat. En fazla 5 özellik.</p><div className={styles.featureGrid}>{Array.from({ length: 5 }, (_, index) => <input key={index} className={styles.input} placeholder="Özellik" maxLength={24} defaultValue={server.features?.[index] || ''} onBlur={event => { const features = [...(server.features || ['', '', '', '', ''])]; features[index] = event.target.value; changeText('features', features, 'Sunucu özellikleri güncellendi') }} />)}</div></Field>
              <Divider />
              <Field label="Açıklama"><textarea className={styles.textarea} defaultValue={server.description || ''} maxLength={300} placeholder="Sunucunu tanıt..." onBlur={event => changeText('description', event.target.value, 'Sunucu açıklaması güncellendi')} /></Field>
            </div><ServerPreview server={server} /></div>
          </>}
          {section === 'tag' && <TagSettings server={server} me={me} save={save} claimServerTag={claimServerTag} />}
          {section === 'join' && <JoinSettings server={server} settings={settings} saveSettings={saveSettings} />}
          {section === 'boosts' && <BoostSettings server={server} save={save} flash={flash} />}
          {section === 'stickers' && <UploadLibrary title="Çıkartmalar" description="Sunucuna özel çıkartmalar yükle ve sohbetlerde kullan." items={server.stickers || []} accept="image/png,image/gif,image/jpeg,image/webp" onUpload={file => addUpload('stickers', file, 512 * 1024)} onRemove={id => save({ stickers: server.stickers.filter(item => item.id !== id) }, 'Çıkartma silindi')} empty="Henüz çıkartma yok" />}
          {section === 'voice' && <UploadLibrary title="Ses Paneli" description="Bu sunucudaki herkesin kullanabileceği kısa sesler ekle." items={server.voiceSounds || []} accept="audio/*" onUpload={file => addUpload('voiceSounds', file, 1024 * 1024)} onRemove={id => save({ voiceSounds: server.voiceSounds.filter(item => item.id !== id) }, 'Ses paneli öğesi kaldırıldı')} empty="Ses yok" />}
          {section === 'members' && <MembersPage server={server} roles={server.roles || []} setMemberRole={setMemberRole} />}
          {section === 'roles' && <RolesPage server={server} role={role} setSelectedRoleId={setSelectedRoleId} addRole={addRole} updateRole={updateRole} moveRole={moveRole} moveRoleTo={moveRoleTo} deleteRole={deleteRole} fileRef={fileRef} upload={upload} flash={flash} />}
          {section === 'invites' && <InvitesPage server={server} invites={invites} inviteMaxUses={inviteMaxUses} setInviteMaxUses={setInviteMaxUses} inviteDuration={inviteDuration} setInviteDuration={setInviteDuration} addInvite={addInvite} save={save} inviteShareLink={inviteShareLink} />}
          {section === 'access' && <AccessPage server={server} save={save} settings={settings} saveSettings={saveSettings} />}
          {section === 'integrations' && <IntegrationsPage server={server} save={save} />}
          {section === 'directory' && <DirectoryPage server={server} />}
          {section === 'safety' && <SafetyPage server={server} save={save} />}
          {section === 'audit' && <AuditPage server={server} />}
          {section === 'rules' && <RulesPage settings={settings} saveSettings={saveSettings} />}
          {section === 'automod' && <AutoModPage settings={settings} saveSettings={saveSettings} />}
          {section === 'community' && <CommunityPage server={server} save={save} />}
          {section === 'template' && <TemplatePage server={server} flash={flash} />}
          {section === 'delete' && <><PageTitle title="Sunucuyu Sil" description="Bu işlem geri alınamaz. Silmek için sunucu adını yazıp onayla." /><div className={styles.dangerCard}><h3>{server.name} sunucusunu sil</h3><p>Kanallar, roller ve bu sunucuda saklanan ayarlar bu tarayıcıdan kaldırılır.</p><input className={styles.input} value={deleteText} onChange={event => setDeleteText(event.target.value)} placeholder={server.name} /><button className={styles.dangerButton} disabled={deleteText !== server.name} onClick={deleteServer}>Sunucuyu Sil</button></div></>}
        </main>
      </div>
    </div>
  )
}

function PageTitle({ title, description }) { return <header className={styles.pageTitle}><h1>{title}</h1>{description && <p>{description}</p>}</header> }
function Divider() { return <div className={styles.divider} /> }
function Field({ label, children }) { return <div className={styles.field}><label>{label}</label>{children}</div> }
function Toggle({ checked, onChange, label }) { return <button className={`${styles.toggle} ${checked ? styles.toggleOn : ''}`} type="button" role="switch" aria-checked={checked} aria-label={label} onClick={() => onChange(!checked)}><span /></button> }
function SettingToggle({ title, description, checked, onChange }) { return <div className={styles.settingToggle}><div><strong>{title}</strong>{description && <p>{description}</p>}</div><Toggle checked={checked} onChange={onChange} label={title} /></div> }

function ServerPreview({ server }) {
  return <aside className={styles.previewCard}>
    <div className={styles.previewBanner} style={{ background: server.banner?.startsWith('linear-gradient') ? server.banner : undefined, backgroundImage: server.banner?.startsWith('data:') ? `url(${server.banner})` : undefined }} />
    <div className={styles.previewIcon} style={{ backgroundColor: server.color }}>{server.icon ? <img src={server.icon} alt="" /> : server.name?.[0]?.toUpperCase()}</div>
    <strong>{server.name}</strong><span className={styles.muted}>{server.members?.length || 1} Üye</span><span className={styles.muted}>Oluşturulma: {new Intl.DateTimeFormat('tr-TR', { month: 'short', year: 'numeric' }).format(server.createdAt || Date.now())}</span>
  </aside>
}

function TagSettings({ server, me, save, claimServerTag }) {
  const tag = server.tag || { text: '', icon: 'sword', color: '#9b7cff', enabled: false }
  const [text, setText] = useState(tag.text || '')
  const [icon, setIcon] = useState(SERVER_TAG_ICONS.includes(tag.icon) ? tag.icon : 'sword')
  const [color, setColor] = useState(tag.color || '#9b7cff')
  const [enabled, setEnabled] = useState(Boolean(tag.enabled))
  const [error, setError] = useState('')
  const apply = updates => {
    const nextEnabled = updates.enabled ?? enabled
    const needsInvite = nextEnabled && !server.customInviteCode
    const code = needsInvite ? (globalThis.crypto?.randomUUID?.().replaceAll('-', '').slice(0, 12) || `duckie${Date.now().toString(36)}`) : server.customInviteCode
    const inviteUpdates = needsInvite ? { customInviteCode: code, invites: [...(server.invites || []), { code, createdAt: Date.now(), expiresAt: null, maxUses: null, uses: 0, createdBy: me?.username }] } : {}
    save({ tag: { ...tag, text, icon, color, enabled, ...updates }, ...inviteUpdates }, 'Sunucu etiketi güncellendi')
  }
  const saveTag = () => {
    if (!/^[\p{L}\p{N}_-]{1,4}$/u.test(text)) { setError('Etiket 1–4 harf, sayı, tire veya alt çizgi içerebilir.'); return }
    setError('')
    apply({ text, icon, color, enabled: true })
    setEnabled(true)
  }
  const claimed = Boolean(server.memberTags?.[me?.id])
  return <>
    <PageTitle title="Sunucu Etiketi" description="Üyelerin adlarının yanında gösterilecek sunucu etiketini ve rozetini düzenle." />
    <div className={styles.tagPreview}><Avatar user={me} size={42} /><strong>{me?.displayName || me?.username}</strong><span className={styles.tagBadge} style={{ color, borderColor: `${color}66`, background: `${color}24` }}><ServerTagIcon icon={icon} size={18} />{tag.text || text || 'ETİKET'}</span></div>
    <div className={styles.narrow}>
      <Field label="Etiket"><input className={styles.input} value={text} maxLength={4} placeholder="DUCKIE" onChange={event => setText(event.target.value.toUpperCase())} onBlur={() => /^[\p{L}\p{N}_-]{1,4}$/u.test(text) && apply({ text: text.toUpperCase() })} /><p className={styles.muted}>En fazla 4 harf veya sayı kullanabilirsin.</p></Field>
      <Field label="Rozet"><div className={styles.iconGrid}>{SERVER_TAG_ICONS.map(item => <button type="button" key={item} title={item} aria-label={`${item} rozeti`} className={`${styles.iconChoice} ${icon === item ? styles.choiceActive : ''}`} onClick={() => { setIcon(item); apply({ icon: item }) }}><ServerTagIcon icon={item} size={36} /></button>)}</div></Field>
      <Field label="Etiket rengi"><div className={styles.colorGrid}>{ROLE_COLORS.map(value => <button key={value} className={styles.colorChoice} style={{ background: value }} aria-label={value} onClick={() => { setColor(value); apply({ color: value }) }} />)}</div><input className={styles.colorInput} type="color" value={color} onChange={event => { setColor(event.target.value); apply({ color: event.target.value }) }} /></Field>
      <SettingToggle title="Üyelerin bu etiketi almasına izin ver" description="Etiketi alan üyelerin sunucudaki adlarının yanında görünür." checked={enabled} onChange={value => { setEnabled(value); apply({ enabled: value }) }} />
      {error && <p className={styles.error}>{error}</p>}
      <button className={styles.primary} onClick={saveTag}>Etiketi Kaydet</button>
      {tag.enabled && <button className={claimed ? styles.subtle : styles.primary} onClick={() => claimServerTag(server.id, !claimed)}>{claimed ? 'Etiketi Bırak' : 'Sunucu Etiketini Al'}</button>}
    </div>
  </>
}

function BoostSettings({ server, save, flash }) {
  const [code, setCode] = useState(server.customInviteCode || '')
  const [error, setError] = useState('')
  const [link, setLink] = useState('')
  useEffect(() => {
    if (!server.customInviteCode) return
    registerGuildInvite(server, server.customInviteCode).then(result => {
      if (!result.ok) setError(result.error)
      else setLink(result.url)
    })
  }, [server.id, server.customInviteCode])
  const saveCode = async () => {
    const normalized = normalizeInviteCode(code)
    if (!isValidInviteCode(normalized)) { setError('Bağlantı 3–24 harf, sayı veya tire içermeli ve uygulama adresleriyle çakışmamalı.'); return }
    const invite = { code: normalized, createdAt: Date.now(), expiresAt: null, maxUses: null, uses: 0, createdBy: 'Sunucu bağlantısı' }
    const invites = [...(server.invites || []).filter(item => item.code !== server.customInviteCode && item.code !== normalized), invite]
    const updatedServer = { ...server, customInviteCode: normalized, invites }
    const result = await registerGuildInvite(updatedServer, normalized)
    if (!result.ok) { setError(result.error); return }
    if (server.customInviteCode && server.customInviteCode !== normalized) await releaseGuildInvite(server.customInviteCode, server.id)
    save({ customInviteCode: normalized, invites }, 'Özel sunucu davet bağlantısı güncellendi')
    setCode(normalized); setLink(result.url); setError(''); flash('Özel davet bağlantısı kaydedildi.')
  }
  const copyLink = async () => {
    if (!server.customInviteCode) return
    const result = await registerGuildInvite({ ...server, customInviteCode: server.customInviteCode }, server.customInviteCode)
    if (!result.ok) { setError(result.error); return }
    setLink(result.url)
    try { await navigator.clipboard.writeText(result.url); flash('Özel sunucu bağlantısı kopyalandı.') }
    catch { setError('Bağlantı kopyalanamadı. Davet adresini alanından seçip kopyalayabilirsin.') }
  }
  return <><PageTitle title="Özel Davet Bağlantısı" description="Sunucuna özel, akılda kalıcı bir davet adresi oluştur." /><section className={styles.vanityInvite}><h2>Özel Davet Bağlantısı</h2><p>duckie.com.tr/ sonrası için 3–24 karakterlik sunucuya özel bir kod belirle. Harf, sayı ve tire kullanabilirsin.</p><div><span>duckie.com.tr/</span><input className={styles.input} value={code} minLength={3} maxLength={24} placeholder="özeldavet" onChange={event => { setCode(event.target.value.normalize('NFC').toLocaleLowerCase('tr-TR').replace(/[^\p{L}\p{N}-]/gu, '')); setError('') }} /><button className={styles.primary} onClick={saveCode}>Kaydet</button></div>{server.customInviteCode && <button className={styles.subtle} onClick={copyLink}>Bağlantıyı Kopyala</button>}{(link || server.customInviteCode) && <small>{link || inviteUrl(server.customInviteCode)}</small>}{error && <p className={styles.error}>{error}</p>}</section></>
}

function JoinSettings({ server, settings, saveSettings }) {
  const choices = [['welcomeMessage', 'Yeni bir üye katıldığında hoş geldin mesajı gönder.'], ['responseEncouragement', 'Üyeleri, hoş geldiniz mesajlarına çıkartmayla cevap vermeye teşvik et.'], ['boostMessage', 'Biri sunucuya takviye yaptığında mesaj gönder.'], ['setupTips', 'Sunucu kurulumu için yardımcı ipuçları gönder.'], ['activityNotifications', 'Bu sunucudaki etkinlik bildirimlerini görüntüle.']]
  return <><PageTitle title="Katılım" description="Sunucunu aktif tutmana yardımcı olan ayarları yönet." /><SectionHeading title="Sistem Mesajları" description="Sunucuna gönderilen sistem etkinlik mesajlarını yapılandır." />{choices.slice(0, 4).map(([key, label]) => <SettingToggle key={key} title={label} checked={settings[key] !== false} onChange={value => saveSettings({ [key]: value })} />)}<SettingSelect label="Sistem Mesajları Kanalı" value={settings.systemChannel || ''} onChange={value => saveSettings({ systemChannel: value })} options={server.channels.filter(channel => channel.type === 'text').map(channel => [channel.id, `# ${channel.name}`])} /><Divider /><SectionHeading title="Etkinlik Bildirimi Ayarları" description="Bu sunucudaki oyunların ve bağlı uygulamaların etkinlik akışını gösterir." /><SettingToggle title="Bu sunucudaki Etkinlik Bildirimi'ni görüntüle" checked={settings.activityNotifications !== false} onChange={value => saveSettings({ activityNotifications: value })} /><Divider /><SectionHeading title="Varsayılan Bildirim Ayarları" description="Üyelerin varsayılan olarak hangi mesajlar için bildirim alacağını belirle." /><RadioOptions value={settings.defaultNotifications || 'all'} onChange={value => saveSettings({ defaultNotifications: value })} options={[['all', 'Bütün Mesajlar'], ['mentions', 'Sadece @bahsetmeler']]} /><Divider /><SettingSelect label="Aktif Olmayanlar Kanalı" value={settings.afkChannel || ''} onChange={value => saveSettings({ afkChannel: value })} options={server.channels.filter(channel => channel.type === 'voice').map(channel => [channel.id, channel.name])} empty="Aktif Olmayanlar Kanalı Yok" /><SettingSelect label="Aktif Olmama Zaman Aşımı" value={settings.afkTimeout || '5'} onChange={value => saveSettings({ afkTimeout: value })} options={['1', '5', '15', '30', '60'].map(value => [value, `${value} dakika`])} /></>
}

function SectionHeading({ title, description }) { return <div className={styles.sectionHeading}><h2>{title}</h2>{description && <p>{description}</p>}</div> }
function SettingSelect({ label, value, onChange, options, empty }) { return <label className={styles.settingSelect}><span>{label}</span><select value={value} onChange={event => onChange(event.target.value)}><option value="">{empty || 'Seç'}</option>{options.map(([optionValue, optionLabel]) => <option key={optionValue} value={optionValue}>{optionLabel}</option>)}</select></label> }
function RadioOptions({ value, onChange, options }) { return <div className={styles.radioOptions}>{options.map(([id, label]) => <label key={id}><input type="radio" checked={value === id} onChange={() => onChange(id)} />{label}</label>)}</div> }

function UploadLibrary({ title, description, items, accept, onUpload, onRemove, empty }) {
  const input = useRef(null)
  return <><PageTitle title={title} description={description} /><input ref={input} className={styles.hidden} type="file" accept={accept} onChange={event => { onUpload(event.target.files?.[0]); event.target.value = '' }} /><div className={styles.library}><button className={styles.primary} onClick={() => input.current?.click()}>{title === 'Ses Paneli' ? 'Ses Yükle' : `${title} Yükle`}</button>{items.length ? <div className={styles.assetGrid}>{items.map(item => <div className={styles.assetCard} key={item.id}>{item.type?.startsWith('audio/') ? <audio controls src={item.data} /> : <img src={item.data} alt={item.name} />}<strong>{item.name}</strong><button className={styles.dangerText} onClick={() => onRemove(item.id)}>Kaldır</button></div>)}</div> : <EmptyState title={empty} text={title === 'Ses Paneli' ? 'Partiye bir ses yükleyerek başla.' : `İlk ${title.toLocaleLowerCase('tr-TR')} görselini yükleyerek başla.`} />}</div></>
}

function EmptyState({ title, text }) { return <div className={styles.emptyState}><div>✧</div><h2>{title}</h2><p>{text}</p></div> }

function MembersPage({ server, roles, setMemberRole }) {
  const [query, setQuery] = useState('')
  const [roleFilter, setRoleFilter] = useState('')
  const voiceParticipants = useStore(state => state.voiceParticipants)
  const inVoiceChannel = useStore(state => state.inVoiceChannel)
  const allMembers = new Map((server.members || []).map(member => [member.id, member]))
  if (inVoiceChannel?.serverId === server.id) {
    for (const participant of voiceParticipants) if (participant.user?.id) allMembers.set(participant.user.id, { ...participant.user, ...(allMembers.get(participant.user.id) || {}) })
  }
  const members = [...allMembers.values()].filter(member => `${member.displayName || ''} ${member.username || ''}`.toLowerCase().includes(query.toLowerCase()) && (!roleFilter || member.roleIds?.includes(roleFilter)))
  return <><PageTitle title="Sunucu Üyeleri" description="Sunucundaki üyeleri görüntüle ve rollerini yönet." /><div className={styles.memberTools}><input className={styles.input} value={query} onChange={event => setQuery(event.target.value)} placeholder="Kullanıcı adı veya ID'ye göre ara" /><select className={styles.input} value={roleFilter} onChange={event => setRoleFilter(event.target.value)}><option value="">Tüm roller</option>{roles.map(role => <option key={role.id} value={role.id}>{role.name}</option>)}</select><span>{members.length} üye</span></div><div className={styles.memberTable}>{members.map(member => <div className={styles.memberRow} key={member.id}><Avatar user={member} size={34} showStatus /><div className={styles.memberIdentity}><strong>{member.displayName || member.username}{member.id === server.ownerId && <ServerOwnerCrown />}</strong><small>{member.username}</small></div><select value="" className={styles.input} onChange={event => event.target.value && setMemberRole(server.id, member.id, event.target.value, !(member.roleIds || []).includes(event.target.value))}><option value="">Rol ata/kaldır</option>{roles.map(role => <option key={role.id} value={role.id}>{(member.roleIds || []).includes(role.id) ? '✓ ' : '+ '}{role.name}</option>)}</select></div>)}</div>{!members.length && <EmptyState title="Üye bulunamadı" text="Aramanı değiştirmeyi dene." />}</>
}

function RolesPage({ server, role, setSelectedRoleId, addRole, updateRole, moveRole, moveRoleTo, deleteRole, fileRef, upload, flash }) {
  const [tab, setTab] = useState('view')
  const [permissionSearch, setPermissionSearch] = useState('')
  const [draggedRoleId, setDraggedRoleId] = useState('')
  const [dropTarget, setDropTarget] = useState(null)
  const roles = everyoneLast(server.roles)
  if (!roles.length) return <><PageTitle title="Roller" /><button className={styles.primary} onClick={addRole}>Rol Oluştur</button></>
  return <div className={styles.rolesLayout}><aside className={styles.roleList}><div className={styles.roleListHead}><button onClick={() => setTab('view')}>← Geri</button><button onClick={addRole}>+</button></div>{roles.map((item, index) => {
    const dropPosition = dropTarget?.roleId === item.id ? dropTarget.position : ''
    const className = [styles.rolePickRow, draggedRoleId === item.id ? styles.roleDragging : '', dropPosition === 'before' ? styles.roleDropBefore : '', dropPosition === 'after' ? styles.roleDropAfter : ''].filter(Boolean).join(' ')
    return <div key={item.id} className={className} draggable={item.name !== '@everyone'} onDragStart={event => {
      if (item.name === '@everyone') { event.preventDefault(); return }
      event.dataTransfer.effectAllowed = 'move'
      event.dataTransfer.setData('text/plain', item.id)
      setDraggedRoleId(item.id)
    }} onDragOver={event => {
      if (!draggedRoleId || draggedRoleId === item.id || item.name === '@everyone') return
      event.preventDefault()
      event.dataTransfer.dropEffect = 'move'
      const bounds = event.currentTarget.getBoundingClientRect()
      setDropTarget({ roleId: item.id, position: event.clientY < bounds.top + bounds.height / 2 ? 'before' : 'after' })
    }} onDrop={event => {
      event.preventDefault()
      const roleId = event.dataTransfer.getData('text/plain') || draggedRoleId
      if (item.name === '@everyone') { setDraggedRoleId(''); setDropTarget(null); return }
      const bounds = event.currentTarget.getBoundingClientRect()
      const position = event.clientY < bounds.top + bounds.height / 2 ? 'before' : 'after'
      moveRoleTo(roleId, item.id, position)
      setDraggedRoleId('')
      setDropTarget(null)
    }} onDragEnd={() => { setDraggedRoleId(''); setDropTarget(null) }}>
      <button className={`${styles.rolePick} ${role?.id === item.id ? styles.roleSelected : ''}`} onClick={() => { setSelectedRoleId(item.id); setTab('view') }}><span style={{ background: item.color }} />{item.name}</button><div className={styles.roleOrder}><button type="button" aria-label={`${item.name} rolünü yukarı taşı`} disabled={item.name === '@everyone' || index === 0} onClick={() => moveRole(item.id, -1)}>↑</button><button type="button" aria-label={`${item.name} rolünü aşağı taşı`} disabled={item.name === '@everyone' || index >= roles.length - 2} onClick={() => moveRole(item.id, 1)}>↓</button></div>
    </div>
  })}</aside><div className={styles.roleEditor}><PageTitle title={`Rolü Düzenle — ${role?.name || ''}`} /><div className={styles.roleTabs}>{[['view', 'Görünüm'], ['permissions', 'İzinler'], ['links', 'Bağlantılar'], ['members', `Üyeleri Yönet (${server.members?.filter(member => member.roleIds?.includes(role?.id)).length || 0})`]].map(([id, label]) => <button key={id} className={tab === id ? styles.selectedRoleTab : ''} onClick={() => setTab(id)}>{label}</button>)}</div>{tab === 'view' && <>
    <Field label="Rol adı"><input className={styles.input} value={role?.name || ''} onChange={event => updateRole({ name: event.target.value })} /></Field>
    <SettingToggle title="Bu role sahip üyeleri ayrı göster" description="Üye listesinde bu rol için ayrı bir grup oluşturur. Rol sırası, grupların sırasını belirler." checked={Boolean(role?.separateMembers)} onChange={checked => updateRole({ separateMembers: checked })} />
    <Divider /><Field label="Rol Stili"><div className={styles.roleStyles}>{ROLE_STYLES.map(([id, label]) => <button className={`${styles.roleStyle} ${role?.style === id ? styles.choiceActive : ''}`} key={id} onClick={() => updateRole({ style: id })}><span className={`${styles.rolePreview} ${styles[`role_${id}`]}`} style={{ '--role-color': role?.color }}><span className={styles.rolePreviewAvatar}>{server.icon ? <img src={server.icon} alt="" /> : (server.letter || server.name || 'C').slice(0, 1)}</span><span className={styles.rolePreviewCopy}><strong>Duckie üyesi</strong><small>Topluluğa hoş geldin</small></span></span>{label}</button>)}</div></Field>
    <Field label="Rol rengi"><div className={styles.colorGrid}>{ROLE_COLORS.map(color => <button key={color} className={styles.colorChoice} style={{ background: color }} onClick={() => updateRole({ color })} />)}</div><input className={styles.colorInput} type="color" value={role?.color || '#9b7cff'} onChange={event => updateRole({ color: event.target.value })} /></Field>
    <Field label="Rol simgesi"><input ref={fileRef} type="file" accept="image/*" className={styles.hidden} onChange={event => upload(event.target.files?.[0], icon => updateRole({ icon }), 256 * 1024)} /><button className={styles.primary} onClick={() => fileRef.current?.click()}>Görsel Seç</button>{role?.icon && <><img className={styles.roleIcon} src={role.icon} alt="Rol simgesi" /><button className={styles.subtle} onClick={() => updateRole({ icon: '' })}>Simgeyi Kaldır</button></>}</Field>
  </>}{tab === 'permissions' && <>
    <div className={styles.permissionTools}><label className={styles.permissionSearch}><span>⌕</span><input value={permissionSearch} onChange={event => setPermissionSearch(event.target.value)} placeholder="İzinleri ara" /></label><button className={styles.uploadLink} onClick={() => updateRole({ permissions: [] })}>İzinleri temizle</button></div>
    {PERMISSION_GROUPS.map(group => {
      const permissions = group.items.filter(([id, title, description]) => `${title} ${description} ${id}`.toLocaleLowerCase('tr-TR').includes(permissionSearch.toLocaleLowerCase('tr-TR')))
      if (!permissions.length) return null
      return <section className={styles.permissionGroup} key={group.title}><h2>{group.title}</h2>{permissions.map(([id, title, description]) => <SettingToggle key={id} title={title} description={description} checked={(role?.permissions || []).includes(id)} onChange={checked => updateRole({ permissions: checked ? [...new Set([...(role?.permissions || []), id])] : (role?.permissions || []).filter(item => item !== id) })} />)}</section>
    })}
  </>}{tab === 'members' && <><SectionHeading title="Rol Üyeleri" description="Bu role üye ekle veya rolden çıkar." />{(server.members || []).map(member => <SettingToggle key={member.id} title={member.displayName || member.username} description={`@${member.username}`} checked={(member.roleIds || []).includes(role?.id)} onChange={checked => updateMember(server.id, member.id, role?.id, checked)} />)}</>}{tab === 'links' && <EmptyState title="Rol bağlantıları" text="Bağlantılı uygulama ve rol eşlemeleri burada görünür." />}<button className={styles.dangerText} onClick={() => deleteRole(role.id)}>Rolü Sil</button></div></div>
}

const PERMISSION_GROUPS = [
  { title: 'Genel Sunucu İzinleri', items: [
    ['viewChannels', 'Kanalları Görüntüle', 'Varsayılan olarak üyelerin kanalları görüntüleyebilmesini sağlar (özel kanallar hariç).'],
    ['manageChannels', 'Kanalları Yönet', 'Üyelere kanal oluşturma, düzenleme ve silme izni verir.'],
    ['manageRoles', 'Rolleri Yönet', 'Üyelere yeni roller oluşturma ve kendi rollerinden düşük rolleri düzenleme izni verir.'],
    ['createExpressions', 'İfadeler Oluştur', 'Üyelerin bu sunucuya özel çıkartma ve ses ekleyebilmesini sağlar.'],
    ['manageExpressions', 'İfadeleri Yönet', 'Üyelerin bu sunucuya özel çıkartma ve sesleri düzenleyip kaldırmasını sağlar.'],
    ['viewAuditLog', 'Denetim Kaydını Görüntüle', 'Üyelerin sunucuda yapılan değişiklikleri takip edebilmesini sağlar.'],
    ['manageWebhooks', "Webhook'ları Yönet", 'Üyelere bu sunucuya mesaj paylaşabilen webhook oluşturma, düzenleme ve silme izni verir.'],
    ['manageServer', 'Sunucuyu Yönet', 'Sunucu adını, bölgesini, davetlerini ve temel ayarlarını değiştirme izni verir.'],
  ]},
  { title: 'Üyelik İzinleri', items: [
    ['createInvite', 'Davet Oluştur', 'Üyelerin bu sunucuya yeni kişiler davet edebilmesini sağlar.'],
    ['changeNickname', 'Takma Ad Değiştir', 'Üyelerin kendi sunucu takma adını değiştirmesine izin verir.'],
    ['manageNicknames', 'Takma Adları Yönet', 'Üyelere diğer üyelerin takma adlarını değiştirme izni verir.'],
    ['kickMembers', 'Üyeleri At, Onayla ve Reddet', 'Üyelerin üyeleri sunucudan atmasına veya katılım başvurularını yönetmesine izin verir.'],
    ['banMembers', 'Üyeleri Engelle', 'Üyelerin diğer üyeleri sunucudan engellemesine izin verir.'],
    ['moderateMembers', 'Üyelere Zaman Aşımı Uygula', 'Üyelere zaman aşımı uygulama izni verir.'],
  ]},
  { title: 'Metin Kanalı İzinleri', items: [
    ['sendMessages', 'Mesaj Gönder ve Gönderi Oluştur', 'Metin ve forum kanallarında mesaj göndermeye izin verir.'],
    ['sendMessagesInThreads', 'Alt Başlıklarda ve Gönderilerde Mesaj Gönder', 'Üyelerin alt başlık ve gönderilerde mesaj yazmasını sağlar.'],
    ['createPublicThreads', 'Herkese Açık Alt Başlıklar Oluştur', 'Üyelerin herkesin görebildiği alt başlıklar oluşturmasına izin verir.'],
    ['createPrivateThreads', 'Özel Alt Başlıklar Oluştur', 'Üyelerin davetle girilebilen alt başlıklar oluşturmasına izin verir.'],
    ['embedLinks', 'Bağlantı Yerleştir', 'Mesajlardaki bağlantıların gömülü önizlemesini gösterir.'],
    ['attachFiles', 'Dosya Ekle', 'Üyelerin metin kanallarına dosya yükleyebilmesini sağlar.'],
    ['addReactions', 'Tepki Ekle', 'Üyelerin mesajlara tepki eklemesini sağlar.'],
    ['useExternalStickers', 'Harici Çıkartmalar Kullan', 'Üyelerin başka sunuculardan çıkartma kullanmasına izin verir.'],
    ['mentionEveryone', '@everyone, @here kullan ve Tüm Rollerden bahset', 'Üyelerin herkesten veya kanalda çevrimiçi olanlardan bahsetmesini sağlar.'],
    ['manageMessages', 'Mesajları Yönet', 'Üyelerin diğer üyelerin mesajlarını silmesini veya sabitlemesini sağlar.'],
    ['pinMessages', 'Mesajları Sabitle', 'Üyelerin mesajları sabitlemesine veya sabitlemeyi kaldırmasına izin verir.'],
    ['bypassSlowmode', 'Yavaş Modu Atla', 'Üyelerin yavaş moddan etkilenmeden mesaj göndermesini sağlar.'],
    ['manageThreads', 'Alt Başlıkları ve Gönderileri Yönet', 'Alt başlıkları ve gönderileri yeniden adlandırma, arşivleme ve silme izni verir.'],
    ['readMessageHistory', 'Mesaj Geçmişini Oku', 'Üyelerin daha önce gönderilmiş mesajları okuyabilmesini sağlar.'],
    ['sendTtsMessages', 'Metinden Sese Mesaj Gönder', 'Üyelerin metinden sese mesaj göndermesine izin verir.'],
    ['createPolls', 'Anket Oluştur', 'Üyelerin kanallarda anket oluşturmasını sağlar.'],
  ]},
  { title: 'Ses Kanalı İzinleri', items: [
    ['connect', 'Bağlan', 'Üyelerin ses kanallarına katılabilmesini ve diğerlerini dinleyebilmesini sağlar.'],
    ['speak', 'Konuş', 'Üyelerin ses kanallarında konuşabilmesini sağlar.'],
    ['video', 'Video', 'Üyelerin video ve ekran paylaşımı yapabilmesini sağlar.'],
    ['useVoiceActivity', 'Ses Eylemini Kullan', 'Üyelerin ses etkinliği algılamasıyla konuşmasına izin verir.'],
    ['prioritySpeaker', 'Öncelikli Konuşmacı', 'Öncelikli konuşmacının sesinin daha kolay duyulmasını sağlar.'],
    ['muteMembers', 'Üyeleri Sustur', 'Üyelerin ses kanalındaki diğer üyeleri susturmasını sağlar.'],
    ['deafenMembers', 'Üyeleri Sağırlaştır', 'Üyelerin diğer üyelerin sesini duymasını engeller.'],
    ['moveMembers', 'Üyeleri Taşı', 'Üyelerin diğer kişileri ses kanalları arasında taşımasını sağlar.'],
    ['setVoiceStatus', 'Ses Kanalı Durumu Belirle', 'Ses kanalı durumunu düzenleme veya oluşturma izni verir.'],
    ['useSoundboard', 'Ses Panelini Kullan', 'Üyelerin ses panelinden ses göndermesine izin verir.'],
    ['useExternalSounds', 'Harici Sesler Kullan', 'Üyelerin başka sunuculardan ses kullanmasına izin verir.'],
  ]},
  { title: 'Uygulama İzinleri', items: [
    ['useApplicationCommands', 'Uygulama Komutlarını Kullan', 'Üyelerin eğik çizgi ve içerik menüsü komutlarını kullanmasına izin verir.'],
    ['useActivities', 'Kullanıcı Etkinlikleri', 'Üyelerin ses kanallarındaki etkinlikleri kullanmasını sağlar.'],
    ['useExternalApps', 'Harici Uygulamaları Kullan', 'Üyelerin hesaplarına ekledikleri uygulamaların mesaj göndermesine izin verir.'],
  ]},
  { title: 'Etkinlik İzinleri', items: [
    ['createEvents', 'Etkinlik Oluştur', 'Üyelere sunucuda etkinlik oluşturma izni verir.'],
    ['manageEvents', 'Etkinlikleri Yönet', 'Üyelere etkinlikleri düzenleme ve iptal etme izni verir.'],
  ]},
  { title: 'Gelişmiş İzinler', items: [
    ['administrator', 'Yönetici', 'Bu izne sahip üyeler tüm izinlere sahiptir ve kanal kısıtlamalarını aşabilir.'],
  ]},
]
function updateMember(serverId, userId, roleId, enabled) { useStore.getState().setMemberRole(serverId, userId, roleId, enabled) }

function InvitesPage({ server, invites, inviteMaxUses, setInviteMaxUses, inviteDuration, setInviteDuration, addInvite, save, inviteShareLink }) {
  return <><PageTitle title="Davetler" description="Herkesin katılmak için kullanabileceği bir davet bağlantısı oluştur veya arkadaşlarını davet et." /><div className={styles.inviteControls}><label>Süre<select className={styles.input} value={inviteDuration} onChange={event => setInviteDuration(event.target.value)}><option value="7d">7 gün</option><option value="1d">1 gün</option><option value="1h">1 saat</option><option value="never">Süresiz</option></select></label><label>Maksimum kullanım<select className={styles.input} value={inviteMaxUses} onChange={event => setInviteMaxUses(event.target.value)}>{['Sınırsız', '1', '5', '10', '25', '100'].map(item => <option key={item}>{item}</option>)}</select></label><button className={styles.primary} onClick={addInvite}>Davet Bağlantısı Oluştur</button></div>{inviteShareLink && <label className={styles.inviteShareLink}>Oluşturulan davet bağlantısı<input className={styles.input} readOnly value={inviteShareLink} onFocus={event => event.currentTarget.select()} /></label>}<div className={styles.inviteList}>{invites.length ? invites.map(invite => <div className={styles.inviteRow} key={invite.code}><code>{invite.code}</code><span>{invite.createdBy || 'Sen'}</span><span>{invite.uses || 0}/{invite.maxUses || '∞'} kullanım</span><span>{invite.expiresAt ? `${new Date(invite.expiresAt).toLocaleDateString('tr-TR')} tarihinde sona eriyor` : 'Süresiz'}</span><button className={styles.dangerText} onClick={() => save({ invites: invites.filter(item => item.code !== invite.code) }, 'Davet bağlantısı iptal edildi')}>İptal Et</button></div>) : <EmptyState title="Aktif davet bağlantısı yok" text="Bir davet bağlantısı oluşturup paylaş." />}</div></>
}

function AccessPage({ server, save, settings, saveSettings }) {
  const access = server.access || 'invite'
  return <><PageTitle title="Erişim" description="İnsanların sunucuna nasıl katılabileceğini seç." /><div className={styles.accessCards}>{[['invite', '+', 'Yalnızca Davet', 'İnsanlar bir davetle sunucuna doğrudan katılabilir.'], ['application', 'A', 'Başvur ve Katıl', 'İnsanlar katılmak için bir başvuru göndermeli ve onaylanmalı.'], ['discoverable', '◎', 'Keşfedilebilir', 'Sunucunu dizinde görünür yap.']].map(([id, icon, title, description]) => <button key={id} className={`${styles.accessCard} ${access === id ? styles.accessSelected : ''}`} onClick={() => save({ access: id, communityEnabled: id !== 'invite' }, 'Sunucu erişimi güncellendi')}><span>{icon}</span><strong>{title}</strong><small>{description}</small></button>)}</div><Divider /><SettingToggle title="Sunucu Kuralları" description="Üyeler, sunucuda sohbet edebilmek için önce kuralları kabul etmelidir." checked={Boolean(settings.rulesEnabled)} onChange={value => saveSettings({ rulesEnabled: value })} /><RulesEditor rules={settings.rules || []} onChange={rules => saveSettings({ rules })} /></>
}
function RulesEditor({ rules, onChange }) { const [value, setValue] = useState(''); return <div className={styles.rulesBox}><h3>KURALLAR</h3>{rules.map((rule, index) => <div className={styles.ruleItem} key={`${index}-${rule}`}>{rule}<button onClick={() => onChange(rules.filter((_, i) => i !== index))}>×</button></div>)}<form className={styles.addRule} onSubmit={event => { event.preventDefault(); if (value.trim()) { onChange([...rules, value.trim()]); setValue('') } }}><input className={styles.input} value={value} onChange={event => setValue(event.target.value)} placeholder="Bir kural gir" /><button type="submit">+ Bir kural ekle</button></form><div className={styles.ruleExamples}>{['Nezaket kurallarına uy ve saygılı ol', 'Spam veya kendi reklamını yapmak yasaktır', 'Yaş sınırlı içerikler yasaktır'].map(item => <button key={item} onClick={() => onChange([...rules, item])}>{item}</button>)}</div></div> }

function IntegrationsPage({ server, save }) {
  // Gerçek webhook'lar: anahtar yalnızca oluşturulunca bir kez gösterilir (sunucu: botPlatform.js)
  const textChannels = (server.channels || []).filter(channel => channel.type === 'text')
  const [webhooks, setWebhooks] = useState([])
  const [name, setName] = useState('')
  const [channelId, setChannelId] = useState(textChannels[0]?.id || '')
  const [created, setCreated] = useState(null)
  const [error, setError] = useState('')
  const call = async (path, method = 'GET', body) => {
    const response = await fetch(apiUrl(`/api/servers/${encodeURIComponent(server.id)}/webhooks${path}`), { method, headers: { Authorization: `Bearer ${getAuthToken()}`, ...(body ? { 'Content-Type': 'application/json' } : {}) }, body: body ? JSON.stringify(body) : undefined, cache: 'no-store' })
    const result = response.status === 204 ? {} : await response.json().catch(() => ({}))
    if (!response.ok) throw new Error(result.message || 'İşlem tamamlanamadı.')
    return result
  }
  const load = () => call('').then(result => setWebhooks(result.webhooks || [])).catch(reason => setError(reason.message))
  useEffect(() => { load() }, [server.id])
  const create = async event => {
    event.preventDefault()
    if (!name.trim() || !channelId) return
    setError('')
    try { const result = await call('', 'POST', { name: name.trim(), channelId }); setCreated(result.webhook); setName(''); load() } catch (reason) { setError(reason.message) }
  }
  const remove = async id => { setError(''); try { await call(`/${id}`, 'DELETE'); if (created?.id === id) setCreated(null); load() } catch (reason) { setError(reason.message) } }
  return <><PageTitle title="Entegrasyonlar" description="Sunucunu webhook ve bağlı uygulamalarla özelleştir." /><SettingToggle title="Bot davetine izin ver" description="Açıkken sunucuyu yönetebilen üyeler bu sunucuya bot ekleyebilir. Kapalıyken hiçbir bot davet edilemez." checked={Boolean(server.allowBotInvites)} onChange={value => save({ allowBotInvites: value }, value ? 'Bot daveti açıldı' : 'Bot daveti kapatıldı')} /><Divider />
    <div className={styles.integrationCard}><div><strong>Webhook'lar</strong><small>{webhooks.length} webhook · Dış servisler bu adrese mesaj gönderir</small></div>
      <form onSubmit={create}><input className={styles.input} value={name} onChange={event => setName(event.target.value)} placeholder="Webhook adı" maxLength={80} /><select className={styles.input} value={channelId} onChange={event => setChannelId(event.target.value)} aria-label="Webhook kanalı">{textChannels.map(channel => <option key={channel.id} value={channel.id}>#{channel.name}</option>)}</select><button className={styles.primary}>Webhook Oluştur</button></form></div>
    {error && <p className={styles.dangerText} role="alert">{error}</p>}
    {created && <div className={styles.integrationRow}><span>{created.name} adresi (yalnızca şimdi gösterilir)</span><code>{created.url}</code><button className={styles.primary} onClick={() => navigator.clipboard?.writeText(created.url).catch(() => {})}>Kopyala</button></div>}
    {webhooks.map(item => <div className={styles.integrationRow} key={item.id}><span>{item.name}</span><code>#{textChannels.find(channel => String(channel.id) === String(item.channelId))?.name || 'silinmiş kanal'}</code><button className={styles.dangerText} onClick={() => remove(item.id)}>Sil</button></div>)}
    <Divider /><InstalledApps server={server} /></> }

// Sunucudaki botlar
function InstalledApps({ server }) {
  const bots = (server.members || []).filter(member => member.isBot)
  return <div className={styles.integrationCard}><div><strong>Bağlı uygulamalar</strong><small>{bots.length} bot</small></div>{bots.length ? <div>{bots.map(bot => <div key={bot.id} className={styles.integrationRow}><span>{bot.displayName || bot.username}</span><code>@{bot.username}</code></div>)}</div> : <span className={styles.muted}>Uygulama Dizini'nden veya bir davet bağlantısıyla bot ekleyebilirsin.</span>}</div>
}

// Herkese açık botların listesi
function DirectoryPage({ server }) {
  const [query, setQuery] = useState('')
  const [apps, setApps] = useState(null)
  const [storeApp, setStoreApp] = useState('')
  useEffect(() => {
    const timer = setTimeout(() => {
      fetch(apiUrl(`/api/applications/directory?q=${encodeURIComponent(query)}`), { headers: { Authorization: `Bearer ${getAuthToken()}` }, cache: 'no-store' }).then(response => response.json()).then(result => setApps(result.applications || [])).catch(() => setApps([]))
    }, 250)
    return () => clearTimeout(timer)
  }, [query])
  return <><PageTitle title="Uygulama Dizini" description="Herkese açık botları keşfet ve sunucuna ekle." />{storeApp && <AppStore appId={storeApp} onClose={() => setStoreApp('')} />}
    <input className={styles.input} value={query} onChange={event => setQuery(event.target.value)} placeholder="Uygulama ara" aria-label="Uygulama ara" />
    {!server.allowBotInvites && <p className={styles.muted}>Bu sunucuda bot daveti kapalı. Eklemeden önce Güvenlik Kurulumu bölümünden aç.</p>}
    {apps === null ? <p className={styles.muted}>Yükleniyor…</p> : !apps.length ? <EmptyState title="Uygulama bulunamadı" text="Geliştiriciler botlarını herkese açtığında burada listelenir." /> : apps.map(app => <div key={app.id} className={styles.integrationRow}><span><strong>{app.name}</strong> · {app.serverCount} sunucu{app.description ? ` · ${app.description}` : ''}</span><code>{app.tags.join(', ')}</code><span style={{ display: 'flex', gap: 6 }}><button type="button" className={styles.primary} onClick={() => setStoreApp(app.id)}>Mağaza</button><a className={styles.primary} href={`/oauth2/authorize?client_id=${encodeURIComponent(app.id)}&scope=bot`}>Sunucuya ekle</a></span></div>)}
  </>
}

function SafetyPage({ server, save }) { return <><PageTitle title="Güvenlik Kurulumu" description="Sunucu üyeleri için temel güvenlik ve moderasyon ayarları." /><SettingToggle title="Bot davetine izin ver" description="Açıkken sunucuyu yönetebilen üyeler bu sunucuya bot ekleyebilir. Kapalıyken hiçbir bot davet edilemez." checked={Boolean(server.allowBotInvites)} onChange={value => save({ allowBotInvites: value }, value ? 'Bot daveti açıldı' : 'Bot daveti kapatıldı')} /><SettingToggle title="Topluluk kurallarını kabul etmeyi zorunlu kıl" description="Kuralları kabul etmeyen üyeler mesaj gönderemez." checked={Boolean(server.settings?.rulesEnabled)} onChange={value => save({ settings: { ...server.settings, rulesEnabled: value } }, 'Güvenlik ayarları güncellendi')} /><SettingSelect label="Doğrulama seviyesi" value={server.settings?.verification || 'low'} onChange={value => save({ settings: { ...server.settings, verification: value } }, 'Doğrulama seviyesi güncellendi')} options={['low', 'medium', 'high', 'highest'].map((item, index) => [item, ['Yok', 'Düşük', 'Orta', 'Yüksek'][index]])} /><SettingToggle title="Şüpheli dosya bağlantılarını engelle" checked={server.settings?.blockSuspicious !== false} onChange={value => save({ settings: { ...server.settings, blockSuspicious: value } }, 'Dosya güvenliği ayarı güncellendi')} /><div className={styles.checkGrid}><span>✓ Roller ve izinler</span><span>✓ Varsayılan sunucu ayarları</span><span>× Üyeler veya botlar</span><span>× Sunucu simgesi ve takviye avantajları</span></div></> }

function AuditPage({ server }) { const entries = server.auditLog || []; return <><PageTitle title="Denetim Kaydı" description="Bu sunucuda yapılan ayar değişikliklerini görüntüle." /><div className={styles.filters}><label>Kullanıcıya göre filtrele<select><option>Tüm Kullanıcılar</option>{[...new Set(entries.map(item => item.actor))].map(item => <option key={item}>{item}</option>)}</select></label><label>Eyleme göre filtrele<select><option>Tüm Eylemler</option>{[...new Set(entries.map(item => item.action))].map(item => <option key={item}>{item}</option>)}</select></label></div>{entries.length ? entries.map(entry => <div className={styles.auditRow} key={entry.id}><strong>{entry.actor}</strong><span>{entry.action}</span><time>{new Date(entry.timestamp).toLocaleString('tr-TR')}</time></div>) : <EmptyState title="Henüz kayıt yok" text="Sunucu ayarları değiştikçe denetim kayıtları burada görünür." />}</> }

function RulesPage({ settings, saveSettings }) { return <><PageTitle title="Yasaklar ve Kurallar" description="Sunucuna katılanların uyması gereken kuralları yaz." /><RulesEditor rules={settings.rules || []} onChange={rules => saveSettings({ rules })} /></> }
function AutoModPage({ settings, saveSettings }) { return <><PageTitle title="AutoMod" description="Spam ve sakıncalı içeriklere karşı otomatik denetimi ayarla." /><SettingToggle title="AutoMod'u etkinleştir" description="Şüpheli mesajları otomatik olarak işaretle." checked={Boolean(settings.autoMod)} onChange={value => saveSettings({ autoMod: value })} /><Divider /><SettingToggle title="Tekrarlanan mesajları engelle" checked={Boolean(settings.blockSpam)} onChange={value => saveSettings({ blockSpam: value })} /><SettingToggle title="Davet bağlantılarını engelle" checked={Boolean(settings.blockInvites)} onChange={value => saveSettings({ blockInvites: value })} /><SettingToggle title="Hakaret ve küfürleri işaretle" checked={Boolean(settings.blockProfanity)} onChange={value => saveSettings({ blockProfanity: value })} /></> }
function CommunityPage({ server, save }) { const enabled = Boolean(server.communityEnabled); return <><PageTitle title="Topluluğu Etkinleştir" description="Topluluk araçlarını açarak üyelerin için daha fazla yönetim özelliği kullan." /><div className={styles.communityCard}><span className={styles.communityIcon}>✦</span><h2>{enabled ? 'Topluluk özellikleri açık' : 'Topluluk özelliklerine başla'}</h2><p>Kurallar, duyuru kanalları ve katılım ayarlarını etkinleştir.</p><button className={styles.primary} onClick={() => save({ communityEnabled: !enabled, access: !enabled ? (server.access || 'invite') : 'invite' }, enabled ? 'Topluluk özellikleri kapatıldı' : 'Topluluk özellikleri açıldı')}>{enabled ? 'Topluluğu Devre Dışı Bırak' : 'Topluluğu Etkinleştir'}</button></div></> }
function TemplatePage({ server, flash }) { const download = () => { const data = { name: server.name, description: server.description, channels: server.channels, roles: server.roles, settings: server.settings }; const blob = new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' }); const url = URL.createObjectURL(blob); const link = document.createElement('a'); link.href = url; link.download = `${server.name.toLowerCase().replace(/[^a-z0-9]+/g, '-')}-template.json`; link.click(); URL.revokeObjectURL(url); flash('Sunucu şablonu indirildi.') }; return <><PageTitle title="Sunucu Şablonu" description="Sunucu yapını başka bir sunucuda kullanmak üzere dışa aktar." /><div className={styles.templateCard}><h2>Bu sunucudan şablon oluştur</h2><p>Kanallar, roller ve temel ayarlar şablona eklenir.</p><button className={styles.primary} onClick={download}>Şablonu İndir</button></div></> }
