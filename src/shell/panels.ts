// Files, search, outline, AI, settings and each plugin page are one entry
// each. Where a panel appears, how it opens and closes and how it moves
// belong to the shell alone.
//
// A draft, fixed in step 4.

import type { ComponentType } from "react";

export interface Panel {
  id: string;
  /** The key of its title in the locale files. */
  title: string;
  icon: ComponentType;
  content: ComponentType;
}

export const panels: Panel[] = [];
