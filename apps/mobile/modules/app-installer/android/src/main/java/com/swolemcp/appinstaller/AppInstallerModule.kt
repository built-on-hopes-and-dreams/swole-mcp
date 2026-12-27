package com.swolemcp.appinstaller

import android.app.PendingIntent
import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent
import android.content.pm.PackageInstaller
import android.net.Uri
import android.os.Build
import expo.modules.kotlin.Promise
import expo.modules.kotlin.exception.CodedException
import expo.modules.kotlin.exception.Exceptions
import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition
import java.io.File
import java.security.DigestInputStream
import java.security.MessageDigest

/** Why an install did not happen; `code` is what JavaScript reads (InstallRefusal in index.ts). */
internal class InstallException(code: String, message: String) : CodedException(code, message, null)

/**
 * Installs a new build over this one through Android's PackageInstaller, the way Android's docs name for an app that
 * updates itself (ADR 0086). The file is checked while it is copied into the session, so what Android gets is what was
 * checked; Android then checks that it is signed with this app's own key and asks the user.
 */
class AppInstallerModule : Module() {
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
          waiting = id to promise
          session.commit(status(id).intentSender)
        }
      } catch (e: Throwable) {
        waiting = null
        runCatching { installer.abandonSession(id) }
        throw e
      }
    }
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
      if (ask != null) context.startActivity(ask.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK))
      return
    }
    AppInstallerModule.waiting = null
    val said = intent.getStringExtra(PackageInstaller.EXTRA_STATUS_MESSAGE) ?: "status $status"
    when (status) {
      PackageInstaller.STATUS_SUCCESS -> promise.resolve(null)
      PackageInstaller.STATUS_FAILURE_ABORTED -> promise.reject(InstallException("ERR_CANCELLED", said))
      PackageInstaller.STATUS_FAILURE_STORAGE -> promise.reject(InstallException("ERR_NO_ROOM", said))
      PackageInstaller.STATUS_FAILURE_CONFLICT, PackageInstaller.STATUS_FAILURE_INCOMPATIBLE -> promise.reject(InstallException("ERR_NOT_THIS_APP", said))
      else -> promise.reject(InstallException("ERR_INSTALL", said))
    }
  }
}
