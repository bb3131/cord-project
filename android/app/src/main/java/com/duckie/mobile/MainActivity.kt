package com.duckie.mobile

import android.Manifest
import android.annotation.SuppressLint
import android.app.Activity
import android.app.DownloadManager
import android.content.Context
import android.content.Intent
import android.content.pm.PackageManager
import android.graphics.Color
import android.graphics.Typeface
import android.graphics.drawable.GradientDrawable
import android.net.Uri
import android.os.Bundle
import android.os.Environment
import android.os.Handler
import android.os.Looper
import android.view.Gravity
import android.view.View
import android.view.ViewGroup
import android.view.WindowManager
import android.os.Build
import android.webkit.CookieManager
import android.webkit.JavascriptInterface
import android.webkit.PermissionRequest
import android.webkit.SslErrorHandler
import android.webkit.URLUtil
import android.webkit.ValueCallback
import android.webkit.WebChromeClient
import android.webkit.WebResourceError
import android.webkit.WebResourceRequest
import android.webkit.WebSettings
import android.webkit.WebView
import android.webkit.WebViewClient
import android.widget.Button
import android.widget.FrameLayout
import android.widget.ImageView
import android.widget.LinearLayout
import android.widget.ProgressBar
import android.widget.TextView
import android.widget.Toast
import androidx.core.content.ContextCompat
import androidx.core.splashscreen.SplashScreen.Companion.installSplashScreen
import androidx.core.view.ViewCompat
import androidx.core.view.WindowCompat
import androidx.core.view.WindowInsetsCompat

private const val DUCKIE_URL = "https://duckie.com.tr/"
private const val FILE_CHOOSER_REQUEST = 7301
private const val MEDIA_PERMISSION_REQUEST = 7302
private const val LOADING_TIMEOUT_MS = 30_000L
private const val NOTIFICATION_PERMISSION_REQUEST = 7303

class MainActivity : Activity() {
    private lateinit var root: FrameLayout
    private lateinit var webView: WebView
    private lateinit var splash: LinearLayout
    private lateinit var statusText: TextView
    private lateinit var progressBar: ProgressBar
    private lateinit var retryButton: Button

    private val handler = Handler(Looper.getMainLooper())
    private var loadingTimeout: Runnable? = null
    private var hasPageError = false
    private var fileChooserCallback: ValueCallback<Array<Uri>>? = null
    private var pendingMediaRequest: PermissionRequest? = null
    private var pendingMediaRuntimePermissions: Array<String> = emptyArray()
    private var customVideoView: View? = null
    private var customVideoCallback: WebChromeClient.CustomViewCallback? = null
    private var previousSystemUiVisibility = 0
    private var inCall = false

    override fun onCreate(savedInstanceState: Bundle?) {
        installSplashScreen()
        super.onCreate(savedInstanceState)

        window.statusBarColor = Color.rgb(11, 13, 20)
        window.navigationBarColor = Color.rgb(11, 13, 20)
        window.addFlags(WindowManager.LayoutParams.FLAG_DRAWS_SYSTEM_BAR_BACKGROUNDS)
        WindowCompat.setDecorFitsSystemWindows(window, false)

        root = FrameLayout(this).apply { setBackgroundColor(Color.rgb(11, 13, 20)) }
        ViewCompat.setOnApplyWindowInsetsListener(root) { view, insets ->
            val bars = insets.getInsets(WindowInsetsCompat.Type.systemBars())
            view.setPadding(bars.left, bars.top, bars.right, bars.bottom)
            WindowInsetsCompat.CONSUMED
        }

        webView = createWebView()
        root.addView(webView, FrameLayout.LayoutParams(
            ViewGroup.LayoutParams.MATCH_PARENT,
            ViewGroup.LayoutParams.MATCH_PARENT
        ))

        splash = createSplash()
        root.addView(splash, FrameLayout.LayoutParams(
            ViewGroup.LayoutParams.MATCH_PARENT,
            ViewGroup.LayoutParams.MATCH_PARENT
        ))
        ViewCompat.requestApplyInsets(root)
        setContentView(root)

        webView.loadUrl(DUCKIE_URL)
    }

    @SuppressLint("SetJavaScriptEnabled")
    private fun createWebView(): WebView = WebView(this).apply {
        setBackgroundColor(Color.rgb(14, 16, 23))
        settings.apply {
            javaScriptEnabled = true
            domStorageEnabled = true
            databaseEnabled = true
            // Versioned web bundles use immutable URLs; cache them, while the HTML stays no-store.
            cacheMode = WebSettings.LOAD_DEFAULT
            loadsImagesAutomatically = true
            mediaPlaybackRequiresUserGesture = false
            allowFileAccess = false
            allowContentAccess = true
            javaScriptCanOpenWindowsAutomatically = true
            setSupportMultipleWindows(false)
            userAgentString = "$userAgentString DuckieAndroid/${BuildConfig.VERSION_NAME}"
        }
        CookieManager.getInstance().setAcceptCookie(true)
        CookieManager.getInstance().setAcceptThirdPartyCookies(this, true)
        webViewClient = createSiteClient()
        webChromeClient = createChromeClient()
        // Site, ses kanalına veya DM aramasına girince/çıkınca bildirir (client/src/utils/voiceResume.js)
        addJavascriptInterface(object {
            @JavascriptInterface
            fun setInCall(active: Boolean) { handler.post { updateCall(active) } }
        }, "DuckieAndroid")
        setDownloadListener { url, userAgent, contentDisposition, mimeType, _ ->
            downloadFile(url, userAgent, contentDisposition, mimeType)
        }
    }

    private fun createSiteClient() = object : WebViewClient() {
        override fun shouldOverrideUrlLoading(view: WebView, request: WebResourceRequest): Boolean {
            val uri = request.url
            if (isTrustedDuckieUrl(uri)) return false
            openExternal(uri)
            return true
        }

        override fun onPageStarted(view: WebView, url: String?, favicon: android.graphics.Bitmap?) {
            super.onPageStarted(view, url, favicon)
            hasPageError = false
            showLoading("Duckie açılıyor…")
            startLoadingTimeout()
        }

        override fun onPageCommitVisible(view: WebView, url: String?) {
            super.onPageCommitVisible(view, url)
            if (!url.isNullOrBlank() && isTrustedDuckieUrl(Uri.parse(url))) {
                CookieManager.getInstance().flush()
            }
            finishLoadingIfHealthy()
        }

        override fun onPageFinished(view: WebView, url: String?) {
            super.onPageFinished(view, url)
            finishLoadingIfHealthy()
        }

        override fun onReceivedError(
            view: WebView,
            request: WebResourceRequest,
            error: WebResourceError
        ) {
            super.onReceivedError(view, request, error)
            if (request.isForMainFrame) showLoadError()
        }

        override fun onReceivedHttpError(
            view: WebView,
            request: WebResourceRequest,
            errorResponse: android.webkit.WebResourceResponse
        ) {
            super.onReceivedHttpError(view, request, errorResponse)
            if (request.isForMainFrame && errorResponse.statusCode >= 500) showLoadError()
        }

        override fun onReceivedSslError(view: WebView, errorHandler: SslErrorHandler, error: android.net.http.SslError) {
            errorHandler.cancel()
            showLoadError()
        }
    }

    private fun createChromeClient() = object : WebChromeClient() {
        override fun onProgressChanged(view: WebView, newProgress: Int) {
            if (splash.visibility == View.VISIBLE && !hasPageError) {
                statusText.text = when {
                    newProgress >= 80 -> "Son dokunuşlar yapılıyor…"
                    newProgress >= 35 -> "Duckie hazırlanıyor…"
                    else -> "Arkadaşlarınla bağlantı kuruluyor…"
                }
            }
        }

        override fun onPermissionRequest(request: PermissionRequest) {
            runOnUiThread { handleWebPermissionRequest(request) }
        }

        override fun onPermissionRequestCanceled(request: PermissionRequest) {
            if (pendingMediaRequest === request) {
                pendingMediaRequest = null
                pendingMediaRuntimePermissions = emptyArray()
            }
        }

        override fun onShowFileChooser(
            webView: WebView,
            filePathCallback: ValueCallback<Array<Uri>>,
            fileChooserParams: FileChooserParams
        ): Boolean {
            this@MainActivity.fileChooserCallback?.onReceiveValue(null)
            this@MainActivity.fileChooserCallback = filePathCallback
            return try {
                val intent = fileChooserParams.createIntent().apply {
                    addCategory(Intent.CATEGORY_OPENABLE)
                }
                startActivityForResult(intent, FILE_CHOOSER_REQUEST)
                true
            } catch (_: Exception) {
                this@MainActivity.fileChooserCallback = null
                filePathCallback.onReceiveValue(null)
                false
            }
        }

        override fun onShowCustomView(view: View, callback: CustomViewCallback) {
            if (customVideoView != null) {
                callback.onCustomViewHidden()
                return
            }
            customVideoView = view
            customVideoCallback = callback
            previousSystemUiVisibility = window.decorView.systemUiVisibility
            webView.visibility = View.GONE
            splash.visibility = View.GONE
            root.addView(view, FrameLayout.LayoutParams(
                ViewGroup.LayoutParams.MATCH_PARENT,
                ViewGroup.LayoutParams.MATCH_PARENT
            ))
            window.decorView.systemUiVisibility = (
                View.SYSTEM_UI_FLAG_FULLSCREEN or
                    View.SYSTEM_UI_FLAG_HIDE_NAVIGATION or
                    View.SYSTEM_UI_FLAG_IMMERSIVE_STICKY
                )
        }

        override fun onHideCustomView() {
            val video = customVideoView ?: return
            root.removeView(video)
            customVideoView = null
            webView.visibility = View.VISIBLE
            window.decorView.systemUiVisibility = previousSystemUiVisibility
            customVideoCallback?.onCustomViewHidden()
            customVideoCallback = null
        }
    }

    private fun createSplash(): LinearLayout {
        val wrapper = FrameLayout(this).apply {
            setBackgroundColor(Color.rgb(16, 18, 22))
        }
        val content = LinearLayout(this).apply {
            orientation = LinearLayout.VERTICAL
            gravity = Gravity.CENTER
            setPadding(dp(32), dp(20), dp(32), dp(44))
        }
        val logoTile = FrameLayout(this).apply {
            background = GradientDrawable().apply {
                cornerRadius = dp(15).toFloat()
                setColor(Color.rgb(26, 29, 35))
                setStroke(dp(1), Color.rgb(49, 53, 61))
            }
        }
        val logo = ImageView(this).apply {
            setImageResource(R.drawable.duckie_mark)
            scaleType = ImageView.ScaleType.FIT_CENTER
            setPadding(dp(9), dp(9), dp(9), dp(9))
        }
        logoTile.addView(logo, FrameLayout.LayoutParams(
            ViewGroup.LayoutParams.MATCH_PARENT,
            ViewGroup.LayoutParams.MATCH_PARENT
        ))
        content.addView(logoTile, LinearLayout.LayoutParams(dp(62), dp(62)).apply {
            bottomMargin = dp(17)
        })

        val name = TextView(this).apply {
            text = "Duckie"
            setTextColor(Color.rgb(246, 247, 255))
            textSize = 26f
            typeface = Typeface.create("sans-serif", Typeface.BOLD)
            gravity = Gravity.CENTER
            letterSpacing = 0.02f
        }
        content.addView(name)

        val badge = TextView(this).apply {
            text = "MOBİL"
            setTextColor(Color.rgb(163, 170, 184))
            textSize = 9f
            typeface = Typeface.create("sans-serif-medium", Typeface.BOLD)
            letterSpacing = 0.16f
            gravity = Gravity.CENTER
            background = GradientDrawable().apply {
                cornerRadius = dp(30).toFloat()
                setColor(Color.rgb(34, 37, 44))
                setStroke(dp(1), Color.rgb(56, 60, 69))
            }
            setPadding(dp(11), dp(5), dp(11), dp(5))
        }
        content.addView(badge, LinearLayout.LayoutParams(
            ViewGroup.LayoutParams.WRAP_CONTENT,
            ViewGroup.LayoutParams.WRAP_CONTENT
        ).apply { topMargin = dp(8) })

        statusText = TextView(this).apply {
            text = "Arkadaşlarınla bağlantı kuruluyor"
            setTextColor(Color.rgb(160, 164, 174))
            textSize = 12f
            gravity = Gravity.CENTER
        }
        content.addView(statusText, LinearLayout.LayoutParams(
            ViewGroup.LayoutParams.MATCH_PARENT,
            ViewGroup.LayoutParams.WRAP_CONTENT
        ).apply { topMargin = dp(11); bottomMargin = dp(18) })

        progressBar = ProgressBar(this, null, android.R.attr.progressBarStyleHorizontal).apply {
            isIndeterminate = true
            indeterminateTintList = android.content.res.ColorStateList.valueOf(Color.rgb(142, 151, 169))
            progressTintList = android.content.res.ColorStateList.valueOf(Color.rgb(142, 151, 169))
        }
        content.addView(progressBar, LinearLayout.LayoutParams(dp(184), dp(3)))

        retryButton = Button(this).apply {
            text = "Yeniden dene"
            isAllCaps = false
            setTextColor(Color.WHITE)
            textSize = 14f
            background = GradientDrawable().apply {
                cornerRadius = dp(12).toFloat()
                setColor(0xFF6678E8.toInt())
            }
            visibility = View.GONE
            setOnClickListener { loadDuckie() }
        }
        content.addView(retryButton, LinearLayout.LayoutParams(dp(158), dp(46)).apply {
            topMargin = dp(1)
        })

        val tagline = TextView(this).apply {
            text = "Arkadaşlarınla konuşmak için."
            setTextColor(Color.rgb(116, 121, 133))
            textSize = 10f
            gravity = Gravity.CENTER
        }
        val footer = FrameLayout.LayoutParams(
            ViewGroup.LayoutParams.MATCH_PARENT,
            ViewGroup.LayoutParams.WRAP_CONTENT,
            Gravity.BOTTOM
        ).apply { bottomMargin = dp(22); leftMargin = dp(20); rightMargin = dp(20) }
        wrapper.addView(content, FrameLayout.LayoutParams(
            ViewGroup.LayoutParams.MATCH_PARENT,
            ViewGroup.LayoutParams.MATCH_PARENT
        ))
        wrapper.addView(tagline, footer)

        return LinearLayout(this).apply {
            orientation = LinearLayout.VERTICAL
            addView(wrapper, LinearLayout.LayoutParams(
                ViewGroup.LayoutParams.MATCH_PARENT,
                ViewGroup.LayoutParams.MATCH_PARENT
            ))
        }
    }

    private fun handleWebPermissionRequest(request: PermissionRequest) {
        if (!isTrustedDuckieUrl(request.origin)) {
            request.deny()
            return
        }

        val allowedResources = request.resources.filter {
            it == PermissionRequest.RESOURCE_AUDIO_CAPTURE ||
                it == PermissionRequest.RESOURCE_VIDEO_CAPTURE
        }
        if (allowedResources.isEmpty()) {
            request.deny()
            return
        }

        val requiredPermissions = buildList {
            if (PermissionRequest.RESOURCE_AUDIO_CAPTURE in allowedResources) add(Manifest.permission.RECORD_AUDIO)
            if (PermissionRequest.RESOURCE_VIDEO_CAPTURE in allowedResources) add(Manifest.permission.CAMERA)
        }.toTypedArray()
        val missingPermissions = requiredPermissions.filter {
            ContextCompat.checkSelfPermission(this, it) != PackageManager.PERMISSION_GRANTED
        }.toTypedArray()

        if (missingPermissions.isEmpty()) {
            request.grant(allowedResources.toTypedArray())
            return
        }

        pendingMediaRequest?.deny()
        pendingMediaRequest = request
        pendingMediaRuntimePermissions = requiredPermissions
        requestPermissions(missingPermissions, MEDIA_PERMISSION_REQUEST)
    }

    override fun onRequestPermissionsResult(
        requestCode: Int,
        permissions: Array<out String>,
        grantResults: IntArray
    ) {
        super.onRequestPermissionsResult(requestCode, permissions, grantResults)
        if (requestCode != MEDIA_PERMISSION_REQUEST) return

        val request = pendingMediaRequest ?: return
        val allGranted = pendingMediaRuntimePermissions.all {
            ContextCompat.checkSelfPermission(this, it) == PackageManager.PERMISSION_GRANTED
        }
        val approvedResources = request.resources.filter { resource ->
            (resource == PermissionRequest.RESOURCE_AUDIO_CAPTURE &&
                Manifest.permission.RECORD_AUDIO in pendingMediaRuntimePermissions &&
                ContextCompat.checkSelfPermission(this, Manifest.permission.RECORD_AUDIO) == PackageManager.PERMISSION_GRANTED) ||
                (resource == PermissionRequest.RESOURCE_VIDEO_CAPTURE &&
                    Manifest.permission.CAMERA in pendingMediaRuntimePermissions &&
                    ContextCompat.checkSelfPermission(this, Manifest.permission.CAMERA) == PackageManager.PERMISSION_GRANTED)
        }

        if (allGranted && approvedResources.isNotEmpty()) request.grant(approvedResources.toTypedArray())
        else request.deny()
        pendingMediaRequest = null
        pendingMediaRuntimePermissions = emptyArray()
    }

    override fun onActivityResult(requestCode: Int, resultCode: Int, data: Intent?) {
        super.onActivityResult(requestCode, resultCode, data)
        if (requestCode != FILE_CHOOSER_REQUEST) return
        val callback = fileChooserCallback ?: return
        fileChooserCallback = null
        val selected = WebChromeClient.FileChooserParams.parseResult(resultCode, data)
        callback.onReceiveValue(selected)
    }

    private fun downloadFile(url: String, userAgent: String, contentDisposition: String, mimeType: String) {
        try {
            val request = DownloadManager.Request(Uri.parse(url)).apply {
                setMimeType(mimeType)
                addRequestHeader("User-Agent", userAgent)
                CookieManager.getInstance().getCookie(url)?.let { addRequestHeader("Cookie", it) }
                setTitle(URLUtil.guessFileName(url, contentDisposition, mimeType))
                setDescription("Duckie dosyası indiriliyor")
                setNotificationVisibility(DownloadManager.Request.VISIBILITY_VISIBLE_NOTIFY_COMPLETED)
                setDestinationInExternalPublicDir(
                    Environment.DIRECTORY_DOWNLOADS,
                    URLUtil.guessFileName(url, contentDisposition, mimeType)
                )
            }
            (getSystemService(Context.DOWNLOAD_SERVICE) as DownloadManager).enqueue(request)
            Toast.makeText(this, "İndirme başladı", Toast.LENGTH_SHORT).show()
        } catch (_: Exception) {
            Toast.makeText(this, "Dosya indirilemedi", Toast.LENGTH_SHORT).show()
        }
    }

    private fun openExternal(uri: Uri) {
        val scheme = uri.scheme?.lowercase() ?: return
        if (scheme !in setOf("https", "http", "mailto", "tel", "sms")) return
        try {
            startActivity(Intent(Intent.ACTION_VIEW, uri))
        } catch (_: Exception) {
            Toast.makeText(this, "Bu bağlantı açılamadı", Toast.LENGTH_SHORT).show()
        }
    }

    private fun isTrustedDuckieUrl(uri: Uri): Boolean =
        uri.scheme.equals("https", ignoreCase = true) &&
            (uri.host.equals("duckie.com.tr", ignoreCase = true) ||
                uri.host.equals("www.duckie.com.tr", ignoreCase = true))

    private fun loadDuckie() {
        hasPageError = false
        showLoading("Duckie yeniden açılıyor…")
        webView.loadUrl(DUCKIE_URL)
    }

    private fun showLoading(message: String) {
        statusText.text = message
        progressBar.visibility = View.VISIBLE
        retryButton.visibility = View.GONE
        splash.visibility = View.VISIBLE
    }

    private fun showLoadError() {
        hasPageError = true
        cancelLoadingTimeout()
        statusText.text = "Bağlantı kurulamadı. İnternetini kontrol edip yeniden deneyebilirsin."
        progressBar.visibility = View.GONE
        retryButton.visibility = View.VISIBLE
        splash.visibility = View.VISIBLE
    }

    private fun finishLoadingIfHealthy() {
        cancelLoadingTimeout()
        if (!hasPageError && splash.visibility == View.VISIBLE) {
            splash.animate().alpha(0f).setDuration(220L).withEndAction {
                splash.visibility = View.GONE
                splash.alpha = 1f
            }.start()
        }
    }

    private fun startLoadingTimeout() {
        cancelLoadingTimeout()
        loadingTimeout = Runnable {
            if (splash.visibility == View.VISIBLE && !hasPageError) showLoadError()
        }.also { handler.postDelayed(it, LOADING_TIMEOUT_MS) }
    }

    private fun cancelLoadingTimeout() {
        loadingTimeout?.let(handler::removeCallbacks)
        loadingTimeout = null
    }

    override fun onBackPressed() {
        if (customVideoView != null) {
            (webView.webChromeClient as? WebChromeClient)?.onHideCustomView()
        } else if (webView.canGoBack()) {
            webView.goBack()
        } else {
            super.onBackPressed()
        }
    }

    private fun updateCall(active: Boolean) {
        if (active == inCall) return
        inCall = active
        val service = Intent(this, CallService::class.java)
        if (!active) { stopService(service); return }
        if (Build.VERSION.SDK_INT >= 33 &&
            ContextCompat.checkSelfPermission(this, Manifest.permission.POST_NOTIFICATIONS) != PackageManager.PERMISSION_GRANTED) {
            requestPermissions(arrayOf(Manifest.permission.POST_NOTIFICATIONS), NOTIFICATION_PERMISSION_REQUEST)
        }
        try { ContextCompat.startForegroundService(this, service) } catch (_: Exception) {}
    }

    override fun onPause() {
        // Görüşme sürerken sayfa duraklatılmaz; yoksa ekran kilitlenince ses kesilir
        if (!inCall) webView.onPause()
        CookieManager.getInstance().flush()
        super.onPause()
    }

    override fun onResume() {
        super.onResume()
        webView.onResume()
    }

    override fun onDestroy() {
        stopService(Intent(this, CallService::class.java))
        cancelLoadingTimeout()
        CookieManager.getInstance().flush()
        pendingMediaRequest?.deny()
        fileChooserCallback?.onReceiveValue(null)
        webView.stopLoading()
        webView.destroy()
        super.onDestroy()
    }

    private fun dp(value: Int): Int = (value * resources.displayMetrics.density).toInt()
}

