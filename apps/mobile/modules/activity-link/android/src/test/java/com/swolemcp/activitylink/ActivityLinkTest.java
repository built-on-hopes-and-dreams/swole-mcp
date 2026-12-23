package com.swolemcp.activitylink;

import static org.junit.Assert.assertEquals;
import static org.junit.Assert.assertFalse;
import static org.junit.Assert.assertNull;
import static org.junit.Assert.assertSame;
import static org.junit.Assert.assertTrue;

import org.junit.Test;

/**
 * The host below keeps React Native 0.88's rules (ReactHostImpl, ReactLifecycleStateManager): a resume is
 * ignored while it is resumed, a reload that ends with the host not resumed resumes the new context with
 * whatever Activity it holds, and a destroy forgets the Activity.
 */
public class ActivityLinkTest {
  private static final class RnHost implements ActivityLink.Host<String> {
    String activity;
    boolean resumed;
    boolean context;
    String contextActivity;
    int resumes;

    @Override public boolean hasContext() { return context; }
    @Override public String contextActivity() { return contextActivity; }
    @Override public boolean isResumed() { return resumed; }
    @Override public void pause() { resumed = false; }

    @Override public void resume(String next) {
      activity = next;
      if (resumed) return;
      if (context) { contextActivity = next; resumes++; }
      resumed = true;
    }

    void destroyActivity(String gone) {
      if (activity != gone) return;
      activity = null;
      contextActivity = null;
      resumed = false;
    }

    void contextMade(boolean reloading) {
      context = true;
      contextActivity = null;
      if (reloading && !resumed) resume(activity);
      else if (resumed) contextActivity = activity;
    }
  }

  private final RnHost host = new RnHost();
  private final ActivityLink<String> link = new ActivityLink<>();
  private final String first = new String("first");
  private final String second = new String("second");

  private void open(String activity) {
    host.resume(activity);
    link.onResume(activity, host);
  }

  private void leaveForGood(String activity) {
    host.pause();
    link.onLeave(activity);
    host.destroyActivity(activity);
    link.onLeave(activity);
  }

  @Test public void aReloadThatEndsAfterTheActivityIsGoneDoesNotHideTheNextOne() {
    host.contextMade(false);
    open(first);
    leaveForGood(first);
    host.contextMade(true);
    link.onContextCreated(host);
    assertTrue(host.isResumed()); // resumed with no Activity: the state the bug starts from
    host.resume(second);
    assertNull(host.contextActivity());
    assertTrue(link.onResume(second, host));
    assertSame(second, host.contextActivity());
  }

  @Test public void aHostDestroyedWhileAnActivityOpensIsLinkedOnceItsNewContextIsMade() {
    host.contextMade(false);
    open(first);
    host.context = false;
    host.destroyActivity(first);
    host.contextMade(false);
    assertNull(host.contextActivity());
    assertTrue(link.onContextCreated(host));
    assertSame(first, host.contextActivity());
  }

  @Test public void nothingIsTouchedWhenReactNativeHasTheActivity() {
    host.contextMade(false);
    host.resume(first);
    assertFalse(link.onResume(first, host));
    host.contextMade(true); // a reload on screen
    assertFalse(link.onContextCreated(host));
    assertEquals(1, host.resumes);
  }

  @Test public void aContextMadeInTheBackgroundIsLeftAlone() {
    host.contextMade(false);
    assertFalse(link.onContextCreated(host));
    open(first);
    leaveForGood(first);
    host.contextMade(true);
    assertFalse(link.onContextCreated(host));
    assertNull(host.contextActivity());
  }

  @Test public void whileNoContextExistsItWaitsForOne() {
    host.resume(first);
    assertFalse(link.onResume(first, host));
    host.contextMade(false);
    assertFalse(link.onContextCreated(host));
    assertSame(first, host.contextActivity());
  }

  @Test public void anOldActivityDestroyedLateDoesNotUnlinkTheNewOne() {
    host.contextMade(false);
    open(first);
    host.pause();
    open(second);
    link.onLeave(first);
    host.context = false;
    host.destroyActivity(second);
    host.contextMade(false);
    assertTrue(link.onContextCreated(host));
    assertSame(second, host.contextActivity());
  }
}
