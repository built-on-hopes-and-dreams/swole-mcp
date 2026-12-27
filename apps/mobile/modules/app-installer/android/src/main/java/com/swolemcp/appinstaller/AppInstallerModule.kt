package com.swolemcp.appinstaller

import android.app.PendingIntent
import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent
import android.content.pm.PackageInstaller
import android.net.Uri
import android.os.Build
import android.os.Handler
import android.os.Looper
import expo.modules.kotlin.Promise
import expo.modules.kotlin.exception.CodedException
import expo.modules.kotlin.exception.Exceptions
import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition
import java.io.File
import java.security.DigestInputStream
import java.security.MessageDigest
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.cancel

/** Why an install did not happen; `code` is what JavaScript reads (InstallRefusal in index.ts). */
internal class InstallException(code: String, message: String) : CodedException(code, message, null)

/**
 * Installs a new build over this one through Android's PackageInstaller, the way Android's docs name for an app that
 * updates itself (ADR 0086). The file is checked while it is copied into the session, so what Android gets is what was
 * checked; Android then checks that it is signed with this app's own key and asks the user.
 */
class AppInstallerModule : Module() {
  private val copying = CoroutineScope(Dispatchers.IO)
  private val context: Context
    get() = appContext.reactContext ?: throw Exceptions.ReactContextLost()

  override fun definition() = ModuleDefinition {
    Name("AppInstaller")

    AsyncFunction("install") { path: String, sha256: String, promise: Promise ->
      val installer = context.packageManager.packageInstaller
      // What an earlier try left behind would fill the phone.
      installer.mySessions.forEach { runCatching { installer.abandonSession(it.sessionId) } }
      val file = File(requireNotNull(Uri.parse(path).path) { "Not a file: $path" })
      val params = PackageInstaller.SessionParams(PackageInstaller.SessionParams.MODE_FULL_INSTALL).apply {
        setAppPackageName(context.packageName)
        setSize(file.length())
      }
      val id = installer.createSession(params)
      try {
        installer.openSession(id).use { session ->
          val digest = MessageDigest.getInstance("SHA-256")
          DigestInputStream(file.inputStream(), digest).use { from ->
            session.openWrite("swole.apk", 0, file.length()).use { to ->
              from.copyTo(to, 1 shl 16)
              session.fsync(to)
            }
          }
          val got = digest.digest().joinToString("") { "%02x".format(it) }
          if (got != sha256) throw InstallException("ERR_DAMAGED", "The file is not the build that was released")
          asking = false
          waiting = id to promise
          session.commit(status(id).intentSender)
        }
      } catch (e: Throwable) {
        waiting = null
        runCatching { installer.abandonSession(id) }
        throw e
      }
    }.runOnQueue(copying) // The other modules' calls share one queue, and this copy takes seconds.

    OnActivityEntersForeground { backInFront() }
    OnDestroy { copying.cancel() }
  }

  /**
   * Back in the app after Android's question. Left with Home, or shut without an answer, it never says how it ended, so the app stops
   * waiting. The session stays: a Yes whose install is still being put in place goes on, and the next try clears any that is left.
   */
  private fun backInFront() {
    val asked = waiting ?: return
    if (!asking) return
    Handler(Looper.getMainLooper()).postDelayed({
      if (waiting === asked) {
        waiting = null
        asked.second.reject(refusal(context, "Android's question was left without an answer"))
      }
    }, GRACE_MS)
  }

  /** Android adds the outcome to this intent, so it has to stay changeable; it names its receiver, so nobody else gets it. */
  private fun status(id: Int): PendingIntent {
    val flags = PendingIntent.FLAG_UPDATE_CURRENT or if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) PendingIntent.FLAG_MUTABLE else 0
    return PendingIntent.getBroadcast(context, id, Intent(context, InstallStatusReceiver::class.java), flags)
  }

  internal companion object {
    /** The session under way and who waits for it. */
    @Volatile
    var waiting: Pair<Int, Promise>? = null

    /** Android's question was put on the screen for it. */
    @Volatile
    var asking = false

    /** How long an install that was said yes to may take to end the app before it counts as not answered. */
    private const val GRACE_MS = 20_000L

    /** Not installed because of an answer: the user's No, or a phone where Swole isn't allowed to install apps. */
    fun refusal(context: Context, said: String) =
      if (context.packageManager.canRequestPackageInstalls()) InstallException("ERR_CANCELLED", said) else InstallException("ERR_NOT_ALLOWED", said)
  }
}

/** What Android says of the session: first that the user has to be asked, then how it ended. */
class InstallStatusReceiver : BroadcastReceiver() {
  override fun onReceive(context: Context, intent: Intent) {
    val (id, promise) = AppInstallerModule.waiting ?: return
    if (intent.getIntExtra(PackageInstaller.EXTRA_SESSION_ID, -1) != id) return
    val status = intent.getIntExtra(PackageInstaller.EXTRA_STATUS, PackageInstaller.STATUS_FAILURE)
    if (status == PackageInstaller.STATUS_PENDING_USER_ACTION) {
      @Suppress("DEPRECATION")
      val ask = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) intent.getParcelableExtra(Intent.EXTRA_INTENT, Intent::class.java) else intent.getParcelableExtra(Intent.EXTRA_INTENT)
      AppInstallerModule.asking = true
      if (ask != null) context.startActivity(ask.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK))
      return
    }
    AppInstallerModule.waiting = null
    val said = intent.getStringExtra(PackageInstaller.EXTRA_STATUS_MESSAGE) ?: "status $status"
    when (status) {
      PackageInstaller.STATUS_SUCCESS -> promise.resolve(null)
      PackageInstaller.STATUS_FAILURE_ABORTED -> promise.reject(AppInstallerModule.refusal(context, said))
      PackageInstaller.STATUS_FAILURE_STORAGE -> promise.reject(InstallException("ERR_NO_ROOM", said))
      PackageInstaller.STATUS_FAILURE_CONFLICT, PackageInstaller.STATUS_FAILURE_INCOMPATIBLE -> promise.reject(InstallException("ERR_NOT_THIS_APP", said))
      else -> promise.reject(InstallException("ERR_INSTALL", said))
    }
  }
}
