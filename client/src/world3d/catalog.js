// 3D karakter dolabı: sunucudaki server/src/economy.js ile aynı kimlikler.
// `look` alanı karakter modelinde parçanın nasıl çizileceğini tanımlar.
export const WARDROBE_SLOTS = [
  { id: 'hat', label: 'Şapka' },
  { id: 'glasses', label: 'Gözlük' },
  { id: 'top', label: 'Üst' },
  { id: 'pants', label: 'Pantolon' },
  { id: 'shoes', label: 'Ayakkabı' },
]

export const WARDROBE_LOOKS = {
  'hat-none': { model: 'none' },
  'hat-cap-red': { model: 'cap', color: '#e5383b', accent: '#ffffff' },
  'hat-cap-blue': { model: 'cap', color: '#2f6fed', accent: '#ffd75e' },
  'hat-beanie': { model: 'beanie', color: '#ff8fab', accent: '#ffffff' },
  'hat-top': { model: 'tophat', color: '#1d1d24', accent: '#c1121f' },
  'hat-cowboy': { model: 'cowboy', color: '#a0673a', accent: '#5e3a1c' },
  'hat-crown': { model: 'crown', color: '#ffcf33', accent: '#e63946' },
  'hat-party': { model: 'party', color: '#7b2ff7', accent: '#ffd60a' },
  'hat-chef': { model: 'chef', color: '#ffffff', accent: '#e9ecef' },
  'hat-fisher': { model: 'bucket', color: '#6c8f3e', accent: '#4a6627' },
  'glasses-none': { model: 'none' },
  'glasses-round': { model: 'round', color: '#2b2d42' },
  'glasses-sun': { model: 'sun', color: '#111111', accent: '#f5c518' },
  'glasses-heart': { model: 'heart', color: '#ff2e63' },
  'glasses-pixel': { model: 'pixel', color: '#0a0a0a' },
  'glasses-3d': { model: 'threed', color: '#ffffff', accent: '#e63946', accent2: '#2196f3' },
  'top-tee-white': { model: 'tee', color: '#f4f4f6', accent: '#d9d9e3' },
  'top-tee-yellow': { model: 'tee', color: '#ffd23f', accent: '#f4a259' },
  'top-hoodie-purple': { model: 'hoodie', color: '#7b4dd8', accent: '#5a33a8' },
  'top-hoodie-green': { model: 'hoodie', color: '#3fae6b', accent: '#2c7a4b' },
  'top-jacket-leather': { model: 'jacket', color: '#2a2320', accent: '#c0c0c0' },
  'top-tux': { model: 'tux', color: '#16161d', accent: '#ffffff' },
  'top-hawaii': { model: 'hawaii', color: '#ff7b54', accent: '#ffd23f' },
  'top-jersey': { model: 'jersey', color: '#1f6feb', accent: '#ffffff' },
  'pants-jeans': { model: 'long', color: '#3b5b92' },
  'pants-black': { model: 'long', color: '#22232a' },
  'pants-shorts': { model: 'short', color: '#c7a36a' },
  'pants-cargo': { model: 'cargo', color: '#6b7046' },
  'pants-plaid': { model: 'long', color: '#a4161a', accent: '#1d1d1d' },
  'pants-gold': { model: 'long', color: '#e0b322', shiny: true },
  'shoes-sneakers': { model: 'sneaker', color: '#f8f9fa', accent: '#ef476f' },
  'shoes-boots': { model: 'boot', color: '#6f4e37' },
  'shoes-red': { model: 'sneaker', color: '#e63946', accent: '#ffffff' },
  'shoes-slippers': { model: 'slipper', color: '#ffd23f', accent: '#f77f00' },
  'shoes-gold': { model: 'sneaker', color: '#e0b322', accent: '#fff3b0', shiny: true },
}

export const DEFAULT_OUTFIT = {
  bodyColor: '#ffd75e',
  equipped: { hat: 'hat-none', glasses: 'glasses-none', top: 'top-tee-white', pants: 'pants-jeans', shoes: 'shoes-sneakers' },
}

export const EMOTES = [
  { id: 'wave', label: 'Selam', icon: 'wave' },
  { id: 'smoke', label: 'Sigara', icon: 'smoke' },
  { id: 'dance', label: 'Dans', icon: 'dance' },
  { id: 'clap', label: 'Alkış', icon: 'clap' },
  { id: 'laugh', label: 'Gülme', icon: 'laugh' },
  { id: 'point', label: 'İşaret', icon: 'point' },
  { id: 'sit', label: 'Otur', icon: 'sit' },
  { id: 'facepalm', label: 'Of ya', icon: 'facepalm' },
  { id: 'cheer', label: 'Yaşasın', icon: 'cheer' },
  { id: 'shrug', label: 'Bilmem', icon: 'shrug' },
  { id: 'thumbs', label: 'Süper', icon: 'thumbs' },
  { id: 'flex', label: 'Kas', icon: 'flex' },
]

export const ITEM_LABELS = {
  popcorn: 'Patlamış mısır', soda: 'Gazoz', cushion: 'Minder', ball: 'Top', candy: 'Şeker', log: 'Kütük',
  marshmallow: 'Marshmallow', lantern: 'Fener', guitar: 'Gitar', shell: 'Deniz kabuğu', lifebuoy: 'Can simidi',
  rope: 'Halat', crate: 'Kasa', rod: 'Olta', bucket: 'Kova', bait: 'Yem', fish: 'Balık',
}

export const WORLD_MAP_LIST = [
  { id: 'cinema', name: 'Sinema Salonu', description: 'Dev perdede ses kanalındaki yayınları birlikte izleyin.', icon: 'cinema' },
  { id: 'camp', name: 'Kamp Adası', description: 'Kamp ateşi, çadırlar ve kumsal.', icon: 'camp' },
  { id: 'boat', name: 'Tekne Turu', description: 'Körfezde dolaşan teknede takılın.', icon: 'boat' },
  { id: 'fishing', name: 'Balık Tutma', description: 'İskelede olta atıp balık yakalayın.', icon: 'fishing' },
]
