import type { MutableRefObject } from "react";
import { EditorPreview } from "../EditorPreview";
import type { PreviewHandle } from "../preview-editor";
import { useSettings } from "../../platform/prefs/SettingsContext";
import { useLatest } from "../../platform/utils/hooks/useLatest";

/** The editor itself, read-only, with every syntax drawn: the preview
 *  shows exactly what the editor reads, by the live settings. */
export function SplitPreview({
  markdown,
  filePath,
  handleRef,
}: {
  markdown: string;
  filePath: string | null;
  handleRef: MutableRefObject<PreviewHandle | null>;
}) {
  const { settings, t } = useSettings();
  const settingsRef = useLatest(settings);
  return (
    <EditorPreview
      // Drawn afresh for a new line-break setting (line-breaks-plugin).
      key={settings.singleNewline}
      markdown={markdown}
      docPath={filePath}
      label={t.splitPreview}
      settings={settingsRef}
      page
      handleRef={handleRef}
      className="split-preview-editor milkdown"
    />
  );
}
