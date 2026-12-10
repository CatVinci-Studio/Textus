import { EDGE, LONGEST_GAP_MS, MAX_STEP } from "../../../ui/drag/edge-scroll";
import { DRAG_START_PX, TOUCH_SLOP_PX } from "../../../platform/utils/gesture";
import {
  DRAG_PAGE_FLIP_MS,
  HOLD_MS,
  TOOLTIP_OPEN_MS,
} from "../../../platform/utils/timing";

/** A plugin page's tooltips (page-kit.js) and drags (page-drag-core.js)
 *  keep the app's own rules: these numbers, put into the page as
 *  `PAGE_RULES` before those scripts. */
export const PAGE_RULES_SOURCE = `var PAGE_RULES = ${JSON.stringify({
  TOOLTIP_MS: TOOLTIP_OPEN_MS,
  START_PX: DRAG_START_PX,
  HOLD_MS,
  SLOP_PX: TOUCH_SLOP_PX,
  EDGE,
  MAX_STEP,
  LONGEST_GAP_MS,
  FLIP_MS: DRAG_PAGE_FLIP_MS,
})};`;
