import { useId } from "react";
import type { Strings } from "../../platform/i18n/strings";
import { ChevronIcon } from "../../ui/controls/icons";
import {
  SETTINGS_GROUPS,
  settingsPages,
  settingsSections,
  type SettingsSection,
} from "./settings-pages";

/** A phone's list of Settings' pages, as the desktop's sidebar has them:
 *  in its order, a group's pages in a card of their own under the group's
 *  name, the pages around them in cards between. Each row pushes its page. */
export function PhoneSettingsList({
  t,
  onOpen,
}: {
  t: Strings;
  onOpen: (id: string) => void;
}) {
  const id = useId();
  return (
    <nav className="settings-phone-list" aria-label={t.settingsTitle}>
      {settingsSections(settingsPages()).map((section, i) => (
        <Section
          key={section.group ?? `pages-${i}`}
          section={section}
          headingId={`${id}-${i}`}
          t={t}
          onOpen={onOpen}
        />
      ))}
    </nav>
  );
}

function Section({
  section,
  headingId,
  t,
  onOpen,
}: {
  section: SettingsSection;
  headingId: string;
  t: Strings;
  onOpen: (id: string) => void;
}) {
  const group = section.group && SETTINGS_GROUPS[section.group];
  return (
    <section
      className="settings-phone-section"
      aria-labelledby={group ? headingId : undefined}
    >
      {group && (
        <h2 id={headingId} className="settings-phone-heading">
          <group.Icon className="settings-phone-icon" />
          {group.label(t)}
        </h2>
      )}
      <div className="settings-phone-card">
        {section.pages.map((page) => (
          <button
            key={page.id}
            type="button"
            className="settings-nav-item"
            onClick={() => onOpen(page.id)}
          >
            {page.Icon && <page.Icon className="settings-phone-icon" />}
            <span className="settings-phone-label">{page.label(t)}</span>
            <ChevronIcon className="settings-nav-chevron" />
          </button>
        ))}
      </div>
    </section>
  );
}
