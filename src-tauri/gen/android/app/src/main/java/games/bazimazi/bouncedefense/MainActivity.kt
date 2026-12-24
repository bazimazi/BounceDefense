package games.bazimazi.bouncedefense

import android.os.Bundle
import android.os.SystemClock
import android.util.Log
import android.view.View
import android.view.ViewGroup
import android.webkit.WebView
import android.widget.Button
import androidx.activity.OnBackPressedCallback
import androidx.activity.enableEdgeToEdge
import androidx.core.content.ContextCompat
import androidx.core.view.ViewCompat
import androidx.core.view.WindowCompat
import androidx.core.view.WindowInsetsCompat
import androidx.core.view.WindowInsetsControllerCompat

class MainActivity : TauriActivity() {
  private var webView: WebView? = null
  private var lastRecovery = 0L

  /**
   * System Back (button or gesture) goes to the game, which owns its own history: it pauses a
   * run, closes a sheet or leaves a page. The WebView's own goBack() is a browser-initiated
   * traversal that Chromium lets skip history entries, which could leave the game mid-run.
   * The game cancels the `backbutton` event when it handled Back; at Home it does not, and
   * Back at Home backgrounds the root task, just like pressing Android Home.
   */
  private val backToGame = object : OnBackPressedCallback(true) {
    override fun handleOnBackPressed() {
      val view = webView ?: return backgroundTask()
      view.evaluateJavascript(
        "!document.dispatchEvent(new Event('backbutton',{cancelable:true}))"
      ) { handled ->
        // Avoid tearing down the native runtime while WebView render threads are still active.
        if (view === webView && !isFinishing && !isDestroyed && handled != "true") backgroundTask()
      }
    }
  }

  private fun backgroundTask() {
    if (isTaskRoot && moveTaskToBack(false)) return
    backToGame.isEnabled = false
    try {
      onBackPressedDispatcher.onBackPressed()
    } finally {
      backToGame.isEnabled = true
    }
  }

  /** The newest callback runs first; Tauri adds its own once the WebView exists, so go on top. */
  private fun claimBack() {
    backToGame.remove()
    onBackPressedDispatcher.addCallback(this, backToGame)
  }

  override fun onWebViewCreate(webView: WebView) {
    super.onWebViewCreate(webView)
    this.webView = webView
    claimBack()
    // Tauri's plugins load after this callback; claim Back again once they have.
    webView.post { if (this.webView === webView) claimBack() }
  }

  // Called by Wry's WebViewClient extension in .cargo/config.toml. Android cannot
  // reuse a WebView whose renderer died. Recreate through Tauri to restore IPC.
  fun rendererGone(view: WebView, crashed: Boolean) {
    Log.w("BounceDefense", "WebView renderer lost (crashed=$crashed)")
    (view.parent as? ViewGroup)?.removeView(view)
    view.destroy()
    if (view !== webView || isFinishing || isDestroyed) return
    webView = null
    val now = SystemClock.elapsedRealtime()
    if (lastRecovery != 0L && now - lastRecovery < 30_000L) {
      // Repeated failure on startup must not cause an endless restart loop.
      setContentView(Button(this).apply {
        setText(R.string.restart_game)
        setOnClickListener { recreate() }
      })
    } else {
      lastRecovery = now
      recreate()
    }
  }

  override fun onSaveInstanceState(outState: Bundle) {
    outState.putLong("lastRendererRecovery", lastRecovery)
    super.onSaveInstanceState(outState)
  }

  override fun onDestroy() {
    webView = null
    super.onDestroy()
  }

  // A WebView can stay document-visible while the Activity is in the background.
  override fun onPause() {
    webView?.evaluateJavascript("document.dispatchEvent(new Event('bd-pause'))", null)
    super.onPause()
  }

  override fun onResume() {
    super.onResume()
    webView?.evaluateJavascript("document.dispatchEvent(new Event('bd-resume'))", null)
    if (webView != null) claimBack()
  }

  override fun onCreate(savedInstanceState: Bundle?) {
    lastRecovery = savedInstanceState?.getLong("lastRendererRecovery") ?: 0L
    enableEdgeToEdge()
    super.onCreate(savedInstanceState)
    // Match the game's backdrop so cutout padding and startup never flash white.
    window.decorView.setBackgroundColor(ContextCompat.getColor(this, R.color.game_background))
    // The game runs immersive (system bars hidden), so only camera cutouts need insetting.
    ViewCompat.setOnApplyWindowInsetsListener(findViewById<View>(android.R.id.content)) { view, insets ->
      val cutout = insets.getInsets(WindowInsetsCompat.Type.displayCutout())
      view.setPadding(cutout.left, cutout.top, cutout.right, cutout.bottom)
      insets
    }
    hideSystemBars()
  }

  override fun onWindowFocusChanged(hasFocus: Boolean) {
    super.onWindowFocusChanged(hasFocus)
    // Dialogs, the recents screen and transient swipes can restore the bars.
    if (hasFocus) hideSystemBars()
  }

  private fun hideSystemBars() {
    WindowCompat.getInsetsController(window, window.decorView).apply {
      // DEFAULT, not SHOW_TRANSIENT_BARS_BY_SWIPE: with the transient behavior the first edge
      // swipe only reveals the hidden bars, so the Back gesture took two swipes. A stray Back
      // during a run only pauses it.
      systemBarsBehavior = WindowInsetsControllerCompat.BEHAVIOR_DEFAULT
      hide(WindowInsetsCompat.Type.systemBars())
    }
  }
}
