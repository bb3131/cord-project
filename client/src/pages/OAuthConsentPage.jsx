import { useEffect, useState } from 'react'
import { useSearchParams } from 'react-router-dom'
import { apiUrl } from '../utils/api'
import { getAuthToken, getAuthUser } from '../utils/authSession'
import styles from './OAuthConsentPage.module.css'

export default function OAuthConsentPage() {
  const [searchParams] = useSearchParams()
  const requestId = searchParams.get('request') || ''
  const [request, setRequest] = useState(null)
  const [selectedScopes, setSelectedScopes] = useState([])
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const user = getAuthUser()

  useEffect(() => {
    let active = true
    fetch(apiUrl(`/oauth/authorize/request/${encodeURIComponent(requestId)}`))
      .then(async response => {
        const result = await response.json().catch(() => ({}))
        if (!response.ok) throw new Error(result.error_description || 'İzin isteği artık geçerli değil.')
        return result
      })
      .then(result => {
        if (!active) return
        setRequest(result)
        setSelectedScopes(result.scopes.map(scope => scope.id))
      })
      .catch(loadError => { if (active) setError(loadError.message) })
    return () => { active = false }
  }, [requestId])

  const finish = async decision => {
    if (!requestId || busy) return
    setBusy(true)
    setError('')
    try {
      const response = await fetch(apiUrl('/oauth/authorize/consent'), {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${getAuthToken() || ''}` },
        body: JSON.stringify({ requestId, decision, scopes: decision === 'allow' ? selectedScopes : [] }),
      })
      const result = await response.json().catch(() => ({}))
      if (!response.ok || !result.redirectUrl) throw new Error(result.error_description || result.message || 'İzin isteği tamamlanamadı.')
      window.location.assign(result.redirectUrl)
    } catch (submitError) {
      setError(submitError.message)
      setBusy(false)
    }
  }

  return <main className={styles.page}>
    <section className={styles.consent} aria-labelledby="consent-title">
      <div className={styles.brand}><span>D</span><strong>DUCKIE</strong><small>HESAP ERİŞİMİ</small></div>
      <div className={styles.clientMark} aria-hidden="true">{request?.clientName?.slice(0, 1) || 'A'}</div>
      <p className={styles.eyebrow}>GÜVENLİ BAĞLANTI</p>
      <h1 id="consent-title">{request?.clientName || 'Bir uygulama'} Duckie hesabına erişmek istiyor</h1>
      <p className={styles.account}>Şu hesapla devam ediyorsun: <strong>{user?.displayName || user?.username || 'Duckie hesabın'}</strong></p>

      {request ? <div className={styles.scopeList}>
        <h2>Paylaşılacak bilgiler</h2>
        {request.scopes.map(scope => <label key={scope.id} className={styles.scopeRow}>
          <input type="checkbox" checked={selectedScopes.includes(scope.id)} onChange={event => setSelectedScopes(current => event.target.checked ? [...current, scope.id] : current.filter(id => id !== scope.id))} />
          <span><strong>{scope.label}</strong>{scope.description && <small>{scope.description}</small>}</span>
        </label>)}
      </div> : <p className={styles.error} role="alert">{error || 'İzin isteği yükleniyor…'}</p>}

      {request && <>
        <p className={styles.privacy}>İzin vermediğin bilgiler paylaşılmaz. Bu erişimi daha sonra Duckie ayarlarından veya bağlı uygulamadan iptal edebilirsin.</p>
        {error && <p className={styles.error} role="alert">{error}</p>}
        <div className={styles.actions}>
          <button type="button" className={styles.deny} disabled={busy} onClick={() => finish('deny')}>Reddet</button>
          <button type="button" className={styles.allow} disabled={busy || selectedScopes.length === 0} onClick={() => finish('allow')}>{busy ? 'İşleniyor…' : 'İzin ver'}</button>
        </div>
      </>}
    </section>
  </main>
}
