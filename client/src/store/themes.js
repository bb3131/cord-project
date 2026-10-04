export const THEMES = [
  { id: 'amethyst', label: 'Ametist', preview: 'linear-gradient(135deg,#241a34,#17111f 60%,#10141f)', app: '#17111f', deep: '#110d18', sidebar: '#21172f', panel: '#2b203b', raised: '#38284e', hover: '#49335f', field: '#1b1426', border: '#4b3863', accent: '#a77cff', bright: '#c9adff' },
  { id: 'violet-dusk', label: 'Mor Alacakaranlık', preview: 'linear-gradient(135deg,#372052,#161322 62%,#11101d)', app: '#171322', deep: '#100d19', sidebar: '#20172f', panel: '#2d2140', raised: '#3b2a54', hover: '#50386d', field: '#191426', border: '#503b6a', accent: '#bd83ff', bright: '#dcc0ff' },
  { id: 'plum', label: 'Erik', preview: 'linear-gradient(135deg,#40213d,#1c1422 62%,#16111b)', app: '#1b121d', deep: '#120d15', sidebar: '#241729', panel: '#32203a', raised: '#43294d', hover: '#573362', field: '#1b1421', border: '#583b62', accent: '#d17bed', bright: '#f0baff' },
  { id: 'indigo', label: 'Çivit', preview: 'linear-gradient(135deg,#232c56,#151421 62%,#12121c)', app: '#151521', deep: '#0f1019', sidebar: '#1c1c30', panel: '#252640', raised: '#303253', hover: '#40436c', field: '#151624', border: '#41456f', accent: '#8e9bff', bright: '#c2caff' },
  { id: 'berry', label: 'Böğürtlen', preview: 'linear-gradient(135deg,#4b2448,#1c1423 62%,#14111a)', app: '#1b121e', deep: '#110d17', sidebar: '#24172a', panel: '#33203c', raised: '#46294f', hover: '#5b3568', field: '#1b1421', border: '#60406d', accent: '#e47cce', bright: '#ffc1ed' },
  { id: 'aurora', label: 'Kutup Işığı', preview: 'linear-gradient(135deg,#153a48,#181528 58%,#10151b)', app: '#15161f', deep: '#101119', sidebar: '#1a202d', panel: '#222c3a', raised: '#2b3c4b', hover: '#37505c', field: '#151820', border: '#36515d', accent: '#71d4d0', bright: '#a9f5e6' },
  { id: 'ember', label: 'Kor', preview: 'linear-gradient(135deg,#4b2b40,#201624 58%,#17121b)', app: '#1b141b', deep: '#110d13', sidebar: '#251a27', panel: '#342231', raised: '#493040', hover: '#60404d', field: '#1b151c', border: '#624554', accent: '#f18aaf', bright: '#ffc2d0' },
  { id: 'cosmos', label: 'Kozmos', preview: 'linear-gradient(135deg,#243e65,#1b1933 56%,#10131e)', app: '#151523', deep: '#0e111b', sidebar: '#1b1c32', panel: '#252742', raised: '#303456', hover: '#414873', field: '#151624', border: '#414c78', accent: '#73bdff', bright: '#b0dbff' },
]

export function applyTheme(theme) {
  if (!theme || typeof document === 'undefined') return
  const root = document.documentElement
  const variables = {
    '--app-bg': theme.app,
    '--app-bg-deep': theme.deep,
    '--sidebar-bg': theme.sidebar,
    '--panel-bg': theme.panel,
    '--panel-raised': theme.raised,
    '--panel-hover': theme.hover,
    '--field-bg': theme.field,
    '--border-subtle': theme.border,
    '--border-strong': theme.border,
    '--accent': theme.accent,
    '--accent-strong': theme.accent,
    '--accent-bright': theme.bright,
    '--accent-soft': `${theme.accent}33`,
    '--accent-glow': `${theme.accent}66`,
    '--shell-gradient': `linear-gradient(145deg,${theme.sidebar},${theme.app} 55%,${theme.deep})`,
  }
  Object.entries(variables).forEach(([name, value]) => root.style.setProperty(name, value))
}

export function getSavedTheme() {
  try {
    const id = localStorage.getItem('cord-theme')
    return THEMES.find(theme => theme.id === id) || THEMES[0]
  } catch {
    return THEMES[0]
  }
}