import { useEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import styles from './ProfileInterests.module.css'

const MOVIES = {
  invincible: 'Invincible',
  'iron-man': 'Iron Man',
  'moon-knight': 'Moon Knight',
  'spider-man': 'Spider-Man',
  uykucu: 'Uykucu',
  'fight-club': 'Fight Club',
  smile: 'Smile',
}

const ARTISTS = {
  uzi: 'UZI',
  blok3: 'Blok3',
  'lvbl-c5': 'LVBL C5',
  killoki: 'KILLOKI',
  wegh: 'Wegh',
  keskin: 'Keskin',
  rihenna: 'Rihenna',
  madonna: 'Madonna',
}

function makeItems(ids, catalog, kind) {
  if (!Array.isArray(ids)) return []
  return ids.filter(id => Object.hasOwn(catalog, id)).map(id => ({
    id,
    name: catalog[id],
    image: `/assets/interests/${kind}/${encodeURIComponent(id)}.png`,
  }))
}

export default function ProfileInterests({ choices }) {
  const movies = makeItems(choices?.movies, MOVIES, 'movies')
  const artists = makeItems(choices?.music, ARTISTS, 'artists')
  if (!movies.length && !artists.length) return null

  const groups = [
    { label: 'Filmler ve diziler', items: movies },
    { label: 'Sanatçılar', items: artists },
  ].filter(group => group.items.length)

  return <InterestsFlyout groups={groups} count={movies.length + artists.length} />
}

// Favoriler profil kartını uzatmaz: kartta bir düğme olarak durur, tıklanınca
// kartın yanında (dar ekranda altında) ayrı bir panelde açılır.
function InterestsFlyout({ groups, count }) {
  const buttonRef = useRef(null)
  const [open, setOpen] = useState(false)
  const [host, setHost] = useState(null)
  useEffect(() => { setHost(buttonRef.current?.closest('section') || null) }, [])
  useEffect(() => {
    if (!open) return undefined
    const onKey = event => { if (event.key === 'Escape') setOpen(false) }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [open])
  const panel = <aside className={styles.flyout} aria-label="Favori film ve sanatçılar" onClick={event => event.stopPropagation()}>
    <header className={styles.flyoutHeader}><div><small>FAVORİLER</small><strong>Film, dizi ve müzik</strong></div><button type="button" onClick={() => setOpen(false)} aria-label="Favorileri kapat">×</button></header>
    {groups.map(group => (
      <div className={styles.group} key={group.label}>
        <h3>{group.label}</h3>
        <div className={styles.items}>
          {group.items.map(item => (
            <figure className={styles.item} key={item.id} title={item.name}>
              <img src={item.image} alt="" loading="lazy" decoding="async" />
              <figcaption>{item.name}</figcaption>
            </figure>
          ))}
        </div>
      </div>
    ))}
  </aside>
  return <>
    <button ref={buttonRef} type="button" className={`${styles.toggle} ${open ? styles.toggleOpen : ''}`} aria-expanded={open} onClick={event => { event.stopPropagation(); setOpen(value => !value) }}>
      <span aria-hidden="true">♫</span><b>Favoriler</b><small>{count} seçim</small><i aria-hidden="true">›</i>
    </button>
    {open && (host ? createPortal(panel, host) : panel)}
  </>
}
