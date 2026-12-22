import { fill } from "../../platform/i18n/fill";
import type { Strings } from "../../platform/i18n/strings";
import type { TextEncoding } from "../../platform/bindings/files";
import { useMenuButton } from "../../ui/controls/useMenuButton";
import { notPlainUtf8, type TabDisk } from "../../editor/document/tab-disk";

/** Each encoding's name as editors print it. */
const NAMES: Record<TextEncoding, string> = {
  utf8: "UTF-8",
  utf16le: "UTF-16 LE",
  utf16be: "UTF-16 BE",
  gb18030: "GB18030",
  gbk: "GBK",
};

/** What the badge reads for `disk`: its encoding, a UTF-8 BOM said. */
const encodingName = (disk: TabDisk): string =>
  disk.encoding === "utf8" || !disk.encoding
    ? "UTF-8 BOM"
    : NAMES[disk.encoding];

/** The file's encoding, beside the count, only while it isn't plain
 *  UTF-8; pressed, Convert to UTF-8, which the next save writes. */
export function EncodingBadge({
  disk,
  onConvert,
  t,
}: {
  disk: TabDisk | null;
  onConvert: () => void;
  t: Strings;
}) {
  const shown = notPlainUtf8(disk);
  const name = shown ? encodingName(disk) : "";
  const { button, menu } = useMenuButton(
    () => [{ label: t.encodingConvertToUtf8, onSelect: onConvert }],
    { title: fill(t.encodingSavedIn, { encoding: name }), alignEnd: true },
  );
  if (!shown) return null;
  return (
    <>
      <button type="button" className="encoding-badge" {...button}>
        {name}
      </button>
      {menu}
    </>
  );
}
