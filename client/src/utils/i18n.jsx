import { createContext, useContext, useEffect, useMemo, useState } from 'react'

const STORAGE_KEY = 'cord-language'
const BUILD_KEY = 'cord-last-build'

const tr = {
  'Gaming Hub': 'Oyun Merkezi', 'Focused Chat': 'Sohbete Odaklan',
  'Search realms, players, or games...': 'Sunucu, kişi veya oyun ara...',
  'SQUAD LOBBY ACTIVE': 'EKİP ODASI AKTİF', 'DUCKIE GAMING HUB': 'DUCKIE OYUN MERKEZİ',
  'is playing': 'oynuyor', 'Live Friends Activity': 'Arkadaşların Canlı Etkinliği',
  'View All': 'Tümünü Gör', 'No matching activity.': 'Eşleşen etkinlik yok.',
  'No live activity shared right now.': 'Şu anda paylaşılan canlı etkinlik yok.',
  'Only games and shared activities your friends are currently sharing appear here.': 'Arkadaşlarının paylaştığı oyun ve etkinlikler burada görünür.',
  'INTELLIGENCE & ROSTER': 'DURUM VE ARKADAŞLAR', 'Online': 'Çevrimiçi',
  'ACTIVE FRIENDS': 'ÇEVRİM İÇİ ARKADAŞLAR', 'No friends online.': 'Çevrimiçi arkadaş yok.',
  'Active Squad Lobby': 'Etkin Ekip Odası', 'No active voice room': 'Etkin ses odası yok',
  'Join Voice Room': 'Ses Odasına Katıl', 'Listening · ': 'Dinliyor · ', 'Playing ': 'Oynuyor: ',
  'Online & Ready': 'Çevrimiçi ve Hazır', 'Away': 'Uzakta', 'Do Not Disturb': 'Rahatsız Etmeyin',
  'Invisible': 'Görünmez', 'Direct Messages': 'Direkt Mesajlar', 'Squad Channels': 'Ekip Kanalları',
  'Voice Lounges': 'Ses Odaları', 'Effect Shop': 'Efekt Mağazası', 'Customize your profile': 'Profilini özelleştir',
  'Profilini özelleştir': 'Profilini özelleştir', 'No direct messages yet.': 'Henüz direkt mesaj yok.',
  'No channels visited yet.': 'Henüz ziyaret edilen kanal yok.', 'Friends in voice rooms will appear here.': 'Ses odalarındaki arkadaşların burada görünür.',
  'Connected': 'Bağlı', 'Listening to': 'Dinliyor:', 'Playing': 'Oynuyor:', 'Active': 'Etkin',
  'Duckie activity': 'Duckie etkinliği', 'Message Friend': 'Mesaj Gönder', 'Launch Game': 'Oyunu Başlat',
  'Join voice room': 'Ses odasına katıl', 'No launch link': 'Başlatma bağlantısı yok',
  'Watch Stream': 'Yayını İzle', 'Music activity': 'Müzik etkinliği',
  'Duckie collection': 'Duckie koleksiyonu', 'Community events': 'Topluluk etkinlikleri',
  'Working on this area': 'Bu alan üzerinde çalışıyoruz',
  'Choose an effect, preview it, and apply it to your profile.': 'Bir efekt seç, önizle ve profiline uygula.',
  'Profile Effects': 'Profil Efektleri', 'Avatar Decorations': 'Avatar Süsleri', 'Nameplates': 'İsim Plakaları',
  'Use on profile': 'Profilde kullan', 'Decorate avatar': 'Avatarı süsle', 'Show on name': 'İsimde göster',
  'Applied': 'Uygulandı', 'Equipped': 'Takılı', 'In use': 'Kullanımda',
  'Your selection is being applied to your profile.': 'Seçimin profiline uygulanıyor.',
  'Previews play automatically; you can reduce motion in system settings.': 'Önizlemeler otomatik oynar; hareketi sistem ayarlarından azaltabilirsin.',
  'Close': 'Kapat', 'Search': 'Ara', 'Settings': 'Ayarlar', 'Log Out': 'Çıkış Yap',
  'Create Account': 'Hesap Oluştur', 'Welcome back': 'Tekrar hoş geldin',
  'Email': 'E-posta', 'Password': 'Şifre', 'Username': 'Kullanıcı adı', 'Display name': 'Görünen ad',
  'Save Changes': 'Değişiklikleri Kaydet', 'Cancel': 'İptal', 'Create': 'Oluştur',
  'İngilizce': 'English',
  'Your gaming squad, all in one place.': 'Oyun ekibin, tek bir yerde.', 'Join': 'Katıl', 'or launch the game on your device.': 'veya oyunu cihazında başlat.',
  'See what your friends are playing, jump into a conversation, and join their voice rooms.': 'Arkadaşlarının hangi oyunları oynadığını gör, sohbete katıl ve ses odalarına bağlan.',
  'Invite Friend': 'Arkadaş Davet Et', 'Status:': 'Durum:', 'Start a conversation with': 'Sohbet başlat:',
  'Send a message to': 'Şu kişiye mesaj gönder:', 'Add a friend to start a focused chat.': 'Odaklı sohbete başlamak için bir arkadaş ekle.',
  'Shared activity': 'Paylaşılan etkinlik',
  'ABOUT': 'HAKKINDA', 'No profile information yet.': 'Henüz profil bilgisi yok.', 'DUCKIE MEMBER SINCE': 'DUCKIE ÜYELİK TARİHİ',
  'Member': 'Üye', 'View Full Profile': 'Profili Görüntüle', '▶ Launch Game': '▶ Oyunu Başlat',
  '◉ Watch Stream': '◉ Yayını İzle',
  'Activity artwork': 'Etkinlik görseli',
  'Appearance': 'Görünüm', 'Themes': 'Temalar', 'Choose a color palette; it applies across the interface instantly.': 'Bir renk geçişi seç; seçim tüm arayüze anında uygulanır.', 'Free': 'Ücretsiz', 'Custom palettes': 'Özel renk paletleri', 'Create and save two color combinations on this device.': 'İki ayrı renk kombinasyonunu kendin oluştur ve cihazında sakla.', 'Custom': 'Özel', 'Accent color': 'Vurgu rengi', 'Secondary color': 'İkinci renk', 'Apply palette': 'Paleti Uygula', 'Selected': 'Seçili',
  'Glass System': 'Cam Arayüz', 'Custom A': 'Özel A', 'Custom B': 'Özel B',
}

const en = {
  'Oyun Merkezi': 'Gaming Hub', 'Sohbete Odaklan': 'Focused Chat',
  'Sunucu, kişi veya oyun ara...': 'Search realms, players, or games...',
  'EKİP ODASI AKTİF': 'SQUAD LOBBY ACTIVE', 'DUCKIE OYUN MERKEZİ': 'DUCKIE GAMING HUB',
  'oynuyor': 'is playing', 'Arkadaşların Canlı Etkinliği': 'Live Friends Activity',
  'Tümünü Gör': 'View All', 'Eşleşen etkinlik yok.': 'No matching activity.',
  'Şu anda paylaşılan canlı etkinlik yok.': 'No live activity shared right now.',
  'Arkadaşlarının paylaştığı oyun ve etkinlikler burada görünür.': 'Only games and shared activities your friends are currently sharing appear here.',
  'DURUM VE ARKADAŞLAR': 'INTELLIGENCE & ROSTER', 'Çevrimiçi': 'Online',
  'ÇEVRİM İÇİ ARKADAŞLAR': 'ACTIVE FRIENDS', 'Çevrimiçi arkadaş yok.': 'No friends online.',
  'Etkin Ekip Odası': 'Active Squad Lobby', 'Etkin ses odası yok': 'No active voice room',
  'Ses Odasına Katıl': 'Join Voice Room', 'Dinliyor · ': 'Listening · ', 'Oynuyor: ': 'Playing ',
  'Çevrimiçi ve Hazır': 'Online & Ready', 'Uzakta': 'Away', 'Rahatsız Etmeyin': 'Do Not Disturb',
  'Görünmez': 'Invisible', 'Direkt Mesajlar': 'Direct Messages', 'Ekip Kanalları': 'Squad Channels',
  'Ses Odaları': 'Voice Lounges', 'Efekt Mağazası': 'Effect Shop', 'Profilini özelleştir': 'Customize your profile',
  'Henüz direkt mesaj yok.': 'No direct messages yet.', 'Henüz ziyaret edilen kanal yok.': 'No channels visited yet.',
  'Ses odalarındaki arkadaşların burada görünür.': 'Friends in voice rooms will appear here.',
  'Bağlı': 'Connected', 'Dinliyor:': 'Listening to', 'Oynuyor': 'Playing', 'Etkin': 'Active',
  'Duckie etkinliği': 'Duckie activity', 'Mesaj Gönder': 'Message Friend', 'Oyunu Başlat': 'Launch Game',
  'Ses odasına katıl': 'Join voice room', 'Başlatma bağlantısı yok': 'No launch link',
  'Yayını İzle': 'Watch Stream', 'Müzik etkinliği': 'Music activity',
  'Bu alan üzerinde çalışıyoruz': 'Working on this area',
  'Bir efekt seç, önizle ve profiline uygula.': 'Choose an effect, preview it, and apply it to your profile.',
  'Profil Efektleri': 'Profile Effects', 'Avatar Süsleri': 'Avatar Decorations', 'İsim Plakaları': 'Nameplates',
  'Profilde kullan': 'Use on profile', 'Avatarı süsle': 'Decorate avatar', 'İsimde göster': 'Show on name',
  'Uygulandı': 'Applied', 'Takılı': 'Equipped', 'Kullanımda': 'In use',
  'Seçimin profiline uygulanıyor.': 'Your selection is being applied to your profile.',
  'Önizlemeler otomatik oynar; hareketi sistem ayarlarından azaltabilirsin.': 'Previews play automatically; you can reduce motion in system settings.',
  'Kapat': 'Close', 'Ara': 'Search', 'Ayarlar': 'Settings', 'Çıkış Yap': 'Log Out',
  'Hesap Oluştur': 'Create Account', 'Tekrar hoş geldin': 'Welcome back',
  'E-posta': 'Email', 'Şifre': 'Password', 'Kullanıcı adı': 'Username', 'Görünen ad': 'Display name',
  'Değişiklikleri Kaydet': 'Save Changes', 'İptal': 'Cancel', 'Oluştur': 'Create',
  'Dil': 'Language', 'Uygulamanın arayüz dilini seç.': 'Choose the interface language for the app.', 'Uygulama dili': 'App language', 'Türkçe': 'Turkish', 'İngilizce': 'English',
  'Oyun ekibin, tek bir yerde.': 'Your gaming squad, all in one place.', 'Katıl': 'Join', 'veya oyunu cihazında başlat.': 'or launch the game on your device.',
  'Arkadaşlarının hangi oyunları oynadığını gör, sohbete katıl ve ses odalarına bağlan.': 'See what your friends are playing, jump into a conversation, and join their voice rooms.',
  'Arkadaş Davet Et': 'Invite Friend', 'Durum:': 'Status:', 'Sohbet başlat:': 'Start a conversation with',
  'Şu kişiye mesaj gönder:': 'Send a message to', 'Odaklı sohbete başlamak için bir arkadaş ekle.': 'Add a friend to start a focused chat.',
  'Sunucu, kişi veya oyun ara': 'Search servers, people, or games', 'Direkt mesaj yaz': 'Write a direct message', 'Mesaj gönder': 'Send message',
  'Paylaşılan etkinlik': 'Shared activity', 'En çok kullanılan kanallar': 'Frequent channels',
  'HAKKINDA': 'ABOUT', 'Henüz profil bilgisi yok.': 'No profile information yet.', 'DUCKIE ÜYELİK TARİHİ': 'DUCKIE MEMBER SINCE',
  'Üye': 'Member', 'Profili Görüntüle': 'View Full Profile', '▶ Oyunu Başlat': '▶ Launch Game',
  '◉ Yayını İzle': '◉ Watch Stream',
  'Sık Kullanılan Kanallar': 'Frequent Channels',
  'Duckie koleksiyonu': 'Duckie collection', 'Topluluk etkinlikleri': 'Community events',
  'ANİMASYONLU KOZMETİKLER': 'ANIMATED COSMETICS', 'Efekt kategorileri': 'Effect categories',
  'CANLI YAYIN': 'LIVE STREAM', 'Etkinlik görseli': 'Activity artwork',
  'Görünüm': 'Appearance', 'Temalar': 'Themes', 'Bir renk geçişi seç; seçim tüm arayüze anında uygulanır.': 'Choose a color palette; it applies across the interface instantly.', 'Ücretsiz': 'Free', 'Custom paletler': 'Custom palettes', 'İki ayrı renk kombinasyonunu kendin oluştur ve cihazında sakla.': 'Create and save two color combinations on this device.', 'Özel': 'Custom', 'Vurgu rengi': 'Accent color', 'İkinci renk': 'Secondary color', 'Paleti Uygula': 'Apply palette', 'Seçili': 'Selected',
  'Cam Arayüz': 'Glass System', 'Mor Alacakaranlık': 'Violet Dusk', 'Erik': 'Plum', 'Çivit': 'Indigo', 'Böğürtlen': 'Berry', 'Kutup Işığı': 'Aurora', 'Kor': 'Ember', 'Kozmos': 'Cosmos', 'Özel A': 'Custom A', 'Özel B': 'Custom B',
}

const catalogs = { tr, en }
const LanguageContext = createContext(null)

export function I18nProvider({ children }) {
  const [language, setLanguageState] = useState(() => catalogs[localStorage.getItem(STORAGE_KEY)] ? localStorage.getItem(STORAGE_KEY) : 'tr')
  const [transition, setTransition] = useState(() => {
    const priorBuild = localStorage.getItem(BUILD_KEY)
    localStorage.setItem(BUILD_KEY, __APP_BUILD_ID__)
    return priorBuild && priorBuild !== __APP_BUILD_ID__ ? 'update' : ''
  })
  useEffect(() => {
    if (!transition) return undefined
    const timeout = window.setTimeout(() => setTransition(''), transition === 'update' ? 1100 : 700)
    return () => window.clearTimeout(timeout)
  }, [transition])
  useEffect(() => {
    const sync = event => { if (event.key === STORAGE_KEY) { setTransition('language'); setLanguageState(event.newValue || 'tr'); window.setTimeout(() => setTransition(''), 700) } }
    window.addEventListener('storage', sync)
    return () => window.removeEventListener('storage', sync)
  }, [])
  useEffect(() => {
    const onUpdate = () => { setTransition('update'); window.setTimeout(() => setTransition(''), 900) }
    if (import.meta.hot) {
      import.meta.hot.on('vite:beforeUpdate', onUpdate)
      return () => import.meta.hot.off('vite:beforeUpdate', onUpdate)
    }
    return undefined
  }, [])
  const value = useMemo(() => ({
    language,
    setLanguage(next) {
      const safe = catalogs[next] ? next : 'tr'
      if (safe === language) return
      setTransition('language')
      localStorage.setItem(STORAGE_KEY, safe)
      setLanguageState(safe)
      window.setTimeout(() => setTransition(''), 700)
    },
    t(value) {
      const catalog = catalogs[language]
      if (catalog[value] !== undefined) return catalog[value]
      if (language === 'tr') {
        const invite = value.match(/^Join (.+) or launch the game on your device\.$/)
        if (invite) return `${invite[1]} ile oyuna katıl veya oyunu cihazında başlat.`
        if (value.startsWith('Listening · ')) return `Dinliyor · ${value.slice('Listening · '.length)}`
        if (value.startsWith('Playing ')) return `Oynuyor: ${value.slice('Playing '.length)}`
        const online = value.match(/^(\d+) Online$/)
        if (online) return `${online[1]} Çevrimiçi`
      } else {
        const invite = value.match(/^(.+) ile oyuna katıl veya oyunu cihazında başlat\.$/)
        if (invite) return `Join ${invite[1]} or launch the game on your device.`
        if (value.startsWith('Dinliyor · ')) return `Listening · ${value.slice('Dinliyor · '.length)}`
        if (value.startsWith('Oynuyor: ')) return `Playing ${value.slice('Oynuyor: '.length)}`
        const online = value.match(/^(\d+) Çevrimiçi$/)
        if (online) return `${online[1]} Online`
      }
      return value
    },
  }), [language])
  useEffect(() => { document.documentElement.lang = language }, [language])
  return <LanguageContext.Provider value={value}>{children}{transition && <div className="app-transition" role="status" aria-live="polite"><img src="/assets/duckie-loading.gif" alt="" /><strong>{language === 'tr' ? (transition === 'update' ? 'Duckie güncelleniyor' : 'Duckie hazırlanıyor') : (transition === 'update' ? 'Updating Duckie' : 'Preparing Duckie')}</strong><span>{language === 'tr' ? 'Yeni sürüm yükleniyor' : 'The latest version is loading'}</span><i /></div>}</LanguageContext.Provider>
}

export function useI18n() {
  return useContext(LanguageContext) || { language: 'tr', setLanguage() {}, t: value => value }
}
