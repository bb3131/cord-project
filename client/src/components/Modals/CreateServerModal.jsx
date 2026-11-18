import { useState } from 'react'
import { useNavigate } from 'react-router-dom'
import useStore from '../../store/useStore'
import { invitePath, isValidInviteCode, normalizeInviteCode } from '../../utils/guildInvites'
import styles from './CreateServerModal.module.css'

export default function CreateServerModal() {
  const close = useStore(state => state.closeModal)
  const add = useStore(state => state.addServer)
  const navigate = useNavigate()
  const [step, setStep] = useState('choice')
  const [name, setName] = useState('')
  const [invite, setInvite] = useState('')
  const [error, setError] = useState('')

  const [creating, setCreating] = useState(false)
  const submitCreate = async event => {
    event.preventDefault()
    if (creating) return
    setCreating(true)
    const server = await add(name)
    setCreating(false)
    if (server?.error) { setError(server.error); return }
    if (server?.channels?.length) {
      close()
      navigate(`/servers/${server.id}/channels/${server.channels[0].id}`)
    }
  }

  const submitJoin = event => {
    event.preventDefault()
    const code = normalizeInviteCode(invite)
    if (!isValidInviteCode(code)) { setError('duckie.gg/kod bağlantısını veya 3–24 harf, sayı ya da tire içeren bir kod gir.'); return }
    close()
    navigate(invitePath(code))
  }

  return <div className={styles.overlay} onClick={close}><div className={styles.modal} onClick={event => event.stopPropagation()}>
    {step === 'choice' ? <>
      <h2>Sunucular</h2><p>Yeni bir sunucu oluştur veya davet bağlantısıyla katıl.</p>
      <div className={styles.choiceList}>
        <button type="button" onClick={() => setStep('create')}><strong>Kendim oluşturayım</strong><span>Arkadaşlarını ve topluluğunu bir araya getir.</span><b>›</b></button>
        <button type="button" onClick={() => setStep('join')}><strong>Bir sunucuya katıl</strong><span>Özel davet kodunu veya bağlantısını kullan.</span><b>›</b></button>
      </div>
      <div className={styles.actions}><button type="button" onClick={close}>İptal</button></div>
    </> : step === 'create' ? <form onSubmit={submitCreate}>
      <h2>Bir sunucu oluştur</h2><p>Topluluğun için en az 3 karakterli bir isim seç.</p>
      <input autoFocus value={name} onChange={event => setName(event.target.value)} placeholder="Sunucu adı" minLength={3} maxLength={40} required />
      {error && <div className={styles.error} role="alert">{error}</div>}
      <div className={styles.actions}><button type="button" onClick={() => setStep('choice')}>Geri</button><button className={styles.primary} type="submit" disabled={creating || name.trim().length < 3}>{creating ? 'Oluşturuluyor…' : 'Oluştur'}</button></div>
    </form> : <form onSubmit={submitJoin}>
      <h2>Bir sunucuya katıl</h2><p>Bir sunucu davet bağlantısı veya özel kod gir.</p>
      <input autoFocus value={invite} onChange={event => { setInvite(event.target.value); setError('') }} placeholder="Davet bağlantısı veya kod" required />
      {error && <div className={styles.error} role="alert">{error}</div>}
      <div className={styles.actions}><button type="button" onClick={() => setStep('choice')}>Geri</button><button className={styles.primary} type="submit">Sunucuya Katıl</button></div>
    </form>}
  </div></div>
}
