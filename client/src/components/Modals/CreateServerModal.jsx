import { useState } from 'react'
import { useNavigate } from 'react-router-dom'
import useStore from '../../store/useStore'
import styles from './CreateServerModal.module.css'

export default function CreateServerModal() {
  const close = useStore(state => state.closeModal)
  const add = useStore(state => state.addServer)
  const navigate = useNavigate()
  const [step, setStep] = useState('choice')
  const [name, setName] = useState('')
  const [invite, setInvite] = useState('')
  const [error, setError] = useState('')

  const submitCreate = event => {
    event.preventDefault()
    const server = add(name)
    if (server) {
      close()
      navigate(`/servers/${server.id}/channels/${server.channels[0].id}`)
    }
  }

  const submitJoin = event => {
    event.preventDefault()
    const value = invite.trim()
    if (value.length < 3) { setError('Davet bağlantısını veya en az 3 karakterli kodu gir.'); return }
    if (/^https?:\/\//i.test(value)) {
      try {
        const url = new URL(value)
        if (!url.pathname.startsWith('/join')) throw new Error('Bu bağlantı bir sunucu daveti değil.')
        close()
        navigate(`${url.pathname}${url.search}`)
      } catch (joinError) { setError(joinError.message) }
      return
    }
    close()
    navigate(`/join/${encodeURIComponent(value.toLowerCase())}`)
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
      <div className={styles.actions}><button type="button" onClick={() => setStep('choice')}>Geri</button><button className={styles.primary} type="submit" disabled={name.trim().length < 3}>Oluştur</button></div>
    </form> : <form onSubmit={submitJoin}>
      <h2>Bir sunucuya katıl</h2><p>Bir sunucu davet bağlantısı veya özel kod gir.</p>
      <input autoFocus value={invite} onChange={event => { setInvite(event.target.value); setError('') }} placeholder="Davet bağlantısı veya kod" required />
      {error && <div className={styles.error} role="alert">{error}</div>}
      <div className={styles.actions}><button type="button" onClick={() => setStep('choice')}>Geri</button><button className={styles.primary} type="submit">Sunucuya Katıl</button></div>
    </form>}
  </div></div>
}
