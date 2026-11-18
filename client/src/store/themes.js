export const THEMES = [
  { id: 'amethyst', label: 'Duckie Control', preview: 'linear-gradient(135deg,#554016,#16130d 60%,#0b0b0b)', app: '#11100d', deep: '#090909', sidebar: '#15130f', panel: '#1d1a14', raised: '#292318', hover: '#3a301b', field: '#0e0d0b', border: '#59492a', accent: '#eaa72d', bright: '#ffd674' },
  { id: 'violet-dusk', label: 'Mor Alacakaranlık', preview: 'linear-gradient(135deg,#372052,#161322 62%,#11101d)', app: '#171322', deep: '#100d19', sidebar: '#20172f', panel: '#2d2140', raised: '#3b2a54', hover: '#50386d', field: '#191426', border: '#503b6a', accent: '#bd83ff', bright: '#dcc0ff' },
  { id: 'plum', label: 'Erik', preview: 'linear-gradient(135deg,#40213d,#1c1422 62%,#16111b)', app: '#1b121d', deep: '#120d15', sidebar: '#241729', panel: '#32203a', raised: '#43294d', hover: '#573362', field: '#1b1421', border: '#583b62', accent: '#d17bed', bright: '#f0baff' },
  { id: 'indigo', label: 'Çivit', preview: 'linear-gradient(135deg,#232c56,#151421 62%,#12121c)', app: '#151521', deep: '#0f1019', sidebar: '#1c1c30', panel: '#252640', raised: '#303253', hover: '#40436c', field: '#151624', border: '#41456f', accent: '#8e9bff', bright: '#c2caff' },
  { id: 'berry', label: 'Böğürtlen', preview: 'linear-gradient(135deg,#4b2448,#1c1423 62%,#14111a)', app: '#1b121e', deep: '#110d17', sidebar: '#24172a', panel: '#33203c', raised: '#46294f', hover: '#5b3568', field: '#1b1421', border: '#60406d', accent: '#e47cce', bright: '#ffc1ed' },
  { id: 'aurora', label: 'Kutup Işığı', preview: 'linear-gradient(135deg,#153a48,#181528 58%,#10151b)', app: '#15161f', deep: '#101119', sidebar: '#1a202d', panel: '#222c3a', raised: '#2b3c4b', hover: '#37505c', field: '#151820', border: '#36515d', accent: '#71d4d0', bright: '#a9f5e6' },
  { id: 'ember', label: 'Kor', preview: 'linear-gradient(135deg,#4b2b40,#201624 58%,#17121b)', app: '#1b141b', deep: '#110d13', sidebar: '#251a27', panel: '#342231', raised: '#493040', hover: '#60404d', field: '#1b151c', border: '#624554', accent: '#f18aaf', bright: '#ffc2d0' },
  { id: 'cosmos', label: 'Kozmos', preview: 'linear-gradient(135deg,#243e65,#1b1933 56%,#10131e)', app: '#151523', deep: '#0e111b', sidebar: '#1b1c32', panel: '#252742', raised: '#303456', hover: '#414873', field: '#151624', border: '#414c78', accent: '#73bdff', bright: '#b0dbff' },
]

const CUSTOM_KEY = 'cord-custom-themes'
const CUSTOM_DEFAULTS = [
  { id: 'custom-a', label: 'Custom A', accent: '#8ce3dc', bright: '#d6f36a' },
  { id: 'custom-b', label: 'Custom B', accent: '#bd83ff', bright: '#ff9bdb' },
]
const USER_THEME_KEYS = ['app', 'deep', 'sidebar', 'panel', 'raised', 'hover', 'field', 'border', 'accent', 'bright']

function normalizeImportedThemes(themes) {
  if (!Array.isArray(themes)) return []
  const seen = new Set()
  return themes.slice(-120).flatMap(theme => {
    const id = String(theme?.id || '')
    const label = String(theme?.label || '').trim().slice(0, 32)
    if (!/^user-theme-[a-zA-Z0-9-]{1,56}$/.test(id) || !label || seen.has(id)) return []
    const colors = Object.fromEntries(USER_THEME_KEYS.map(key => [key, String(theme?.[key] || '').toLowerCase()]))
    if (USER_THEME_KEYS.some(key => !/^#[\da-f]{6}$/.test(colors[key]))) return []
    seen.add(id)
    return [{ id, label, ...colors, preview: `linear-gradient(135deg,${colors.accent},${colors.panel} 58%,${colors.deep})`, isPublic: theme.isPublic === true }]
  })
}

function createCustomTheme(slot, values = {}) {
  const base = CUSTOM_DEFAULTS.find(item => item.id === slot) || CUSTOM_DEFAULTS[0]
  const accent = values.accent || base.accent
  const bright = values.bright || base.bright
  const tint = (hex, amount, base = '#0c1018') => {
    const channels = color => [0, 2, 4].map(index => parseInt(color.slice(index + 1, index + 3), 16))
    const source = /^#[\da-f]{6}$/i.test(hex) ? channels(hex) : [0, 0, 0]
    const target = channels(base)
    return `#${source.map((channel, index) => Math.round(target[index] * (1 - amount) + channel * amount).toString(16).padStart(2, '0')).join('')}`
  }
  return {
    id: base.id, label: base.label, accent, bright,
    preview: `linear-gradient(135deg,${accent},${bright} 55%,#10131d)`,
    app: tint(accent, 0.12), deep: tint(bright, 0.1),
    sidebar: tint(accent, 0.17), panel: tint(bright, 0.2),
    raised: tint(accent, 0.28), hover: tint(bright, 0.38),
    field: tint(accent, 0.1), border: tint(bright, 0.48),
  }
}

export function getCustomThemes(accountId) {
  try {
    const scopedKey = `${CUSTOM_KEY}:${accountId || 'guest'}`
    const scoped = localStorage.getItem(scopedKey)
    const saved = JSON.parse(scoped ?? localStorage.getItem(CUSTOM_KEY) ?? '{}')
    return CUSTOM_DEFAULTS.map(slot => createCustomTheme(slot.id, saved[slot.id]))
  } catch {
    return CUSTOM_DEFAULTS.map(slot => createCustomTheme(slot.id))
  }
}

export function getCustomThemeValues(accountId) {
  try {
    const scopedKey = `${CUSTOM_KEY}:${accountId || 'guest'}`
    const saved = JSON.parse(localStorage.getItem(scopedKey) ?? localStorage.getItem(CUSTOM_KEY) ?? '{}')
    return {
      ...Object.fromEntries(CUSTOM_DEFAULTS.map(slot => {
      const value = saved?.[slot.id] || {}
      return [slot.id, {
        accent: /^#[\da-f]{6}$/i.test(value.accent || '') ? value.accent : slot.accent,
        bright: /^#[\da-f]{6}$/i.test(value.bright || '') ? value.bright : slot.bright,
      }]
      })),
      userThemes: normalizeImportedThemes(saved?.userThemes),
    }
  } catch {
    return { ...Object.fromEntries(CUSTOM_DEFAULTS.map(slot => [slot.id, { accent: slot.accent, bright: slot.bright }])), userThemes: [] }
  }
}

export function applyCustomThemeValues(values, accountId) {
  if (!values || typeof values !== 'object') return
  const key = `${CUSTOM_KEY}:${accountId || 'guest'}`
  let saved = {}
  try { saved = JSON.parse(localStorage.getItem(key) || '{}') } catch { saved = {} }
  const importedThemes = normalizeImportedThemes(values.userThemes)
  if (Array.isArray(values.userThemes)) saved.userThemes = importedThemes
  localStorage.setItem(key, JSON.stringify(saved))
  for (const slot of CUSTOM_DEFAULTS) {
    const value = values[slot.id]
    if (!value || !/^#[\da-f]{6}$/i.test(value.accent || '') || !/^#[\da-f]{6}$/i.test(value.bright || '')) continue
    saveCustomTheme(slot.id, value, accountId)
  }
}

export function saveCustomTheme(slot, values, accountId) {
  const key = `${CUSTOM_KEY}:${accountId || 'guest'}`
  const saved = JSON.parse(localStorage.getItem(key) || '{}')
  saved[slot] = { accent: values.accent, bright: values.bright }
  localStorage.setItem(key, JSON.stringify(saved))
  return createCustomTheme(slot, saved[slot])
}

export function getThemeCatalog(accountId) {
  let imported = []
  try {
    const scopedKey = `${CUSTOM_KEY}:${accountId || 'guest'}`
    const saved = JSON.parse(localStorage.getItem(scopedKey) ?? localStorage.getItem(CUSTOM_KEY) ?? '{}')
    imported = normalizeImportedThemes(saved?.userThemes)
  } catch { imported = [] }
  return [...THEMES, ...getCustomThemes(accountId), ...imported]
}

export function getThemeById(id, accountId) {
  return getThemeCatalog(accountId).find(theme => theme.id === id) || THEMES[0]
}

export function applyTheme(theme) {
  if (!theme || typeof document === 'undefined') return
  const root = document.documentElement
  const translucent = root.dataset.wallpaper === 'true'
  const surface = (color, opacity) => translucent ? `color-mix(in srgb,${color} ${opacity}%,transparent)` : color
  const variables = {
    '--app-bg': surface(theme.app, 38),
    '--app-bg-deep': surface(theme.deep, 42),
    '--sidebar-bg': surface(theme.sidebar, 48),
    '--panel-bg': surface(theme.panel, 48),
    '--panel-raised': surface(theme.raised, 58),
    '--panel-hover': translucent ? `color-mix(in srgb,${theme.hover} 48%,transparent)` : theme.hover,
    '--field-bg': surface(theme.field, 38),
    // İnce kenarlık zemine karışır; yalnızca vurgulu kenarlık temanın tam rengini taşır
    '--border-subtle': `color-mix(in srgb,${theme.border} 42%,${theme.panel})`,
    '--border-strong': theme.border,
    '--accent': theme.accent,
    '--accent-strong': theme.accent,
    '--accent-bright': theme.bright,
    '--accent-soft': `${theme.accent}33`,
    '--accent-glow': `${theme.accent}66`,
    '--shell-gradient': translucent ? 'transparent' : theme.app,
  }
  Object.entries(variables).forEach(([name, value]) => root.style.setProperty(name, value))
}

export function saveTheme(themeId, accountId) {
  localStorage.setItem(`cord-theme:${accountId || 'guest'}`, themeId)
}

export function getSavedTheme(accountId) {
  try {
    const key = `cord-theme:${accountId || 'guest'}`
    let id = localStorage.getItem(key)
    if (!id && accountId) {
      id = localStorage.getItem('cord-theme')
      if (id) localStorage.setItem(key, id)
    }
    return getThemeById(id, accountId)
  } catch {
    return THEMES[0]
  }
}
