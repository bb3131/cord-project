// DM aramaları için ses motorunun ikinci, bağımsız kopyası. Sunucu ses kanalı ve DM araması aynı anda sürebilsin
// diye motor ve uçtan uca medya şifreleme oturumu sorgulu import ile ayrı modül olarak yüklenir (Vite her sorguyu
// ayrı modül sayar). Yapılandırma (api, kullanıcı, medya oturumu) DmCallBar.jsx'te configureVoiceEngine ile verilir.
import * as dmMedia from '../../utils/e2ee/media.js?instance=dm'
import * as dmEngine from './voiceEngine.js?instance=dm'

export { dmMedia }
export default dmEngine

// Gerçek zamanlı ses olaylarının yönü: dm-call-* olayları ve DM arama odasının (voice:dm:<çift>) oda olayları
// DM motoruna, diğerleri sunucu ses motoruna gider.
export const isDmVoiceEvent = (event, data) => String(event).startsWith('dm-call-') || String(data?.channelId ?? '').startsWith('voice:dm:')
