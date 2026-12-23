package com.swolemcp.activitylink

import android.app.Activity
import android.content.Context
import android.util.Log
import com.facebook.react.ReactHost
import com.facebook.react.bridge.ReactContext
import com.facebook.react.common.LifecycleState
import com.facebook.react.modules.core.DefaultHardwareBackBtnHandler
import expo.modules.core.interfaces.Package
import expo.modules.core.interfaces.ReactActivityLifecycleListener
import expo.modules.core.interfaces.ReactNativeHostHandler
import java.lang.ref.WeakReference

private const val TAG = "SwoleActivityLink"

/** One link per process, as there is one React host: Expo makes a new listener for every Activity. */
private object Link {
  val rule = ActivityLink<Activity>()
  var host: WeakReference<ReactHost> = WeakReference(null)

  fun view(): ActivityLink.Host<Activity>? = host.get()?.let { HostView(it) }

  fun report(corrected: Boolean, after: String) {
    if (corrected) Log.w(TAG, "React Native had lost the Activity on screen after $after: linked it again")
  }
}

private class HostView(private val host: ReactHost) : ActivityLink.Host<Activity> {
  override fun hasContext(): Boolean = host.currentReactContext != null

  override fun contextActivity(): Activity? = host.currentReactContext?.currentActivity

  override fun isResumed(): Boolean = host.lifecycleState == LifecycleState.RESUMED

  // The one without an Activity: the other asserts that it is the one the host holds, which may be gone.
  override fun pause() = host.onHostPause()

  override fun resume(activity: Activity) =
    if (activity is DefaultHardwareBackBtnHandler) host.onHostResume(activity, activity) else host.onHostResume(activity)
}

/** Found by Expo's autolinking by its file name (ADR 0060). */
class ActivityLinkPackage : Package {
  override fun createReactNativeHostHandlers(context: Context): List<ReactNativeHostHandler> =
    listOf(
      object : ReactNativeHostHandler {
        override fun onDidCreateReactHost(context: Context, reactNativeHost: ReactHost) {
          Link.host = WeakReference(reactNativeHost)
        }

        override fun onDidCreateReactInstance(useDeveloperSupport: Boolean, reactContext: ReactContext?) {
          Link.view()?.let { Link.report(Link.rule.onContextCreated(it), "a new React context") }
        }
      }
    )

  // Expo calls these after React Native's own delegate has handled the resume (ReactActivityDelegateWrapper).
  override fun createReactActivityLifecycleListeners(activityContext: Context): List<ReactActivityLifecycleListener> =
    listOf(
      object : ReactActivityLifecycleListener {
        override fun onResume(activity: Activity) {
          Link.view()?.let { Link.report(Link.rule.onResume(activity, it), "a resume") }
        }

        override fun onPause(activity: Activity) = Link.rule.onLeave(activity)

        override fun onDestroy(activity: Activity) = Link.rule.onLeave(activity)
      }
    )
}
