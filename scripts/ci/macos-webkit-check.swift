// CI denetimi: macOS WKWebView'da (Duckie macOS uygulamasının motoru) sesli görüşme API'leri çalışıyor mu.
// Sonuç GitHub iş notu (annotation) olarak yazılır; WebRTC teklifi oluşturulamazsa iş başarısız olur.
import Cocoa
import WebKit

final class Probe: NSObject, WKNavigationDelegate {
    func webView(_ webView: WKWebView, didFinish navigation: WKNavigation!) {
        let script = """
        const pc = new RTCPeerConnection(); pc.addTransceiver('audio'); const offer = await pc.createOffer(); pc.close();
        return [typeof RTCPeerConnection, typeof RTCRtpScriptTransform, typeof (navigator.mediaDevices && navigator.mediaDevices.getUserMedia), offer.sdp.includes('opus') ? 'opus' : 'no-opus'].join(',');
        """
        webView.callAsyncJavaScript(script, arguments: [:], in: nil, in: .page) { result in
            switch result {
            case .success(let value):
                let text = "\(value ?? "nil")"
                print("::warning title=macos-webkit::\(text)")
                exit(text.hasPrefix("function") && text.hasSuffix(",opus") ? 0 : 1)
            case .failure(let error):
                print("::warning title=macos-webkit::error \(error)")
                exit(1)
            }
        }
    }
}

let app = NSApplication.shared
let webView = WKWebView(frame: NSRect(x: 0, y: 0, width: 400, height: 300), configuration: WKWebViewConfiguration())
let probe = Probe()
webView.navigationDelegate = probe
webView.loadHTMLString("<html><body>Duckie</body></html>", baseURL: URL(string: "https://duckie.com.tr/"))
DispatchQueue.main.asyncAfter(deadline: .now() + 60) {
    print("::warning title=macos-webkit::timeout")
    exit(1)
}
app.run()
