import type { Settings } from "../../../platform/prefs/SettingsContext";
import {
  pageRows,
  type PageGroup,
  type RowEntry,
} from "../../../platform/prefs/settings-table";
import { Select } from "../../../ui/controls/Select";
import {
  AdvancedFold,
  LinkRow,
  SettingRow,
  TextRow,
  ToggleRow,
} from "../sections/controls";
import { CUSTOM_ROWS } from "../sections/custom-rows";
import { SettingsGroup } from "./SettingsGroup";
import type { SettingsPageProps } from "./types";

/** A built-in Settings page: its groups and their rows, read from the
 *  settings table. Common is the rows the table marks for it. */
export function TablePage({
  page,
  ...props
}: SettingsPageProps & { page: string }) {
  return (
    <>
      {pageRows(page, props.settings).map(({ group, rows }) => (
        <Group key={group.id} group={group} props={props}>
          {rows.map((entry, i) => (
            <Row key={entry.key ?? `row-${i}`} entry={entry} props={props} />
          ))}
        </Group>
      ))}
    </>
  );
}

function Group({
  group,
  props,
  children,
}: {
  group: PageGroup;
  props: SettingsPageProps;
  children: React.ReactNode;
}) {
  if (group.bare) return <>{children}</>;
  if (group.fold) return <AdvancedFold t={props.t}>{children}</AdvancedFold>;
  const title = group.title ? props.t[group.title] : group.text;
  return <SettingsGroup title={title}>{children}</SettingsGroup>;
}

/** One row: the component it names, a link, a text field, a list or a
 *  switch. */
function Row({ entry, props }: { entry: RowEntry; props: SettingsPageProps }) {
  const { t, settings, setSettings } = props;
  const { key, row } = entry;
  if (row.custom) {
    const Custom = CUSTOM_ROWS[row.custom];
    return <Custom {...props} setting={key} />;
  }
  const title = row.title ? t[row.title] : "";
  const link = row.link;
  if (link)
    return <LinkRow label={title} onOpen={() => props.openPage(link)} />;
  const value = row.value
    ? row.value(settings)
    : key && (settings[key] as unknown);
  const change = (picked: unknown) =>
    setSettings(
      row.change
        ? row.change(picked, settings)
        : // cast: the value is one of the key's own choices, or a switch's.
          ({ [key as string]: picked } as Partial<Settings>),
    );
  const help = row.help && t[row.help];
  const hint = row.hint && t[row.hint];
  const choices = row.choices;
  if (row.input)
    return (
      <TextRow
        label={title}
        help={help}
        type={row.input.type}
        placeholder={row.input.placeholder}
        value={String(value)}
        onChange={change}
      />
    );
  if (!choices)
    return (
      <ToggleRow
        label={title}
        help={help}
        hint={hint}
        checked={value === true}
        onChange={change}
      />
    );
  return (
    <SettingRow label={title} help={help} hint={hint}>
      <Select
        className="settings-select"
        aria-label={title}
        value={String(value)}
        onChange={(e) =>
          change(choices.find((c) => String(c.value) === e.target.value)?.value)
        }
      >
        {choices.map((c) => (
          <option key={String(c.value)} value={String(c.value)}>
            {c.label ? t[c.label] : c.text}
          </option>
        ))}
      </Select>
    </SettingRow>
  );
}
