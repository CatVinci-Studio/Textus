import { useEffect, useRef } from "react";
import { useSettings } from "../../../../platform/prefs/SettingsContext";
import { LANGS } from "../../../../platform/i18n/langs";
import {
  AI_BUTTON_ICONS,
  ChevronDownIcon,
} from "../../../../ui/controls/icons";
import { useMenuButton } from "../../../../ui/controls/useMenuButton";
import { useScrollFade } from "../../../../ui/controls/scroll-fade";
import { useLatest } from "../../../../platform/utils/hooks/useLatest";
import { isImeKey } from "../../../../platform/utils/ime";
import {
  buttonAtKey,
  buttonPreset,
  languageName,
  type AiButton,
  type AiPreset,
} from "../quick-ask/ai-presets";
import { scopeLine, type ButtonScope } from "../quick-ask/button-scope";
import "./ai-buttons.css";

type Run = (button: AiButton, translateTo?: string) => void;

/**
 * The AI's one-click buttons: a grid of two columns in the empty panel,
 * with the line saying what a click acts on (and number keys while the
 * panel has the keys); a row of chips over the composer after.
 */
export function AiButtons({
  variant,
  buttons,
  scope,
  onRun,
}: {
  variant: "grid" | "chips";
  buttons: readonly AiButton[];
  /** What a click acts on, read as drawn and again as clicked: the caret
   *  may have moved to another section since. */
  scope: () => ButtonScope;
  onRun: (preset: AiPreset) => void;
}) {
  const { settings, t } = useSettings();
  const lang = settings.language;
  const ref = useRef<HTMLDivElement>(null);
  const run: Run = (button, translateTo = settings.aiTranslateTo) =>
    onRun(buttonPreset(button, scope(), t, lang, translateTo));
  useNumberKeys(ref, variant === "grid", buttons.length);
  useScrollFade(ref, "x", variant === "chips");

  const list = buttons.map((button) =>
    button.pickLanguage ? (
      <TranslateButton
        key={button.id}
        button={button}
        variant={variant}
        run={run}
      />
    ) : (
      <ButtonFace
        key={button.id}
        button={button}
        variant={variant}
        onClick={() => run(button)}
      />
    ),
  );
  if (variant === "chips")
    return (
      <div
        ref={ref}
        className="ai-buttons-chips tx-scroll-fade"
        role="group"
        aria-label={t.aiButtonsLabel}
      >
        {list}
      </div>
    );
  return (
    <div className="ai-buttons">
      <p className="ai-buttons-scope">{scopeLine(t, lang, scope())}</p>
      <div
        ref={ref}
        className="ai-buttons-grid"
        role="group"
        aria-label={t.aiButtonsLabel}
      >
        {list}
      </div>
    </div>
  );
}

function ButtonFace({
  button,
  variant,
  menu,
  onClick,
}: {
  button: AiButton;
  variant: "grid" | "chips";
  /** The language menu's props, when a click opens it. */
  menu?: ReturnType<typeof useMenuButton>["button"];
  onClick?: () => void;
}) {
  const Icon = AI_BUTTON_ICONS[button.icon];
  return (
    <button
      type="button"
      className={`tx-button ai-button${variant === "chips" ? " small" : ""}`}
      data-ai-button={button.id}
      onClick={onClick}
      {...menu}
    >
      <Icon className="ai-button-icon" />
      <span className="tx-truncate">{button.label}</span>
    </button>
  );
}

/** Translate: the first click asks for a language, kept for the next; the
 *  caret beside it asks again. A language picked runs it. */
function TranslateButton({
  button,
  variant,
  run,
}: {
  button: AiButton;
  variant: "grid" | "chips";
  run: Run;
}) {
  const { settings, setSettings, t } = useSettings();
  const chosen = settings.aiTranslateTo;
  const menu = useMenuButton(
    () =>
      LANGS.map((code) => ({
        label: languageName(settings.language, code),
        checked: code === chosen,
        onSelect: () => {
          setSettings({ aiTranslateTo: code });
          run(button, code);
        },
      })),
    { title: t.aiButtonsLanguage },
  );
  if (!chosen)
    return (
      <>
        <ButtonFace button={button} variant={variant} menu={menu.button} />
        {menu.menu}
      </>
    );
  return (
    <span className="ai-button-split">
      <ButtonFace
        button={button}
        variant={variant}
        onClick={() => run(button)}
      />
      <button
        type="button"
        className="tx-icon-button ai-button-more"
        aria-label={t.aiButtonsLanguage}
        {...menu.button}
      >
        <ChevronDownIcon />
      </button>
      {menu.menu}
    </span>
  );
}

/** Keys 1-9 press the buttons while the panel has the keys outside a text
 *  field. */
function useNumberKeys(
  ref: React.RefObject<HTMLElement | null>,
  on: boolean,
  count: number,
) {
  const latest = useLatest(count);
  useEffect(() => {
    if (!on) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.metaKey || e.ctrlKey || e.altKey || isImeKey(e)) return;
      const grid = ref.current;
      const view = grid?.closest(".agent-panel-view");
      const focused = document.activeElement;
      if (!grid || !view || !(focused instanceof HTMLElement)) return;
      if (!view.contains(focused)) return;
      const typing =
        focused.isContentEditable || focused.matches("input, textarea, select");
      const at = buttonAtKey(e.key, latest.current, typing);
      if (at === null) return;
      e.preventDefault();
      grid.querySelectorAll<HTMLElement>("[data-ai-button]")[at]?.click();
    };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [ref, on, latest]);
}
