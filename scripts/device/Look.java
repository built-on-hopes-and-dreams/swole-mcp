import android.app.UiAutomation;
import android.graphics.Rect;
import android.os.SystemClock;
import android.view.accessibility.AccessibilityNodeInfo;

/**
 * Prints what is on the phone's screen, as `uiautomator dump` does but at once. That command waits for the
 * screen to stand still, and a running workout's clock never does. Run on the phone by phone.mjs:
 *   CLASSPATH=/system/framework/uiautomator.jar:look.jar app_process / Look
 */
public final class Look {
  private static final StringBuilder OUT = new StringBuilder();
  // Each question waits for the app's next frame, and with a timer's ring running the emulator needs long for one. So each
  // asks for a node with its siblings and whole branch, and the next question doesn't cut that answer short.
  private static final int BRANCH = AccessibilityNodeInfo.FLAG_PREFETCH_DESCENDANTS_DEPTH_FIRST
      | AccessibilityNodeInfo.FLAG_PREFETCH_SIBLINGS
      | AccessibilityNodeInfo.FLAG_PREFETCH_UNINTERRUPTIBLE;
  private static int nodes = 0;
  private static int gone = 0;

  public static void main(String[] args) throws Exception {
    Class<?> wrapper = Class.forName("com.android.uiautomator.core.UiAutomationShellWrapper");
    Object w = wrapper.getConstructor().newInstance();
    wrapper.getMethod("connect").invoke(w);
    long began = SystemClock.uptimeMillis();
    try {
      wrapper.getMethod("setCompressedLayoutHierarchy", boolean.class).invoke(w, false);
      UiAutomation ui = (UiAutomation) wrapper.getMethod("getUiAutomation").invoke(w);
      AccessibilityNodeInfo root = null;
      // Just connected, or between two windows, there is no window for a moment.
      for (long until = SystemClock.uptimeMillis() + 5000; root == null && SystemClock.uptimeMillis() < until; ) {
        root = ui.getRootInActiveWindow(BRANCH);
        if (root == null) SystemClock.sleep(100);
      }
      if (root == null) throw new IllegalStateException("no window to look at");
      Rect screen = new Rect();
      root.getBoundsInScreen(screen);
      print(root, screen);
      System.out.println(OUT.append("<done nodes=\"" + nodes + "\" gone=\"" + gone + "\" ms=\"" + (SystemClock.uptimeMillis() - began) + "\"/>"));
    } finally {
      wrapper.getMethod("disconnect").invoke(w);
    }
    System.exit(0);
  }

  private static void print(AccessibilityNodeInfo n, Rect screen) {
    if (n == null || !n.isVisibleToUser()) return;
    nodes++;
    Rect r = new Rect();
    n.getBoundsInScreen(r);
    if (!r.intersect(screen)) r.setEmpty();
    OUT.append("<node text=\"").append(safe(n.getText()))
        .append("\" class=\"").append(safe(n.getClassName()))
        .append("\" content-desc=\"").append(safe(n.getContentDescription()))
        .append("\" focused=\"").append(n.isFocused())
        .append("\" bounds=\"[").append(r.left).append(',').append(r.top).append("][").append(r.right).append(',').append(r.bottom).append("]\">\n");
    for (int i = 0; i < n.getChildCount(); i++) print(child(n, i), screen);
  }

  // The app has 5 s to answer; a slow frame takes longer, and the answer is then "nothing there". Asked again before it counts as gone.
  private static AccessibilityNodeInfo child(AccessibilityNodeInfo n, int i) {
    for (int tries = 0; tries < 4; tries++) {
      AccessibilityNodeInfo c = n.getChild(i, BRANCH);
      if (c != null) return c;
      if (!n.refresh() || i >= n.getChildCount()) break;
    }
    gone++;
    return null;
  }

  private static String safe(CharSequence s) {
    return s == null ? "" : s.toString().replace("&", "&amp;").replace("\"", "&quot;").replace("<", "&lt;").replace(">", "&gt;").replace('\n', ' ');
  }
}
