import type { Strings } from "../../../platform/i18n/strings";
import {
  DOC_LETTER_SPACINGS,
  DOC_LINE_SPACINGS,
  DOC_TEXT_SIZES,
  LETTER_SPACING_BY,
  type DocLetterSpacing,
  type DocLineSpacing,
  type DocTextSize,
} from "../../../platform/prefs/SettingsContext";
import type { SettingsPageProps } from "../pages/types";
import { letterSpacingBy } from "../../../platform/prefs/settings-normalise";
import { Select } from "../../../ui/controls/Select";
import { SettingRow } from "./controls";
import { FontRow } from "./font-row";
import { SettingsFold } from "./settings-fold";
import { NumberField } from "../../../ui/controls/NumberField";
import { fill } from "../../../platform/i18n/fill";

/** The reader's own size, spacing and font for the document, over the
 *  theme's: folded under one row that says whether any is set. */

const LINE_SPACING_LABELS: Record<DocLineSpacing, keyof Strings> = {
  auto: "docLineSpacingAuto",
  compact: "docLineSpacingCompact",
  standard: "docLineSpacingStandard",
  relaxed: "docLineSpacingRelaxed",
};

const SPACING_LABELS: Record<DocLetterSpacing, keyof Strings> = {
  auto: "docLetterSpacingAuto",
  normal: "docLetterSpacingNormal",
  expanded: "docLetterSpacingExpanded",
  condensed: "docLetterSpacingCondensed",
};

type Props = Pick<SettingsPageProps, "t" | "settings" | "setSettings">;

export function DocTextFold({ t, settings, setSettings }: Props) {
  const custom =
    settings.docTextSize !== "auto" ||
    settings.docLineSpacing !== "auto" ||
    settings.docFont !== "" ||
    settings.docLetterSpacing !== "auto";
  return (
    <SettingsFold
      label={t.docTextLabel}
      value={custom ? t.docTextCustom : t.docTextSizeAuto}
    >
      <FontRow
        t={t}
        label={t.docFontLabel}
        auto={t.docFontAuto}
        language={settings.language}
        value={settings.docFont}
        onPick={(docFont) => setSettings({ docFont })}
      />
      <SettingRow label={t.docTextSizeLabel}>
        <Select
          className="settings-select"
          aria-label={t.docTextSizeLabel}
          value={String(settings.docTextSize)}
          onChange={(e) =>
            setSettings({
              docTextSize: (e.target.value === "auto"
                ? "auto"
                : Number(e.target.value)) as DocTextSize,
            })
          }
        >
          {DOC_TEXT_SIZES.map((size) => (
            <option key={size} value={String(size)}>
              {size === "auto" ? t.docTextSizeAuto : `${size} px`}
            </option>
          ))}
        </Select>
      </SettingRow>
      <LetterSpacingRow t={t} settings={settings} setSettings={setSettings} />
      <SettingRow label={t.docLineSpacingLabel}>
        <Select
          className="settings-select"
          aria-label={t.docLineSpacingLabel}
          value={settings.docLineSpacing}
          onChange={(e) =>
            setSettings({
              docLineSpacing: e.target.value as DocLineSpacing,
            })
          }
        >
          {DOC_LINE_SPACINGS.map((spacing) => (
            <option key={spacing} value={spacing}>
              {t[LINE_SPACING_LABELS[spacing]] as string}
            </option>
          ))}
        </Select>
      </SettingRow>
    </SettingsFold>
  );
}

/** Word-style character spacing: expanded or condensed by a number of pt. */
function LetterSpacingRow({ t, settings, setSettings }: Props) {
  const adjustable =
    settings.docLetterSpacing === "expanded" ||
    settings.docLetterSpacing === "condensed";
  return (
    <SettingRow label={t.docLetterSpacingLabel}>
      <div className="settings-letter-spacing">
        <Select
          className="settings-select"
          aria-label={t.docLetterSpacingLabel}
          value={settings.docLetterSpacing}
          onChange={(e) =>
            setSettings({
              docLetterSpacing: e.target.value as DocLetterSpacing,
            })
          }
        >
          {DOC_LETTER_SPACINGS.map((spacing) => (
            <option key={spacing} value={spacing}>
              {t[SPACING_LABELS[spacing]] as string}
            </option>
          ))}
        </Select>
        {adjustable && (
          <NumberField
            label={t.docLetterSpacingBy}
            decreaseLabel={fill(t.numberDecrease, {
              label: t.docLetterSpacingLabel,
            })}
            increaseLabel={fill(t.numberIncrease, {
              label: t.docLetterSpacingLabel,
            })}
            value={settings.docLetterSpacingBy}
            placeholder={settings.docLetterSpacingBy}
            min={LETTER_SPACING_BY.min}
            max={LETTER_SPACING_BY.max}
            step={LETTER_SPACING_BY.step}
            unit="pt"
            onChange={(by) =>
              by !== null &&
              setSettings({ docLetterSpacingBy: letterSpacingBy(by) })
            }
          />
        )}
      </div>
    </SettingRow>
  );
}
