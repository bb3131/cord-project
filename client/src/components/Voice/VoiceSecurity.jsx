// Sesli görüşmede kişi başına uçtan uca şifreleme durumu: simge, açıklama ve güvenlik kodu penceresi.
// Durumlar utils/e2ee/media.js mediaSecurity(): verified | encrypted | plain | mitm | pending
import { useState } from 'react'
import { SafetyNumberModal, useDmE2ee } from '../E2ee/E2eeDm'
import e2eeStyles from '../E2ee/E2ee.module.css'
import { retryVoicePeer as retryServerPeer } from './voiceEngine'
import dmEngine from './dmVoiceEngine'
import styles from './VoiceSecurity.module.css'

const PATHS = {
  // kalkan + onay
  verified: 'M12 2 4 5v6c0 5 3.4 9.7 8 11 4.6-1.3 8-6 8-11V5l-8-3Zm-1.2 14.2-3.5-3.5 1.4-1.4 2.1 2.1 4.6-4.6 1.4 1.4-6 6Z',
  // kapalı kilit
  encrypted: 'M12 2a5 5 0 0 0-5 5v3H6a2 2 0 0 0-2 2v8a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2v-8a2 2 0 0 0-2-2h-1V7a5 5 0 0 0-5-5Zm-3 8V7a3 3 0 1 1 6 0v3H9Z',
  // açık kilit
  plain: 'M17 2a5 5 0 0 0-5 5v3H6a2 2 0 0 0-2 2v8a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2v-8a2 2 0 0 0-2-2h-4V7a3 3 0 1 1 6 0v1h2V7a5 5 0 0 0-5-5Z',
  // kalkan + çarpı
  mitm: 'M12 2 4 5v6c0 5 3.4 9.7 8 11 4.6-1.3 8-6 8-11V5l-8-3Zm3.5 12.1-1.4 1.4L12 13.4l-2.1 2.1-1.4-1.4 2.1-2.1-2.1-2.1 1.4-1.4 2.1 2.1 2.1-2.1 1.4 1.4-2.1 2.1 2.1 2.1Z',
}

// Kişi sunucu ses kanalında, DM aramasında veya ikisinde birden olabilir; motor yalnızca kendi üyesini yeniden dener
const retryVoicePeer = userId => { void retryServerPeer(userId); void dmEngine.retryVoicePeer(userId) }

export function securityText(security) {
  const frames = security?.frames ? ' Ses ve görüntü kareleri de ayrıca şifreleniyor.' : ''
  switch (security?.state) {
    case 'verified': return `Uçtan uca şifreli, güvenlik kodu doğrulandı.${frames}`
    case 'encrypted': return `Uçtan uca şifreli, güvenlik kodu henüz karşılaştırılmadı.${frames}`
    case 'plain': return 'Doğrulanmadı: bu kişi uçtan uca şifrelemeyi desteklemiyor veya anahtarları kilitli. Bağlantı yalnızca standart aktarım şifrelemesiyle korunuyor.'
    case 'mitm': return security.reason === 'key-changed'
      ? 'Bağlantı kurulmadı: bu kişinin güvenlik anahtarı değişti.'
      : 'Bağlantı kurulmadı: bağlantı bilgisinin imzası tutmuyor (ortadaki adam saldırısı olabilir).'
    default: return 'Şifreleme denetleniyor…'
  }
}

export function SecurityIcon({ state, size = 14 }) {
  if (!PATHS[state]) return null
  return <svg className={`${styles.icon} ${styles[state]}`} viewBox="0 0 24 24" width={size} height={size} aria-hidden="true"><path fill="currentColor" d={PATHS[state]} /></svg>
}

// Tıklanınca güvenlik kodunu gösteren küçük düğme
export function SecurityBadge({ user, security, me, size = 14 }) {
  const [open, setOpen] = useState(false)
  if (!user?.id || !security || security.state === 'pending') return null
  const name = user.displayName || user.username || 'Kişi'
  return <>
    <button type="button" className={styles.badge} title={securityText(security)} aria-label={`${name}: ${securityText(security)} Güvenlik kodunu göster.`}
      onClick={event => { event.stopPropagation(); setOpen(true) }} onContextMenu={event => event.stopPropagation()}>
      <SecurityIcon state={security.state} size={size} />
    </button>
    {open && <SecurityDialog user={user} security={security} me={me} onClose={() => setOpen(false)} />}
  </>
}

function SecurityDialog({ user, security, me, onClose }) {
  const e2ee = useDmE2ee(user)
  if (security.state !== 'mitm') return <SafetyNumberModal me={me} peer={user} e2ee={e2ee} onClose={onClose} />
  const name = user.displayName || user.username
  return <div className={e2eeStyles.backdrop} onClick={onClose}>
    <div className={e2eeStyles.modal} role="dialog" aria-modal="true" aria-labelledby="voice-mitm-title" onClick={event => event.stopPropagation()}>
      <button type="button" className={e2eeStyles.close} onClick={onClose} aria-label="Kapat">×</button>
      <h2 id="voice-mitm-title"><SecurityIcon state="mitm" size={16} /> {name} ile bağlantı reddedildi</h2>
      <p>{securityText(security)} Bu kişinin sesi ve yayını sana ulaşmıyor.</p>
      {security.reason === 'key-changed'
        ? <>
          <p>Yeni bir cihaz veya anahtar sıfırlaması olabilir. Emin değilsen güvenlik kodunu {name} ile başka bir yoldan karşılaştır.</p>
          <div className={e2eeStyles.row}><button type="button" onClick={() => { retryVoicePeer(user.id); onClose() }}>Yeni anahtarı onayla ve bağlan</button></div>
        </>
        : <p className={e2eeStyles.error}>Sunucu veya ağdaki biri görüşmeyi dinlemeye çalışıyor olabilir. Bu kişi kanaldan çıkıp yeniden girdiğinde bağlantı baştan doğrulanır.</p>}
    </div>
  </div>
}

// Kanal geneli: herkesle bağlantı imzalı (uçtan uca) ise "Uçtan uca şifreli"
export function ChannelE2eeLabel({ participants, className = '' }) {
  const states = (participants || []).filter(item => item?.user).map(item => item.security)
  if (!states.length || !states.every(item => item && ['verified', 'encrypted'].includes(item.state))) return null
  const frames = states.every(item => item.frames)
  return <span className={`${styles.channel} ${className}`} title={frames ? 'Bu kanaldaki herkesle bağlantı uçtan uca şifreli; ses ve görüntü kareleri de ayrıca şifreleniyor.' : 'Bu kanaldaki herkesle bağlantı uçtan uca şifreli (imzalı DTLS).'}>
    <SecurityIcon state="encrypted" size={12} /> Uçtan uca şifreli
  </span>
}
