export const PROFILE_THEMES = [
  { id: 'violet', label: 'Neon Menekşe', primary: '#cf3fc2', secondary: '#3212a7', accent: '#ff93ef', preview: 'linear-gradient(145deg,#cf3fc2,#3212a7)' },
  { id: 'ocean', label: 'Derin Okyanus', primary: '#1687b9', secondary: '#10275e', accent: '#77e7ff', preview: 'linear-gradient(145deg,#1687b9,#10275e)' },
  { id: 'ember', label: 'Kızıl Kor', primary: '#d64c3b', secondary: '#4c1024', accent: '#ffb080', preview: 'linear-gradient(145deg,#d64c3b,#4c1024)' },
  { id: 'aurora', label: 'Aurora', primary: '#1b9c89', secondary: '#17245f', accent: '#b3ffe0', preview: 'linear-gradient(145deg,#1b9c89,#17245f)' },
]

export const NAME_STYLES = [
  { id: 'classic', label: 'Klasik', fontFamily: 'Inter, sans-serif', fontWeight: 700 },
  { id: 'rounded', label: 'Yuvarlak', fontFamily: 'Trebuchet MS, sans-serif', fontWeight: 800, letterSpacing: '-.04em' },
  { id: 'bubble', label: 'Balon', fontFamily: 'Arial Rounded MT Bold, Trebuchet MS, sans-serif', fontWeight: 900, letterSpacing: '-.06em' },
  { id: 'heavy', label: 'Kalın', fontFamily: 'Impact, sans-serif', fontWeight: 700, letterSpacing: '.02em' },
  { id: 'serif', label: 'Serif', fontFamily: 'Georgia, serif', fontWeight: 700 },
  { id: 'display', label: 'Display', fontFamily: 'Arial Black, sans-serif', fontWeight: 900, letterSpacing: '-.06em' },
  { id: 'pixel', label: 'Piksel', fontFamily: 'monospace', fontWeight: 800, letterSpacing: '-.08em', textShadow: '1px 0 currentColor, -1px 0 currentColor' },
  { id: 'condensed', label: 'Dar', fontFamily: 'Impact, sans-serif', fontWeight: 700, letterSpacing: '.04em', transform: 'scaleX(.88)', transformOrigin: 'left' },
  { id: 'italic', label: 'İtalik', fontFamily: 'Georgia, serif', fontWeight: 700, fontStyle: 'italic' },
  { id: 'wide', label: 'Geniş', fontFamily: 'Trebuchet MS, sans-serif', fontWeight: 800, letterSpacing: '.08em' },
  { id: 'gothic', label: 'Gotik', fontFamily: 'Georgia, serif', fontWeight: 900, letterSpacing: '-.06em', textShadow: '0 1px currentColor' },
  { id: 'script', label: 'El yazısı', fontFamily: 'Brush Script MT, Segoe Script, cursive', fontWeight: 700, fontStyle: 'italic' },
  { id: 'mono', label: 'Mono', fontFamily: 'Consolas, monospace', fontWeight: 700, letterSpacing: '.02em' },
  { id: 'outline', label: 'Parlak', fontFamily: 'Arial Black, sans-serif', fontWeight: 900, textShadow: '0 0 8px currentColor' },
  { id: 'editorial', label: 'Editoryal', fontFamily: 'Palatino Linotype, Georgia, serif', fontWeight: 700, letterSpacing: '-.02em' },
  { id: 'comic', label: 'Çizgi Roman', fontFamily: 'Comic Sans MS, Trebuchet MS, sans-serif', fontWeight: 800, letterSpacing: '-.03em' },
]

export const NAME_EFFECTS = [
  { id: 'static', label: 'Sabit' }, { id: 'gradient', label: 'Gradyan' }, { id: 'neon', label: 'Neon' },
  { id: 'film', label: 'Çizgi Film' }, { id: 'pop', label: 'Pop' }, { id: 'candy', label: 'Şeker' }, { id: 'prism', label: 'Prizma' },
]

export const NAME_COLORS = ['#f2f3f5', '#f72585', '#20df78', '#1ba1e2', '#b829ef', '#e60049', '#ff392e', '#d0aa0a']

export function normalizeProfileTheme(value) {
  const fallback = PROFILE_THEMES[0]
  if (typeof value === 'string') return PROFILE_THEMES.find(theme => theme.id === value) || fallback
  if (!value || typeof value !== 'object') return fallback
  return {
    ...fallback,
    ...value,
    primary: value.primary || fallback.primary,
    secondary: value.secondary || fallback.secondary,
    accent: value.accent || fallback.accent,
  }
}

export function getNameStyle(id) {
  return NAME_STYLES.find(style => style.id === id) || NAME_STYLES[0]
}

export function nameStyleCss(style) {
  const { fontFamily, fontWeight, letterSpacing, textShadow, fontStyle, transform, transformOrigin } = style || NAME_STYLES[0]
  return { fontFamily, fontWeight, letterSpacing, textShadow, fontStyle, transform, transformOrigin }
}

export function nameEffectCss(effect = 'static', color = '#f2f3f5', secondary = '#bd83ff') {
  if (effect === 'gradient' || effect === 'candy' || effect === 'prism') {
    const end = effect === 'prism' ? '#29d3ff' : effect === 'candy' ? '#ff8bd2' : secondary
    return { color: 'transparent', backgroundImage: `linear-gradient(90deg,${color},${end})`, backgroundClip: 'text', WebkitBackgroundClip: 'text' }
  }
  if (effect === 'neon') return { color, textShadow: `0 0 5px ${color},0 0 13px ${color}` }
  if (effect === 'film') return { color, textShadow: `1px 1px 0 ${secondary},-1px -1px 0 ${color}` }
  if (effect === 'pop') return { color, textShadow: `2px 2px 0 ${secondary},0 3px 9px ${color}66` }
  return { color }
}
