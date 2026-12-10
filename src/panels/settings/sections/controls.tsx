import { showConfirm } from "../../../ui/controls/app-dialog";
import { fill } from "../../../platform/i18n/fill";
import { useEffect, useId, useRef, type ReactNode } from "react";
import { useSettings } from "../../../platform/prefs/SettingsContext";
import { resolveStrings, type Strings } from "../../../platform/i18n/strings";
import { ChevronIcon } from "../../../ui/controls/icons";
import { InfoTip } from "../../../ui/controls/InfoTip";
import { useStackWhenTall } from "../../../ui/controls/fit-steps";
import { isImeKey } from "../../../platform/utils/ime";

/** For a field that takes a machine-read value rather than prose: iOS would
 *  capitalise and autocorrect it into an id the provider rejects. */
export const VERBATIM_INPUT = {
  autoCapitalize: "off",
  autoCorrect: "off",
  spellCheck: false,
} as const;

/**
 * One setting: its name on the left, its control on the right. `help` is the
 * explanation a label can't carry, behind a "?"; `hint` is something live
 * under the label, a value or a status.
 */
export function SettingRow({
  label,
  help,
  hint,
  error,
  children,
}: {
  label: ReactNode;
  help?: ReactNode;
  hint?: ReactNode;
  error?: string | null;
  children?: ReactNode;
}) {
  // A long name beside the control would stand in a column of words.
  const row = useRef<HTMLDivElement>(null);
  useStackWhenTall(row, ".settings-row-label");
  return (
    <div className="settings-row" ref={row}>
      <div className="settings-row-text">
        <div className="settings-row-label">
          {label}
          {help && <RowHelp label={label}>{help}</RowHelp>}
        </div>
        {hint && <div className="settings-row-hint">{hint}</div>}
        {error && <div className="settings-error">{error}</div>}
      </div>
      {children && <div className="settings-row-control">{children}</div>}
    </div>
  );
}

/** A row's "?", named after the row: "More about …". */
export function RowHelp({
  label,
  children,
}: {
  label: ReactNode;
  children: ReactNode;
}) {
  const { settings } = useSettings();
  const t = resolveStrings(settings.language);
  return (
    <InfoTip
      label={
        typeof label === "string"
          ? fill(t.infoTipLabel, { label })
          : t.infoTipLabelPlain
      }
    >
      {children}
    </InfoTip>
  );
}

/** A page's rarely needed settings, folded away at its foot. */
export function AdvancedFold({
  t,
  className,
  children,
}: {
  t: Strings;
  className?: string;
  children: ReactNode;
}) {
  return (
    <details
      className={`disclosure settings-advanced${className ? ` ${className}` : ""}`}
    >
      <summary>{t.agentAdvancedGroupLabel}</summary>
      <div className="settings-advanced-body">{children}</div>
    </details>
  );
}

/** A row that opens something - a guide as a document, a page of Settings:
 *  the whole row is the button. */
export function LinkRow({
  label,
  onOpen,
  className,
}: {
  label: string;
  onOpen: () => void;
  className?: string;
}) {
  return (
    <button
      type="button"
      className={`settings-row settings-link-row${className ? ` ${className}` : ""}`}
      onClick={onOpen}
    >
      <span className="settings-row-label">{label}</span>
      <ChevronIcon className="settings-link-chevron" />
    </button>
  );
}

/** A switch row. Only the switch toggles it - a click on the row's words
 *  or its "?" must not change a setting; the switch is named by the label. */
export function ToggleRow({
  label,
  help,
  hint,
  checked,
  onChange,
}: {
  label: string;
  help?: ReactNode;
  /** What is live under the label - a status, as SettingRow's. */
  hint?: ReactNode;
  checked: boolean;
  onChange: (checked: boolean) => void;
}) {
  const id = useId();
  return (
    <div className="settings-row settings-toggle-row">
      <div className="settings-row-text">
        <div className="settings-row-label">
          <span id={`${id}-label`}>{label}</span>
          {help && <RowHelp label={label}>{help}</RowHelp>}
        </div>
        {hint && <div className="settings-row-hint">{hint}</div>}
      </div>
      <input
        id={id}
        type="checkbox"
        className="tx-switch"
        role="switch"
        aria-labelledby={`${id}-label`}
        checked={checked}
        onChange={(e) => onChange(e.target.checked)}
      />
    </div>
  );
}

/** A row with a text field for a machine-read value (an address, a field
 *  name), written as it is typed. */
export function TextRow({
  label,
  help,
  type = "text",
  placeholder,
  value,
  onChange,
}: {
  label: string;
  help?: ReactNode;
  type?: "text" | "url";
  placeholder?: string;
  value: string;
  onChange: (value: string) => void;
}) {
  // Named by the label alone: the "?" sits inside the <label>.
  const id = useId();
  return (
    <label className="settings-row image-settings-row" htmlFor={id}>
      <div className="settings-row-label">
        <span id={`${id}-label`}>{label}</span>
        {help && <RowHelp label={label}>{help}</RowHelp>}
      </div>
      <input
        id={id}
        aria-labelledby={`${id}-label`}
        {...VERBATIM_INPUT}
        className="tx-input settings-text-input image-settings-input"
        type={type}
        placeholder={placeholder}
        value={value}
        onChange={(e) => onChange(e.target.value)}
      />
    </label>
  );
}

/** How a key reads in its field: its first six and last four characters
 *  around ***; a short one, still being typed, as dots. */
function maskKey(key: string): string {
  if (key.length <= 12) return "•".repeat(key.length);
  return `${key.slice(0, 6)}***${key.slice(-4)}`;
}

/** Whether the field's text is selected from end to end (an empty field
 *  counts: whatever comes in is the whole key). */
function wholeSelected(el: HTMLInputElement): boolean {
  return el.selectionStart === 0 && el.selectionEnd === el.value.length;
}

/**
 * A key's field, showing it masked. A password field would show a row of
 * dots and offer to save it. The field holds the mask, so every edit is
 * taken before the browser makes it.
 */
export function MaskedKeyInput({
  label,
  placeholder,
  value,
  onChange,
  className = "tx-input settings-text-input api-key-input",
}: {
  label: string;
  placeholder: string;
  value: string;
  onChange: (value: string) => void;
  className?: string;
}) {
  const ref = useRef<HTMLInputElement>(null);
  const latest = useRef({ value, onChange });
  latest.current = { value, onChange };
  // React's onBeforeInput is a keypress, not the beforeinput a deletion
  // also sends.
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const onBeforeInput = (e: InputEvent) => {
      if (isImeKey(e) || e.inputType === "insertFromPaste") return;
      e.preventDefault();
      const { value, onChange } = latest.current;
      const whole = wholeSelected(el) && el.value !== "";
      if (e.inputType.startsWith("delete")) {
        onChange(whole ? "" : value.slice(0, -1));
      } else if (e.data) {
        onChange(whole ? e.data : value + e.data);
      }
    };
    el.addEventListener("beforeinput", onBeforeInput);
    return () => el.removeEventListener("beforeinput", onBeforeInput);
  }, []);
  return (
    <input
      ref={ref}
      type="text"
      className={className}
      aria-label={label}
      placeholder={placeholder}
      autoComplete="off"
      {...VERBATIM_INPUT}
      value={maskKey(value)}
      onPaste={(e) => {
        e.preventDefault();
        const text = e.clipboardData.getData("text").trim();
        onChange(wholeSelected(e.currentTarget) ? text : value + text);
      }}
      // An edit the browser made anyway (an input method's): the field's
      // text is the key unless it still holds the mask.
      onChange={(e) => {
        const text = e.target.value;
        if (!text.includes("***") && !text.includes("•")) onChange(text);
      }}
      onCopy={(e) => e.preventDefault()}
      onCut={(e) => {
        e.preventDefault();
        if (wholeSelected(e.currentTarget)) onChange("");
      }}
    />
  );
}

export function SecretInput({
  t,
  label,
  saved,
  value,
  onChange,
  onSave,
  onClear,
  placeholder = t.apiKeyPlaceholder,
  saveDisabled,
}: {
  t: Strings;
  label: string;
  saved: boolean;
  value: string;
  onChange: (value: string) => void;
  onSave: () => void;
  onClear: () => void;
  placeholder?: string;
  saveDisabled?: boolean;
}) {
  return saved ? (
    <div className="api-key-configured">
      <span className="settings-row-hint">{t.apiKeyConfigured}</span>
      <button
        className="tx-button text-button settings-inline-button"
        onClick={() =>
          void showConfirm(fill(t.apiKeyClearAsk, { name: label }), {
            okLabel: t.apiKeyClear,
            cancelLabel: t.cancel,
            danger: true,
          }).then((ok) => ok && onClear())
        }
      >
        {t.apiKeyClear}
      </button>
    </div>
  ) : (
    <div className="api-key-input-row">
      <MaskedKeyInput
        label={label}
        placeholder={placeholder}
        value={value}
        onChange={onChange}
      />
      <button
        className="tx-button text-button settings-inline-button"
        onClick={onSave}
        disabled={saveDisabled}
      >
        {t.apiKeySave}
      </button>
    </div>
  );
}
