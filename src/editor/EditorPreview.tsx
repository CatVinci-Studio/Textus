import { useEffect, useRef, type MutableRefObject } from "react";
import { drawPreview, type PreviewHandle } from "./preview-editor";
import { useLatest } from "../platform/utils/hooks/useLatest";
import type { Settings } from "../platform/prefs/SettingsContext";

/** Markdown drawn read-only by the editor itself (preview-editor): made
 *  once, only the blocks that change drawn again, let go as it leaves. */
export function EditorPreview({
  markdown,
  docPath,
  label,
  settings,
  page = false,
  className,
  handleRef,
}: {
  markdown: string;
  /** Where its pictures and links are found from. */
  docPath: string | null;
  /** What a screen reader calls it. */
  label: string;
  /** The settings it draws by, live; else as stored. */
  settings?: { readonly current: Settings };
  /** A page of its own (the split view's), not part of one. */
  page?: boolean;
  className?: string;
  /** Given the preview once it is made (the split view reads its blocks). */
  handleRef?: MutableRefObject<PreviewHandle | null>;
}) {
  const markdownRef = useLatest(markdown);
  const labelRef = useLatest(label);
  const settingsRef = useLatest(settings);
  const root = useRef<HTMLDivElement>(null);
  const ownHandle = useRef<PreviewHandle | null>(null);
  const handle = handleRef ?? ownHandle;

  useEffect(() => {
    let live = true;
    let made: PreviewHandle | null = null;
    void drawPreview(
      root.current!,
      markdownRef.current,
      docPath,
      () => labelRef.current,
      settingsRef.current,
      page,
    ).then((preview) => {
      if (!live) return preview.destroy();
      made = preview;
      handle.current = preview;
      // What changed while it was made.
      preview.update(markdownRef.current);
    });
    return () => {
      live = false;
      handle.current = null;
      made?.destroy();
    };
  }, [docPath, labelRef, markdownRef, settingsRef, page, handle]);

  useEffect(() => {
    handle.current?.update(markdown);
  }, [markdown, handle]);

  // A page's column, held where it was as its pane changes width (carry.ts).
  return (
    <div
      ref={root}
      className={className}
      data-frame-column={page ? "" : undefined}
    />
  );
}
