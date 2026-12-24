import { useEffect, useState } from "react";
import { fill } from "../../../platform/i18n/fill";
import type { Strings } from "../../../platform/i18n/strings";
import { catalogChanges } from "../../plugins/store/readme";
import { PluginMarkdown } from "./PluginArt";
import { SettingsGroup } from "./SettingsGroup";

/** What an update of plugin `id` brings, before it is installed: its
 *  README's list of changes from `installed` to `offered`. Says so when
 *  the plugin keeps no such list, and when it couldn't be fetched. */
export function PluginChanges({
  id,
  installed,
  offered,
  t,
}: {
  id: string;
  installed: string;
  offered: string;
  t: Strings;
}) {
  /** Null while it is fetched. */
  const [changes, setChanges] = useState<string | { failed: true } | null>(
    null,
  );
  useEffect(() => {
    let live = true;
    setChanges(null);
    catalogChanges(id, installed, offered).then(
      (text) => live && setChanges(text),
      () => live && setChanges({ failed: true }),
    );
    return () => {
      live = false;
    };
  }, [id, installed, offered]);
  if (changes === null) return null;
  const title = fill(t.pluginChanges, { version: offered });
  if (typeof changes === "string" && changes)
    return (
      <div className="plugin-changes">
        <h2 className="settings-group-title">{title}</h2>
        <PluginMarkdown markdown={changes} label={title} folds />
      </div>
    );
  return (
    <SettingsGroup title={title}>
      <p className="tx-list-note">
        {changes === "" ? t.pluginChangesNone : t.pluginChangesFailed}
      </p>
    </SettingsGroup>
  );
}
