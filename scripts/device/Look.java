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

  public static void main(String[] args) throws Exception {
    Class<?> wrapper = Class.forName("com.android.uiautomator.core.UiAutomationShellWrapper");
    Object w = wrapper.getConstructor().newInstance();
    wrapper.getMethod("connect").invoke(w);
    try {
      wrapper.getMethod("setCompressedLayoutHierarchy", boolean.class).invoke(w, false);
      UiAutomation ui = (UiAutomation) wrapper.getMethod("getUiAutomation").invoke(w);
      AccessibilityNodeInfo root = null;
      // Just connected, or between two windows, there is no window for a moment.
      for (long until = SystemClock.uptimeMillis() + 5000; root == null && SystemClock.uptimeMillis() < until; ) {
        root = ui.getRootInActiveWindow();
        if (root == null) SystemClock.sleep(100);
      }
      if (root == null) throw new IllegalStateException("no window to look at");
      Rect screen = new Rect();
      root.getBoundsInScreen(screen);
      print(root, screen);
      System.out.println(OUT.append("<done/>"));
    } finally {
      wrapper.getMethod("disconnect").invoke(w);
    }
    System.exit(0);
  }

  // Asks for whole branches at once: each question waits for the app's next frame, which here takes a while when something on it moves.
  private static void print(AccessibilityNodeInfo n, Rect screen) {
    if (n == null || !n.isVisibleToUser()) return;
    Rect r = new Rect();
    n.getBoundsInScreen(r);
    if (!r.intersect(screen)) r.setEmpty();
    OUT.append("<node text=\"").append(safe(n.getText()))
        .append("\" class=\"").append(safe(n.getClassName()))
        .append("\" content-desc=\"").append(safe(n.getContentDescription()))
        .append("\" focused=\"").append(n.isFocused())
        .append("\" bounds=\"[").append(r.left).append(',').append(r.top).append("][").append(r.right).append(',').append(r.bottom).append("]\">\n");
    for (int i = 0; i < n.getChildCount(); i++) print(n.getChild(i, AccessibilityNodeInfo.FLAG_PREFETCH_DESCENDANTS_DEPTH_FIRST), screen);
  }

  private static String safe(CharSequence s) {
    return s == null ? "" : s.toString().replace("&", "&amp;").replace("\"", "&quot;").replace("<", "&lt;").replace(">", "&gt;").replace('\n', ' ');
  }
}
