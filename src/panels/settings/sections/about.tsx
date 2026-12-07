import { useState } from "react";
import type { Strings } from "../../../platform/i18n/strings";

/** Passes Textus on: the system's share sheet where the page has one
 *  (iPhone, iPad), else the words copied, `copied` then true. */
export function useShareTextus(t: Strings) {
  const [copied, setCopied] = useState(false);
  const share = () => {
    const text = t.aboutShareText;
    if (typeof navigator.share === "function") {
      void navigator.share({ text }).catch(() => {});
      return;
    }
    void navigator.clipboard.writeText(text).then(() => setCopied(true));
  };
  return { copied, share };
}
