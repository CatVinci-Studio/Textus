import type { Lang } from "../../../platform/i18n/langs";
import type { Strings } from "../../../platform/i18n/strings";
import { Select } from "../../../ui/controls/Select";
import { SettingRow } from "./controls";
import { useFontChoices } from "./font-choices";

/** One font picked from those installed; "" (named `auto`) for none. */
export function FontRow({
  t,
  label,
  auto,
  language,
  value,
  onPick,
}: {
  t: Strings;
  label: string;
  auto: string;
  language: Lang;
  value: string;
  onPick: (font: string) => void;
}) {
  const { recommended, more } = useFontChoices(language);
  // A font chosen on another machine still shows as the choice.
  const chosenElsewhere =
    value && ![...recommended, ...more].some((c) => c.value === value);
  return (
    <SettingRow label={label}>
      <Select
        className="settings-select"
        aria-label={label}
        value={value}
        onChange={(e) => onPick(e.target.value)}
      >
        <option value="">{auto}</option>
        {chosenElsewhere && <option value={value}>{value}</option>}
        {recommended.map((c) => (
          <option key={c.value} value={c.value}>
            {c.label}
          </option>
        ))}
        {more.length > 0 && (
          <optgroup label={t.docFontMore}>
            {more.map((c) => (
              <option key={c.value} value={c.value}>
                {c.label}
              </option>
            ))}
          </optgroup>
        )}
      </Select>
    </SettingRow>
  );
}
