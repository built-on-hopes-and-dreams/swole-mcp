package com.swolemcp.keypadfield;

import android.content.Context;
import android.graphics.Color;
import android.graphics.Rect;
import android.graphics.drawable.Drawable;
import android.graphics.drawable.GradientDrawable;
import android.graphics.drawable.StateListDrawable;
import android.os.Build;
import android.text.Editable;
import android.text.InputType;
import android.text.TextWatcher;
import android.util.TypedValue;
import android.view.Gravity;
import android.view.View;
import android.view.ViewGroup;
import android.view.inputmethod.EditorInfo;
import android.view.inputmethod.InputMethodManager;
import android.widget.EditText;
import java.util.ArrayList;
import java.util.Collections;
import java.util.Set;
import java.util.WeakHashMap;

/**
 * A number field typed on the app's own keypad (ADR 0016). A plain Android EditText, so the
 * platform owns everything the user sees while editing:
 *
 * - Focus: a tap focuses it natively (focusable in touch mode), on the touch itself, with no
 *   JavaScript in between. A scroll or swipe that starts on it cancels the tap and never focuses.
 * - Highlight: the focused border is a state-list background, so it is drawn in the same frame as
 *   the focus change.
 * - Selection: select-all on focus, long-press and handles for a part, caret on a second tap.
 * - Editing: keypad keys arrive by {@link #pressFocused} and edit this text at its own selection
 *   (KeyRules), so a key always lands in the field that is focused when it arrives.
 *
 * The system keyboard never opens (a hardware keyboard and paste still type, filtered by
 * KeyRules.sanitize). Main thread only.
 */
public class KeypadEditText extends EditText {
  public interface Listener {
    /** Every change of the text: a key, paste, hardware keyboard. Not for {@link #setValue}. */
    void onText(String text);

    void onFocus(boolean focused);
  }

  /** The focused keypad field, if any. */
  private static KeypadEditText focused;
  /** Every keypad field on screen, for "did the tap land on a field". */
  private static final Set<KeypadEditText> attached = Collections.newSetFromMap(new WeakHashMap<>());

  private Listener listener;
  private String extra;
  private double step = 1;
  private boolean locked;
  private boolean disabled;
  private boolean applying;
  private boolean sanitizing;
  /** A value that arrived while focused: shown on blur if the user typed nothing meanwhile. */
  private String pendingValue;
  private boolean editedSinceFocus;

  private int fillColor = Color.TRANSPARENT;
  private int accentColor = Color.BLACK;
  private float radiusDp = 6;
  private float borderDp = 1.5f;

  public KeypadEditText(Context context) {
    super(context);
    setShowSoftInputOnFocus(false);
    setInputType(InputType.TYPE_CLASS_TEXT | InputType.TYPE_TEXT_FLAG_NO_SUGGESTIONS);
    setImeOptions(EditorInfo.IME_ACTION_DONE | EditorInfo.IME_FLAG_NO_EXTRACT_UI);
    setMaxLines(1);
    setGravity(Gravity.CENTER);
    setPadding(0, 0, 0, 0);
    setIncludeFontPadding(false);
    setSelectAllOnFocus(true);
    setSaveEnabled(false);
    setImportantForAutofill(View.IMPORTANT_FOR_AUTOFILL_NO);
    setOnEditorActionListener((v, actionId, event) -> {
      blurField(); // hardware Enter
      return true;
    });
    addTextChangedListener(
        new TextWatcher() {
          @Override
          public void beforeTextChanged(CharSequence s, int start, int count, int after) {}

          @Override
          public void onTextChanged(CharSequence s, int start, int before, int count) {}

          @Override
          public void afterTextChanged(Editable s) {
            // A saved value shows as it is, whichever order the props arrive in: only typing is cleaned.
            if (sanitizing || applying) return;
            String raw = s.toString();
            String clean = KeyRules.sanitize(raw, extra);
            if (!clean.equals(raw)) {
              sanitizing = true;
              s.replace(0, s.length(), clean);
              sanitizing = false;
              setSelection(s.length());
            }
            editedSinceFocus = true;
            if (listener != null) listener.onText(s.toString());
          }
        });
    applyLook();
    updateFocusable();
  }

  public void setListener(Listener listener) {
    this.listener = listener;
  }

  // ---- what the pad does ----

  /** Apply a keypad key to the focused keypad field (no-op when none is focused). */
  public static void pressFocused(String key) {
    if (focused != null) focused.press(key);
  }

  /** End editing in the focused keypad field (pad closed, Done, back button, reorder). */
  public static void blurFocused() {
    if (focused != null) focused.blurField();
  }

  /**
   * A tap ended at (x, y), screen pixels. Unless it landed on a keypad field (the focused one, or
   * another that the same tap has focused), the focused field lets go.
   */
  public static void tapAt(int x, int y) {
    if (focused == null) return;
    int[] at = new int[2];
    Rect r = new Rect();
    for (KeypadEditText v : new ArrayList<>(attached)) {
      if (!v.isShown() || !v.isFocusable()) continue;
      v.getLocationOnScreen(at);
      r.set(at[0], at[1], at[0] + v.getWidth(), at[1] + v.getHeight());
      if (r.contains(x, y)) return;
    }
    focused.blurField();
  }

  public void press(String key) {
    if (!isFocused() || !isFocusable()) return;
    Editable e = getText();
    if (e == null) return;
    String text = e.toString();
    KeyRules.Edit r = KeyRules.apply(text, getSelectionStart(), getSelectionEnd(), key, step, extra);
    if (!r.text.equals(text)) e.replace(0, e.length(), r.text);
    int len = e.length();
    setSelection(Math.min(r.start, len), Math.min(r.end, len));
  }

  public boolean focusField() {
    return isFocusable() && requestFocus();
  }

  /** Same as React Native's TextInput blur: on Android 9 and older, don't let focus jump to another field. */
  public void blurField() {
    if (!hasFocus()) return;
    View root = getRootView();
    if (Build.VERSION.SDK_INT > Build.VERSION_CODES.P || !isInTouchMode() || !(root instanceof ViewGroup)) {
      clearFocus();
      return;
    }
    ViewGroup group = (ViewGroup) root;
    int old = group.getDescendantFocusability();
    group.setDescendantFocusability(ViewGroup.FOCUS_BLOCK_DESCENDANTS);
    clearFocus();
    group.setDescendantFocusability(old);
  }

  // ---- props ----

  /** The saved value. Ignored while focused (the user is typing); shown on blur if nothing was typed. */
  public void setValue(String value) {
    String v = value == null ? "" : value;
    if (isFocused()) {
      pendingValue = v;
      return;
    }
    pendingValue = null;
    showValue(v);
  }

  private void showValue(String v) {
    Editable e = getText();
    if (e != null && v.equals(e.toString())) return;
    applying = true;
    setText(v);
    applying = false;
  }

  /** "dot", "sep" or null. */
  public void setExtra(String extra) {
    this.extra = extra;
  }

  public void setStep(double step) {
    this.step = step;
  }

  /** Done set: takes no focus and no keys. Locking the focused field ends editing (and saves). */
  public void setLocked(boolean locked) {
    this.locked = locked;
    updateFocusable();
  }

  /** Not reachable on screen now (its card is collapsed): like locked, but keeps its look. */
  public void setDisabled(boolean disabled) {
    this.disabled = disabled;
    updateFocusable();
  }

  public void setLook(int fill, int accent, float radiusDp, float borderDp) {
    this.fillColor = fill;
    this.accentColor = accent;
    this.radiusDp = radiusDp;
    this.borderDp = borderDp;
    applyLook();
  }

  private void updateFocusable() {
    boolean can = !locked && !disabled;
    if (!can) blurField();
    setFocusable(can);
    setFocusableInTouchMode(can);
    setEnabled(can);
  }

  private float dp(float v) {
    return TypedValue.applyDimension(TypedValue.COMPLEX_UNIT_DIP, v, getResources().getDisplayMetrics());
  }

  private GradientDrawable box(int stroke) {
    GradientDrawable d = new GradientDrawable();
    d.setColor(fillColor);
    d.setCornerRadius(dp(radiusDp));
    d.setStroke(Math.round(dp(borderDp)), stroke);
    return d;
  }

  private void applyLook() {
    StateListDrawable bg = new StateListDrawable();
    bg.addState(new int[] {android.R.attr.state_focused}, box(accentColor));
    // Idle stroke in the fill colour, not transparent: GradientDrawable insets the fill by half the
    // stroke, so a clear stroke would leave the field visibly shorter than its row neighbours.
    bg.addState(new int[] {}, box(fillColor));
    setBackground(bg);
    setHighlightColor((accentColor & 0x00FFFFFF) | 0x55000000);
    if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
      GradientDrawable cursor = new GradientDrawable();
      cursor.setColor(accentColor);
      cursor.setSize(Math.round(dp(2)), 0);
      setTextCursorDrawable(cursor);
      setTextSelectHandle(tint(getTextSelectHandle()));
      setTextSelectHandleLeft(tint(getTextSelectHandleLeft()));
      setTextSelectHandleRight(tint(getTextSelectHandleRight()));
    }
  }

  private Drawable tint(Drawable d) {
    if (d == null) return null;
    Drawable m = d.mutate();
    m.setTint(accentColor);
    return m;
  }

  // ---- platform ----

  @Override
  protected void onFocusChanged(boolean gained, int direction, Rect previouslyFocusedRect) {
    super.onFocusChanged(gained, direction, previouslyFocusedRect);
    if (gained) {
      focused = this;
      editedSinceFocus = false;
      // Coming from a system-keyboard field (a note): Android keeps that keyboard up. Close it.
      InputMethodManager imm = (InputMethodManager) getContext().getSystemService(Context.INPUT_METHOD_SERVICE);
      if (imm != null) imm.hideSoftInputFromWindow(getWindowToken(), 0);
    } else {
      if (focused == this) focused = null;
      if (pendingValue != null && !editedSinceFocus) showValue(pendingValue);
      pendingValue = null;
    }
    if (listener != null) listener.onFocus(gained);
  }

  @Override
  protected void onAttachedToWindow() {
    super.onAttachedToWindow();
    attached.add(this);
  }

  @Override
  protected void onDetachedFromWindow() {
    attached.remove(this);
    if (focused == this) focused = null;
    super.onDetachedFromWindow();
  }
}
