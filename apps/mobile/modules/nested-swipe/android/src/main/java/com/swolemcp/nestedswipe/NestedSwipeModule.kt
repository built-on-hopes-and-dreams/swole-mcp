package com.swolemcp.nestedswipe

import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition

/** A sideways scroller inside a swipeable page (ADR 0045): see [NestedSwipeView]. */
class NestedSwipeModule : Module() {
  override fun definition() = ModuleDefinition {
    Name("NestedSwipe")

    View(NestedSwipeView::class) {
      Events("onEdgeSwipe")
    }
  }
}
