package com.swolemcp.nestedswipe

import android.annotation.SuppressLint
import android.content.Context
import android.view.MotionEvent
import android.view.View
import android.view.ViewConfiguration
import android.view.ViewGroup
import android.widget.HorizontalScrollView
import expo.modules.kotlin.AppContext
import expo.modules.kotlin.viewevent.EventDispatcher
import expo.modules.kotlin.views.ExpoView
import kotlin.math.absoluteValue

/**
 * Wraps a sideways scroller (a horizontal React Native ScrollView) that sits inside a swipeable
 * page, the tabs' pager (ADR 0045). The pager is Compose, and Compose gives a drag to the pager
 * before a scroller inside it sees the drag, so on its own the scroller never scrolls.
 *
 * On the finger going down this asks every parent not to take the touch (Compose's AndroidView
 * passes that on to its pointer input, so the pager doesn't start a drag). Once the finger has
 * moved past the touch slop:
 * - up or down: the parents may take it again, so the page scrolls as usual;
 * - sideways, and the scroller can scroll that way: the scroller has it;
 * - sideways, and the scroller is already at that end: `onEdgeSwipe` with `step` -1 (the finger
 *   moved right, towards the tab on the left) or 1, once per touch, so the page can change tab.
 */
@SuppressLint("ViewConstructor")
class NestedSwipeView(context: Context, appContext: AppContext) : ExpoView(context, appContext) {
  private val onEdgeSwipe by EventDispatcher()
  private val touchSlop = ViewConfiguration.get(context).scaledTouchSlop
  private var startX = 0f
  private var startY = 0f
  private var decided = false

  override fun dispatchTouchEvent(event: MotionEvent): Boolean {
    when (event.actionMasked) {
      MotionEvent.ACTION_DOWN -> {
        startX = event.x
        startY = event.y
        decided = false
        parent?.requestDisallowInterceptTouchEvent(true)
      }
      MotionEvent.ACTION_MOVE -> if (!decided) decide(event)
      MotionEvent.ACTION_UP, MotionEvent.ACTION_CANCEL -> {
        decided = false
        parent?.requestDisallowInterceptTouchEvent(false)
      }
    }
    return super.dispatchTouchEvent(event)
  }

  private fun decide(event: MotionEvent) {
    val dx = event.x - startX
    val dy = event.y - startY
    if (dx.absoluteValue <= touchSlop && dy.absoluteValue <= touchSlop) return
    decided = true
    if (dy.absoluteValue >= dx.absoluteValue) {
      parent?.requestDisallowInterceptTouchEvent(false)
      return
    }
    // Finger moving right shows what's to the left: the scroller scrolls towards its start.
    val toward = if (dx > 0) -1 else 1
    // Nothing here scrolls that way (no scroller laid out yet, or one at that end): the drag is the page's.
    val scroller = findScroller(this)
    if (scroller == null || !scroller.canScrollHorizontally(toward)) {
      onEdgeSwipe(mapOf("step" to toward))
    }
  }

  private fun findScroller(view: View): HorizontalScrollView? {
    if (view is HorizontalScrollView) return view
    if (view is ViewGroup) {
      for (i in 0 until view.childCount) {
        findScroller(view.getChildAt(i))?.let { return it }
      }
    }
    return null
  }
}
