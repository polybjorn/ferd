package io.github.polybjorn.ferd

import android.content.Context
import android.net.Uri
import android.util.Base64
import android.webkit.WebResourceResponse
import java.security.MessageDigest

/**
 * The shell's Content-Security-Policy. The WebView loads the page from the
 * asset loader, so no server header ever reaches it; this puts the same policy
 * on the intercepted responses for the document and the service worker.
 *
 * POLICY mirrors DEFAULT_POLICY in tools/ferd_api/csp.py (tests/test_csp.py
 * holds the two together) with two differences: connect-src also allows
 * http:, since the server picker accepts plain-http servers, and there is no
 * report-uri, since the asset origin has no endpoint to take reports.
 *
 * TRUSTED_TYPES mirrors TRUSTED_TYPES_POLICY there and is always Report-Only,
 * as on the server. A response holds one value per header name, so when the
 * main policy is Report-Only too the two go in one value as a comma-separated
 * list, which a browser reads as two policies, the same as two headers.
 */
object ContentSecurityPolicy {
  // The shell sends no reports, so a debug build enforces: what the policy
  // blocks shows in logcat as a console error. A release stays Report-Only,
  // the same default as the server's FERD_CSP_MODE.
  private val HEADER =
    if (BuildConfig.DEBUG) "Content-Security-Policy" else REPORT_ONLY

  private const val POLICY =
    "default-src 'self'; " +
      "script-src 'self' {importmap}; " +
      "style-src 'self'; " +
      "img-src 'self' data: blob: https:; " +
      "connect-src 'self' https: http:; " +
      "worker-src 'self'; " +
      "manifest-src 'self'; " +
      "object-src 'none'; " +
      "base-uri 'none'; " +
      "form-action 'self'; " +
      "frame-ancestors 'none'"

  private const val TRUSTED_TYPES =
    "require-trusted-types-for 'script'; trusted-types ferd default"

  private const val REPORT_ONLY = "Content-Security-Policy-Report-Only"

  private val IMPORTMAP = Regex("<script type=\"importmap\">(.*?)</script>", RegexOption.DOT_MATCHES_ALL)

  @Volatile private var value: String? = null

  private fun policy(context: Context): String {
    value?.let { return it }
    val html = context.assets.open("index.html").use { it.readBytes().toString(Charsets.UTF_8) }
    val map = IMPORTMAP.find(html)?.groupValues?.get(1)
    val hash = if (map == null) "" else {
      val digest = MessageDigest.getInstance("SHA-256").digest(map.toByteArray(Charsets.UTF_8))
      "'sha256-" + Base64.encodeToString(digest, Base64.NO_WRAP) + "'"
    }
    return POLICY.replace("{importmap}", hash).also { value = it }
  }

  /** `response` with the policy added when `url` is the document or sw.js. */
  fun apply(context: Context, url: Uri, response: WebResourceResponse?): WebResourceResponse? {
    if (response == null) return null
    when (url.path) {
      "/", "/index.html", "/sw.js" -> {}
      else -> return response
    }
    val headers = HashMap(response.responseHeaders ?: emptyMap())
    if (HEADER == REPORT_ONLY) {
      headers[REPORT_ONLY] = policy(context) + ", " + TRUSTED_TYPES
    } else {
      headers[HEADER] = policy(context)
      headers[REPORT_ONLY] = TRUSTED_TYPES
    }
    headers["X-Content-Type-Options"] = "nosniff"
    response.responseHeaders = headers
    return response
  }
}
