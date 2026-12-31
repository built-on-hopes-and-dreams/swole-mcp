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
  private static int nodes = 0;
  private static int gone = 0;
  private static int reads = 1;

  public static void main(String[] args) throws Exception {
    Class<?> wrapper = Class.forName("com.android.uiautomator.core.UiAutomationShellWrapper");
    Object w = wrapper.getConstructor().newInstance();
    wrapper.getMethod("connect").invoke(w);
    long began = SystemClock.uptimeMillis();
    try {
      wrapper.getMethod("setCompressedLayoutHierarchy", boolean.class).invoke(w, false);
      UiAutomation ui = (UiAutomation) wrapper.getMethod("getUiAutomation").invoke(w);
      // The app hears that someone is looking on its own drawing thread. While that is busy with slow frames, whole branches
      // come back empty for some seconds, at once. A screen with parts missing is read again from the top.
      for (; ; reads++) {
        OUT.setLength(0);
        nodes = 0;
        gone = 0;
        ui.clearCache();
        AccessibilityNodeInfo root = ui.getRootInActiveWindow();
        if (root != null) {
          Rect screen = new Rect();
          root.getBoundsInScreen(screen);
          print(root, screen, false, -1);
          if (gone == 0) break;
        }
        // Just connected, or between two windows, there is no window for a moment.
        if (SystemClock.uptimeMillis() > began + (root == null ? 5_000 : 60_000)) {
          if (root == null) throw new IllegalStateException("no window to look at");
          break;
        }
        SystemClock.sleep(root == null ? 100 : 500);
      }
      System.out.println(OUT.append("<done nodes=\"" + nodes + "\" gone=\"" + gone + "\" reads=\"" + reads + "\" ms=\"" + (SystemClock.uptimeMillis() - began) + "\"/>"));
    } finally {
      wrapper.getMethod("disconnect").invoke(w);
    }
    System.exit(0);
  }

  // Asks for whole branches at once: each question waits for the app's next frame, which here takes a while when something on it moves.
  private static void print(AccessibilityNodeInfo n, Rect screen, boolean slides, int holder) {
    if (!n.isVisibleToUser()) return;
    int me = nodes++;
    Rect r = new Rect();
    n.getBoundsInScreen(r);
    if (!r.intersect(screen)) r.setEmpty();
    // The phone reports a thing that runs out of what holds it as ending there: only its own width still says so. What slides sideways is meant to.
    Rect own = new Rect();
    n.getBoundsInParent(own);
    boolean sideways = slides || String.valueOf(n.getClassName()).matches(".*(HorizontalScrollView|ViewPager.*)");
    OUT.append("<node text=\"").append(safe(n.getText()))
        .append("\" class=\"").append(safe(n.getClassName()))
        .append("\" content-desc=\"").append(safe(n.getContentDescription()))
        .append("\" selected=\"").append(n.isSelected())
        .append("\" checked=\"").append(n.isChecked())
        .append("\" focused=\"").append(n.isFocused())
        .append("\" press=\"").append(n.isClickable())
        .append("\" in=\"").append(holder)
        .append("\" out=\"").append(sideways ? 0 : Math.max(0, own.width() - r.width()))
        .append("\" bounds=\"[").append(r.left).append(',').append(r.top).append("][").append(r.right).append(',').append(r.bottom).append("]\">\n");
    for (int i = 0; i < n.getChildCount(); i++) {
      AccessibilityNodeInfo c = n.getChild(i, AccessibilityNodeInfo.FLAG_PREFETCH_DESCENDANTS_DEPTH_FIRST);
      if (c == null) gone++;
      else print(c, screen, sideways, me);
    }
  }

  private static String safe(CharSequence s) {
    return s == null ? "" : s.toString().replace("&", "&amp;").replace("\"", "&quot;").replace("<", "&lt;").replace(">", "&gt;").replace('\n', ' ');
  }
}
