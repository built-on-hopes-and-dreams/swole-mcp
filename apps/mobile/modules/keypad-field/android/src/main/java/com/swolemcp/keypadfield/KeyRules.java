package com.swolemcp.keypadfield;

import java.math.BigDecimal;

/**
 * What one keypad key does to a field: the same rules as a normal keyboard. A key replaces the
 * selected text (select-all after focus, or a part the user selected); with no selection it acts at
 * the caret. Pure Java with no Android types, so it is unit-tested on the JVM (KeyRulesTest).
 *
 * Keys: "0".."9", "extra" (the field's "." or part separator), "back", "clear", "up", "down".
 */
public final class KeyRules {
  private KeyRules() {}

  public static final int MAX_CHARS = 7;

  /** The field's extra key: decimal point, part separator ("5 11"), or none. */
  public static final String DOT = "dot";
  public static final String SEP = "sep";

  public static final class Edit {
    public final String text;
    public final int start;
    public final int end;

    Edit(String text, int start, int end) {
      this.text = text;
      this.start = start;
      this.end = end;
    }
  }

  private static Edit at(String text, int caret) {
    return new Edit(text, caret, caret);
  }

  /**
   * @param extra {@link #DOT}, {@link #SEP} or null
   * @param step  ± step in the field's display unit (0: the step keys do nothing)
   */
  public static Edit apply(String text, int selStart, int selEnd, String key, double step, String extra) {
    int len = text.length();
    int start = clamp(Math.min(selStart, selEnd), 0, len);
    int end = clamp(Math.max(selStart, selEnd), 0, len);
    String before = text.substring(0, start);
    String after = text.substring(end);
    Edit same = new Edit(text, start, end);

    switch (key) {
      case "clear":
        return at("", 0);
      case "back":
        if (start != end) return at(before + after, start);
        if (start == 0) return at(text, 0);
        return at(text.substring(0, start - 1) + after, start - 1);
      case "extra":
        if (DOT.equals(extra)) {
          if ((before + after).contains(".")) return same;
          return insert(same, before, after, before.isEmpty() ? "0." : ".");
        }
        if (SEP.equals(extra)) {
          // separates parts ("5 11"); never leading, never doubled
          if (before.isEmpty() || before.endsWith(" ") || after.startsWith(" ")) return same;
          return insert(same, before, after, " ");
        }
        return same;
      case "up":
      case "down": {
        if (step <= 0) return same;
        double n = parse(text);
        double next = Math.max(0, Math.round((n + ("up".equals(key) ? step : -step)) * 100) / 100.0);
        String s = format(next);
        return at(s, s.length());
      }
      default:
        if (key.length() == 1 && key.charAt(0) >= '0' && key.charAt(0) <= '9') {
          return insert(same, before, after, key);
        }
        return same;
    }
  }

  /** Replace the selection with [s]. Over the length cap nothing changes. */
  private static Edit insert(Edit same, String before, String after, String s) {
    int start = before.length();
    String next = before + s + after;
    if (next.length() > MAX_CHARS) return same;
    // "0" then "5" reads 5, like a calculator (never "05").
    if (next.length() > 1 && next.charAt(0) == '0' && Character.isDigit(next.charAt(1))) {
      return at(next.substring(1), Math.max(0, start + s.length() - 1));
    }
    return at(next, start + s.length());
  }

  /** Text typed or pasted from a hardware keyboard / clipboard: keep only what the pad could type. */
  public static String sanitize(String raw, String extra) {
    String s = raw.replace(',', '.').replace("\r", "").replace("\n", "");
    StringBuilder b = new StringBuilder();
    boolean dot = false;
    for (int i = 0; i < s.length(); i++) {
      char c = s.charAt(i);
      if (c >= '0' && c <= '9') b.append(c);
      else if (c == '.' && DOT.equals(extra) && !dot) {
        b.append(c);
        dot = true;
      } else if (c == ' ' && SEP.equals(extra) && b.length() > 0 && b.charAt(b.length() - 1) != ' ') b.append(c);
    }
    return b.length() > MAX_CHARS ? b.substring(0, MAX_CHARS) : b.toString();
  }

  private static double parse(String text) {
    try {
      String t = text.trim().replace(',', '.');
      return t.isEmpty() ? 0 : Double.parseDouble(t);
    } catch (NumberFormatException e) {
      return 0;
    }
  }

  /** 2.5 → "2.5", 5.0 → "5" (what JavaScript's String(n) gives for these values). */
  static String format(double n) {
    return BigDecimal.valueOf(n).stripTrailingZeros().toPlainString();
  }

  private static int clamp(int v, int lo, int hi) {
    return Math.max(lo, Math.min(hi, v));
  }
}
