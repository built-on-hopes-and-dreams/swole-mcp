package com.swolemcp.keypadfield;

import static org.junit.Assert.assertEquals;

import org.junit.Test;

/** The keypad's key rules (KeyRules), as a normal keyboard would edit the field. */
public class KeyRulesTest {
  private static String k(String text, int start, int end, String key) {
    return k(text, start, end, key, 2.5, KeyRules.DOT);
  }

  /** "text|start-end" so text and selection are checked together. */
  private static String k(String text, int start, int end, String key, double step, String extra) {
    KeyRules.Edit e = KeyRules.apply(text, start, end, key, step, extra);
    return e.text + "|" + e.start + "-" + e.end;
  }

  @Test public void typingOverAFullSelectionReplacesIt() { assertEquals("8|1-1", k("100", 0, 3, "8")); }

  @Test public void typingOverAPartialSelectionReplacesOnlyThatPart() { assertEquals("17.5|2-2", k("102.5", 1, 3, "7")); }

  @Test public void typingAtTheCaretInsertsThere() { assertEquals("105|2-2", k("15", 1, 1, "0")); }

  @Test public void backspaceDeletesTheSelectionOrTheCharacterBeforeTheCaret() {
    assertEquals(".5|0-0", k("102.5", 0, 3, "back"));
    assertEquals("15|1-1", k("105", 2, 2, "back"));
    assertEquals("105|0-0", k("105", 0, 0, "back"));
  }

  @Test public void clearEmptiesTheField() { assertEquals("|0-0", k("105", 1, 1, "clear")); }

  @Test public void decimalPointOncePerValueZeroDotWhenFirstNoneForIntegerFields() {
    assertEquals("0.|2-2", k("", 0, 0, "extra"));
    assertEquals("2.5|3-3", k("2.5", 3, 3, "extra"));
    assertEquals("0.|2-2", k("2.5", 0, 3, "extra")); // the old dot is selected away
    assertEquals("12|2-2", k("12", 2, 2, "extra", 1, null));
  }

  @Test public void noLeadingZero() { assertEquals("5|1-1", k("0", 1, 1, "5")); }

  @Test public void partSeparatorNeverLeadingOrDoubled() {
    assertEquals("|0-0", k("", 0, 0, "extra", 0, KeyRules.SEP));
    assertEquals("5 |2-2", k("5", 1, 1, "extra", 0, KeyRules.SEP));
    assertEquals("5 |2-2", k("5 ", 2, 2, "extra", 0, KeyRules.SEP));
  }

  @Test public void stepsUseTheWholeValueAndPutTheCaretAtTheEnd() {
    assertEquals("102.5|5-5", k("100", 0, 1, "up"));
    assertEquals("0|1-1", k("1", 1, 1, "down"));
    assertEquals("5|1-1", k("", 0, 0, "up", 5, null));
    assertEquals("12|2-2", k("12", 2, 2, "up", 0, KeyRules.SEP)); // no step keys on compound fields
  }

  @Test public void lengthCapKeepsTextAndSelection() {
    assertEquals("1234567|7-7", k("1234567", 7, 7, "8"));
    assertEquals("8|1-1", k("1234567", 0, 7, "8"));
  }

  @Test public void aReversedSelectionStillWorks() { assertEquals("17.5|2-2", k("102.5", 3, 1, "7")); }

  @Test public void pastedOrHardwareTypedTextKeepsOnlyWhatThePadCouldType() {
    assertEquals("1.5", KeyRules.sanitize("1,5kg\n", KeyRules.DOT));
    assertEquals("1.23", KeyRules.sanitize("1.2.3", KeyRules.DOT));
    assertEquals("5 11", KeyRules.sanitize(" 5  11", KeyRules.SEP));
    assertEquals("125", KeyRules.sanitize("12.5", null));
  }
}
