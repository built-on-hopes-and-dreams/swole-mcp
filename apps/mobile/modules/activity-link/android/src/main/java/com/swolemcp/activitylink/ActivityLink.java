package com.swolemcp.activitylink;

import java.lang.ref.WeakReference;

/**
 * Keeps React Native's context pointing at the Activity on screen (ADR 0060). React Native hands an
 * Activity to its context only when its host moves to "resumed". Two paths leave the host resumed, or
 * the context new, with no Activity, and nothing later corrects it: every native view and function that
 * asks for the current Activity then fails until the app is left and reopened.
 *
 * Plain Java with no Android classes, so the rule is unit tested. All calls are on the main thread.
 */
final class ActivityLink<A> {
  /** The React host, as far as this rule needs it (ActivityLinkPackage.kt). */
  interface Host<A> {
    /** Whether a React context exists now. While one is being made there is nothing to correct yet. */
    boolean hasContext();

    /** The Activity the context would answer with, or null. */
    A contextActivity();

    /** Whether the host believes it is resumed: it then ignores a second resume. */
    boolean isResumed();

    void pause();

    void resume(A activity);
  }

  private WeakReference<A> onScreen = new WeakReference<>(null);

  /** After React Native has handled the Activity's own resume. */
  boolean onResume(A activity, Host<A> host) {
    onScreen = new WeakReference<>(activity);
    return check(host);
  }

  /** Paused or destroyed. Only the Activity on screen counts: an old one can be destroyed after the new one resumed. */
  void onLeave(A activity) {
    if (onScreen.get() == activity) onScreen = new WeakReference<>(null);
  }

  /** After React Native has made a context and, if its host is resumed, resumed it. */
  boolean onContextCreated(Host<A> host) {
    return check(host);
  }

  /** True if the context had lost the Activity and was given it again. */
  private boolean check(Host<A> host) {
    A activity = onScreen.get();
    if (activity == null || !host.hasContext() || host.contextActivity() == activity) return false;
    if (host.isResumed()) host.pause();
    host.resume(activity);
    return true;
  }
}
