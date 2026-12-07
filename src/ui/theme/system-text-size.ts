import { useEffect, useState } from "react";
import {
  nativeViewport,
  onNativeViewport,
} from "../../platform/native-viewport";
import { isAndroidPlatform } from "../../platform/os";
import {
  UI_SYSTEM_SIZES,
  UI_TEXT_SCALES,
  type UiTextScale,
} from "../../platform/prefs/settings-values";

/** The step a system text size reaches: the first whose bound it is within,
 *  past the last bound the last step. The boot script reads the same
 *  table (src-tauri/src/boot.js). */
export function stepFor(size: number, bounds: readonly number[]): UiTextScale {
  const at = bounds.findIndex((bound) => size <= bound);
  return UI_TEXT_SCALES[at < 0 ? bounds.length : at];
}

/** The Interface Size the system's text size picks, as the app says it
 *  (native-viewport.ts), or null where there is none to follow (a
 *  desktop). */
export function systemUiScale(): UiTextScale | null {
  const scale = nativeViewport()?.fontScale;
  if (!scale) return null;
  const bounds = isAndroidPlatform()
    ? UI_SYSTEM_SIZES.android
    : UI_SYSTEM_SIZES.ios;
  return stepFor(scale, bounds);
}

/** systemUiScale(), read again whenever the app says it changed. */
export function useSystemUiScale(): UiTextScale | null {
  const [scale, setScale] = useState(systemUiScale);
  useEffect(() => onNativeViewport(() => setScale(systemUiScale())), []);
  return scale;
}
