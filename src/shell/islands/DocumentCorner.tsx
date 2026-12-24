import { counted as inWords } from "../../platform/i18n/current";
import { fill } from "../../platform/i18n/fill";
import { cornerKey } from "../../ui/frame/island-parts";
import {
  useCallback,
  useDeferredValue,
  useMemo,
  type ButtonHTMLAttributes,
  type CSSProperties,
} from "react";
import { frameClock } from "../../ui/frame/clock";
import { countWords } from "../../platform/utils/word-count";
import { PAUSE_FEATURES_THRESHOLD } from "../../editor/large-doc";
import { showsStartPage, type DocTab } from "../../editor/document/doc-tabs";
import { Tooltip } from "../../ui/controls/Tooltip";
import type { Lang } from "../../platform/i18n/langs";
import type { Strings } from "../../platform/i18n/strings";
import { createPortal } from "react-dom";
import { useDocEnd } from "../document-view/doc-end";
import { usePhoneLayout } from "../../ui/controls/usePhoneLayout";
import { SlipCount } from "./SlipCount";
import { ZoomReadout } from "./ZoomReadout";
import { EncodingBadge } from "./EncodingBadge";
import { ViewModeButton } from "./ViewModeButton";
import type { ViewModeChoice } from "../../ui/registry/menu/command-state";
import { useSettings } from "../../platform/prefs/SettingsContext";
import { useMenuButton } from "../../ui/controls/useMenuButton";
import { displayMenu } from "./display-menu";
import "./document-corner.css";

/** Where writers count characters, not words: Japanese's 文字数. Chinese
 *  字数 is already one per character in the word count. */
const BY_CHARACTERS: ReadonlySet<Lang> = new Set(["ja"]);

/** A document's own text, which a word count means something for: not a
 *  plugin's view, a web page or the start page. */
function counted(tab: DocTab | undefined): tab is DocTab {
  return !!tab && !tab.view && !showsStartPage(tab);
}

/**
 * A document's readouts at its page's bottom right, each island its own -
 * with several open the window bar couldn't say whose they were: its
 * length as its language counts it (the breakdown on hover; pressed, how
 * the document reads), its zoom
 * while that isn't 100%, its file's encoding while that isn't plain UTF-8,
 * the large document note while some features rest, and the view it is in
 * (a phone's is in its ⋯). `style` is its island's sheet,
 * whose bottom right it keeps; it moves with that sheet (`frame`).
 */
function DocumentCorner({
  tab,
  onViewMode,
  onConvert,
  lang,
  style,
  frame,
  t,
}: {
  tab: DocTab;
  onViewMode: (mode: ViewModeChoice) => void;
  /** Convert to UTF-8, pressed on the encoding. */
  onConvert: () => void;
  lang: Lang;
  style?: CSSProperties;
  frame: string;
  t: Strings;
}) {
  const { id: tabId, content, disk } = tab;
  // Deferred, so a whole-document count doesn't sit in the edit's render.
  const deferred = useDeferredValue(content);
  const count = useMemo(() => countWords(deferred), [deferred]);
  const large = content.length > PAUSE_FEATURES_THRESHOLD;
  const shown = BY_CHARACTERS.has(lang) ? count.characters : count.words;
  const end = useDocEnd(tabId);
  // Handed to the window's clock as it is drawn: a document begun on a
  // start page has its corner drawn then, by a render that moves no
  // island, and `style` is the sheet as it was when the islands were last
  // drawn - the clock knows where it is now.
  const placed = useCallback(
    (el: HTMLElement | null) => {
      if (el) frameClock.attach(frame, el);
    },
    [frame],
  );
  const phone = usePhoneLayout();
  const detail = fill(t.wordCountDetail, {
    words: String(count.words),
    characters: String(count.characters),
  });
  return (
    <div
      ref={placed}
      className="document-corner"
      // A drag hides the corner of the document it carries.
      data-corner-of={tabId}
      data-frame={frame}
      style={style}
    >
      <SlipCount tabId={tabId} t={t} />
      <ZoomReadout tabId={tabId} t={t} />
      <EncodingBadge disk={disk} onConvert={onConvert} t={t} />
      {large && (
        <Tooltip text={t.largeDocHint}>
          <span className="tx-badge large-doc-badge">{t.largeDocBadge}</span>
        </Tooltip>
      )}
      {/* Before the count, which keeps the corner. */}
      {!phone && <ViewModeButton tab={tab} onChoose={onViewMode} t={t} />}
      {shown > 0 &&
        (phone ? (
          // A phone has no margin to spare: under the last block.
          end &&
          createPortal(
            <p className="word-count">
              <WordCount label={inWords(t.wordCount, shown)} t={t} />
            </p>,
            end,
          )
        ) : (
          <Tooltip text={detail} side="above">
            <WordCount
              className="word-count"
              label={inWords(t.wordCount, shown)}
              t={t}
            />
          </Tooltip>
        ))}
    </div>
  );
}

/** The count, pressed: how the document reads (its text size, the column's
 *  width, light or dark, the theme), changed where it is read. */
function WordCount({
  label,
  className,
  t,
  onPointerDown,
  ...tip
}: {
  label: string;
  className?: string;
  t: Strings;
} & ButtonHTMLAttributes<HTMLButtonElement>) {
  const { settings, setSettings } = useSettings();
  const { button, menu } = useMenuButton(
    () => displayMenu(settings, setSettings, t),
    { alignEnd: true },
  );
  return (
    <>
      <button
        type="button"
        // What a tooltip around it listens for, then the menu's own.
        {...tip}
        {...button}
        onPointerDown={(e) => {
          onPointerDown?.(e);
          button.onPointerDown(e);
        }}
        className={className ? `${className} count-button` : "count-button"}
      >
        {label}
      </button>
      {menu}
    </>
  );
}

/** Each island's front document's corner (`style` its pane's cell). */
export function DocumentCorners({
  fronts,
  onViewMode,
  onConvert,
  lang,
  t,
}: {
  fronts: { tab: DocTab | undefined; style?: CSSProperties; frame: string }[];
  /** The view chosen on a document, in use or not. */
  onViewMode: (mode: ViewModeChoice, tabId: string) => void;
  /** A tab's file to be written as UTF-8 from its next save. */
  onConvert: (tab: DocTab) => void;
  lang: Lang;
  t: Strings;
}) {
  return fronts.map(
    ({ tab, style, frame }) =>
      counted(tab) && (
        <DocumentCorner
          key={tab.id}
          tab={tab}
          onViewMode={(mode) => onViewMode(mode, tab.id)}
          onConvert={() => onConvert(tab)}
          lang={lang}
          style={style}
          frame={cornerKey(frame)}
          t={t}
        />
      ),
  );
}
