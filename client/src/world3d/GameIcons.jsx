// 3D sohbet ve Duckie arayüzü için çizgi ikonlar (emoji yerine).
// Hepsi 24x24 görünüm kutusunda, currentColor ile renklenir.
const P = {
  // Arayüz
  cube: <><path d="M12 2.8 20.5 7.5v9L12 21.2 3.5 16.5v-9z" /><path d="M3.8 7.6 12 12.2l8.2-4.6M12 12.2v8.8" /></>,
  screen: <><rect x="2.5" y="4" width="19" height="12.5" rx="2" /><path d="M8.5 20.5h7M12 16.5v4" /></>,
  alert: <><path d="M12 3 2.5 20h19z" /><path d="M12 9.5v5M12 17.4v.1" /></>,
  wait: <><circle cx="12" cy="12" r="8.5" /><path d="M12 7.5V12l3 2" /></>,
  check: <path d="m5 12.5 4.5 4.5L19 7.5" />,
  close: <path d="M6 6l12 12M18 6 6 18" />,
  question: <><circle cx="12" cy="12" r="8.5" /><path d="M9.6 9.4a2.5 2.5 0 1 1 3.4 2.4c-.7.3-1 .8-1 1.6v.6M12 16.8v.1" /></>,
  coin: <><circle cx="12" cy="12" r="8.5" /><path d="M10 8.5h2.6a2.4 2.4 0 0 1 0 4.8H10zM10 13.3h3a2.4 2.4 0 0 1 0 4.7" transform="translate(0 -1.4)" /></>,
  // Haritalar
  cinema: <><rect x="3" y="8" width="18" height="12" rx="1.5" /><path d="m3 8 2.5-4.5 3.3 1.2L6.4 8M9.6 8l2.4-4 3.3 1.2L13 8M16.2 8l2.3-3.6 2.5 1" /></>,
  camp: <><path d="M3 20 12 4l9 16z" /><path d="M12 4v16M9 20l3-5 3 5" /></>,
  boat: <><path d="M3.5 15.5h17l-2.5 4.5H6z" /><path d="M11.5 3v12.5M11.5 4 18 13h-6.5M11.5 6.5 6.5 13h5" /></>,
  fishing: <><path d="M5 21V5.5A2.5 2.5 0 0 1 9.5 4L19 9" /><path d="M19 9v6.5a2 2 0 1 1-2.6-1.9" /></>,
  // İfadeler
  wave: <><path d="M8 13V6.5a1.5 1.5 0 0 1 3 0V12M11 11.5V5a1.5 1.5 0 0 1 3 0v6.5M14 11.5V6.5a1.5 1.5 0 0 1 3 0V14a7 7 0 0 1-12.4 4.4L3 15.6a1.6 1.6 0 0 1 2.6-1.8L8 16" /><path d="M19.5 3.5c1 .6 1.6 1.6 1.8 2.8M3.2 7.5c.2-1.2.8-2.2 1.8-2.8" /></>,
  smoke: <><rect x="2.5" y="13.5" width="15" height="3.5" rx="1" /><path d="M14 13.5V17M20 13.5V17M20 10.5c0-1.6-1.6-1.6-1.6-3.2S20 5.6 20 4M17 10.5c0-1.2-1.2-1.4-1.2-2.6" /></>,
  dance: <><circle cx="13" cy="4" r="2" /><path d="m7 9.5 4-1.5 3 1 4-3M11 8l1.2 6-4.2 3.5M12.2 14l3.8 2.5 1 4.5M8 17.5 6 21" /></>,
  clap: <><path d="M7.5 12.5 12 8a1.4 1.4 0 0 1 2 2l-2.6 2.6M11 10.8l3.4-3.4a1.4 1.4 0 0 1 2 2L13 12.8M13 12.8l2.2-2.2a1.4 1.4 0 0 1 2 2L12.5 17.3a5 5 0 0 1-7-7l2.5-2.5a1.4 1.4 0 0 1 2 2" /><path d="M15.5 3.5l.5-1.8M18.5 5l1.6-1M19.6 8.2l1.8.1" /></>,
  laugh: <><circle cx="12" cy="12" r="8.5" /><path d="M7.5 13.5h9a4.5 4.5 0 0 1-9 0zM8 9.5l1.6-1 1.4 1M13 9.5l1.4-1 1.6 1" /></>,
  point: <><path d="M3 12h11.5a1.5 1.5 0 0 0 0-3H9.5" /><path d="M9.5 9 11 6.5a1.4 1.4 0 0 0-2.4-1.4L5.2 10.5A4 4 0 0 0 5 14.6l1.2 2.2A4 4 0 0 0 9.8 19h4.7a1.5 1.5 0 0 0 0-3M14.5 16h1a1.5 1.5 0 0 0 0-3h-1M15.5 13a1.5 1.5 0 0 0 0-3" /></>,
  sit: <><path d="M6 3v9h11v8M6 12v8M6 7.5h9" /><path d="M14 12V7.5" /></>,
  facepalm: <><circle cx="10" cy="11" r="7.5" /><path d="M7 14.5c1.4.8 3.2.8 4.6 0M12.5 5.5l5.5 3.6a1.6 1.6 0 0 1 .4 2.2l-3.6 5.2" /></>,
  cheer: <><path d="M5 10.5 3.5 4.5M8.5 9.5 8 3.5M15.5 9.5l.5-6M19 10.5l1.5-6" /><path d="M4.5 10.5c0 4 2 6.5 4 7.5v3M19.5 10.5c0 4-2 6.5-4 7.5v3M8.5 13.5h7" /></>,
  shrug: <><circle cx="12" cy="7" r="3" /><path d="M2.5 9.5 6 12.5l3-1.5h6l3 1.5 3.5-3M9 11v9.5M15 11v9.5" /></>,
  thumbs: <><path d="M7.5 10.5v10H4a1 1 0 0 1-1-1v-8a1 1 0 0 1 1-1zM7.5 10.5 11 3.5a2.2 2.2 0 0 1 2.4 2.6l-.7 3.4h5.8a2 2 0 0 1 2 2.4l-1.3 6.5a2 2 0 0 1-2 1.6H7.5" /></>,
  flex: <><path d="M4 18.5c2-6 3.5-10 6.5-13 1.4-1.4 3.4-.4 3 1.6L13 9.5" /><path d="M13 9.5c3-1.2 6.4 0 7 3.5.7 4.2-3.2 7-7.5 6.5L4 18.5" /></>,
  // Eşyalar
  popcorn: <><path d="M5.5 9.5h13L17 21H7z" /><path d="M9.5 9.5 10 21M14.5 9.5 14 21M5.5 9.5a2.2 2.2 0 0 1 1.7-3.6 2.6 2.6 0 0 1 4.6-1.6 2.6 2.6 0 0 1 4.4.4 2.3 2.3 0 0 1 2.3 4.8" /></>,
  soda: <><path d="M6 8h12l-1.4 13H7.4z" /><path d="M5 8h14M12 8l1.5-5.5h3M7 13.5h10" /></>,
  cushion: <><path d="M4 7c3 1 13 1 16 0-1 3.5-1 6.5 0 10-3-1-13-1-16 0 1-3.5 1-6.5 0-10z" /><path d="M9 12h6" /></>,
  ball: <><circle cx="12" cy="12" r="8.5" /><path d="m12 7.5 4 2.9-1.5 4.7h-5L8 10.4zM12 3.5v4M16 10.4l4.2-1.4M14.5 15.1l2.4 3.6M9.5 15.1l-2.4 3.6M8 10.4 3.8 9" /></>,
  candy: <><circle cx="12" cy="12" r="4" /><path d="M8.6 9.8 3.5 7.5v9l5.1-2.3M15.4 9.8l5.1-2.3v9l-5.1-2.3" /></>,
  log: <><ellipse cx="17" cy="12" rx="3.5" ry="5" /><path d="M17 7H6.5C4.6 7 3 9.2 3 12s1.6 5 3.5 5H17M17 10.5v3" /></>,
  marshmallow: <><path d="M3 21 15 9" /><rect x="13" y="4" width="7" height="6" rx="2" transform="rotate(45 16.5 7)" /></>,
  lantern: <><path d="M9 3.5h6M12 3.5V6M7.5 8a4.5 4.5 0 0 1 9 0v8a4.5 4.5 0 0 1-9 0z" /><path d="M7.5 9.5h9M7.5 14.5h9M10 20.5v1h4v-1" /></>,
  guitar: <><path d="m13.5 10.5 7-7M18.5 3.5l2 2" /><path d="M13.5 10.5c-1.6-1.6-4-1.4-5.2.4-.6.9-1.8 1.2-2.8 1.5a3.5 3.5 0 0 0-1.6 5.8l1.4 1.4a3.5 3.5 0 0 0 5.8-1.6c.3-1 .6-2.2 1.5-2.8 1.8-1.2 2-3.6.4-5.2z" /><circle cx="10" cy="14" r="1.3" /></>,
  shell: <><path d="M12 20.5C5 20.5 3 14 4.5 9.5 6 5 9 3.5 12 3.5s6 1.5 7.5 6c1.5 4.5-.5 11-7.5 11z" /><path d="M12 20.5V7M12 20.5l-4.5-11M12 20.5l4.5-11" /></>,
  lifebuoy: <><circle cx="12" cy="12" r="8.5" /><circle cx="12" cy="12" r="3.8" /><path d="m6 6 3.3 3.3M18 6l-3.3 3.3M6 18l3.3-3.3M18 18l-3.3-3.3" /></>,
  rope: <><path d="M5 18c-2-3 0-7 3.5-7S14 15 17.5 13s1.5-7-2-7-6.5 4-6.5 8 3 6.5 6 6.5" /></>,
  crate: <><rect x="3.5" y="5.5" width="17" height="14" rx="1" /><path d="M3.5 10h17M3.5 15h17M8 5.5v14M16 5.5v14" /></>,
  rod: <><path d="M4 21 18 4M18 4v10" /><path d="M18 14a2 2 0 1 1-2 2" /><circle cx="7" cy="17.5" r="1.6" /></>,
  bucket: <><path d="M4.5 8.5h15L18 20.5H6z" /><path d="M4.5 8.5a7.5 5 0 0 1 15 0" /></>,
  bait: <><path d="M5 15c1.5-2.5 3-2.5 4.5 0s3 2.5 4.5 0 3-2.5 4.5 0" /><circle cx="19.5" cy="13.5" r="1.3" /></>,
  fish: <><path d="M3 12c3-5 10-6 14-1l4-3v8l-4-3c-4 5-11 4-14-1z" /><circle cx="7.5" cy="11.2" r=".8" /></>,
  generic: <><rect x="4" y="4" width="16" height="16" rx="4" /><path d="M9 12h6M12 9v6" /></>,
}

export default function GameIcon({ name, size = 20, strokeWidth = 1.8, className, title }) {
  const shape = P[name] || P.generic
  return <svg className={className} width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={strokeWidth} strokeLinecap="round" strokeLinejoin="round" aria-hidden={title ? undefined : 'true'} role={title ? 'img' : undefined}>{title && <title>{title}</title>}{shape}</svg>
}

export const hasGameIcon = name => Boolean(P[name])
