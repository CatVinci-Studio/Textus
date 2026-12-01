package com.catvinci.textus.files

/**
 * What the app's activity (src-tauri/android/MainActivity.kt) does for the
 * page around it: the system bars, the back gesture's edge. The page asks
 * through this plugin's commands, which only the app's own page can call:
 * a plugin's frame or a site shown in the app reaches none of it.
 */
interface PageChrome {
  /** The bars' and cutout's room in CSS px and the system's font scale,
   *  as the page keeps them (`window.__textusAndroid`), in JSON. */
  fun viewState(): String

  /** The page's Appearance: "light", "dark" or "system". */
  fun setAppearance(mode: String)

  /** Keeps the back gesture off the left edge while a swipe from there
   *  opens the sidebar. */
  fun setEdgeSwipe(on: Boolean)
}
