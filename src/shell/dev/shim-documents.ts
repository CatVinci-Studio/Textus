/**
 * The backend's document commands (src-tauri/src/disk.rs) in the
 * browser, made from the shim's own file commands - `read_text_file`,
 * `write_text_file`, `file_mtime_ms`, which tests seed and can answer -
 * so the browser keeps one model of a file, as the backend does: its
 * version is its time there.
 */

import { ownError } from "../../platform/utils/error-text";

type Invoke = (cmd: string, args: unknown) => unknown;

/** The version of a file no time is told for (a canned read). */
const UNTIMED = "shim:untimed";

/** The text each untimed file had as last read or written: a save over
 *  one rewritten since (a test's other app) is a conflict, as a version
 *  would tell. */
const untimedText = new Map<string, unknown>();

const versionOf = async (invoke: Invoke, path: string) => {
  const ms = (await invoke("file_mtime_ms", { path })) as number | null;
  return ms === null || ms === undefined ? null : `shim:${ms}`;
};

const stateOf = async (invoke: Invoke, path: string) => {
  const version = await versionOf(invoke, path);
  return version === null ? { kind: "gone" } : { kind: "present", version };
};

/** The answer to `cmd` when it is a document command, else undefined. */
export function documentCommand(
  cmd: string,
  args: Record<string, unknown> | undefined,
  invoke: Invoke,
): Promise<unknown> | undefined {
  const path = String(args?.path ?? "");
  switch (cmd) {
    case "disk_state":
      return stateOf(invoke, path);
    case "read_document":
      return (async () => {
        const text = await invoke("read_text_file", { path });
        if (text === null || text === undefined)
          throw new Error("No such file or directory (os error 2)");
        const version = (await versionOf(invoke, path)) ?? UNTIMED;
        if (version === UNTIMED) untimedText.set(path, text);
        const encoding =
          (await invoke("dev_text_encoding", { path })) ?? "utf8";
        return { text, version, encoding };
      })();
    case "write_document":
      return (async () => {
        const expected = (args?.expected ?? null) as string | null;
        // Windows' GBK holds no character past the BMP (an emoji): refused
        // as the backend's encode refuses it.
        if (
          args?.encoding === "gbk" &&
          /[\u{10000}-\u{10FFFF}]/u.test(String(args?.text))
        )
          throw new Error(ownError("notInEncoding"));
        if (expected === UNTIMED && untimedText.has(path)) {
          const now = await Promise.resolve()
            .then(() => invoke("read_text_file", { path }))
            .catch(() => null);
          if (now !== untimedText.get(path))
            return { kind: "changed", version: UNTIMED };
        } else if (expected !== null && expected !== UNTIMED) {
          const now = await versionOf(invoke, path);
          if (now === null) return { kind: "gone" };
          if (now !== expected) return { kind: "changed", version: now };
        }
        // The encoding goes along, for the shim to keep (dev_text_encoding).
        const encoding = args?.encoding ?? "utf8";
        await invoke("write_text_file", {
          path,
          contents: args?.text,
          encoding,
        });
        const version = (await versionOf(invoke, path)) ?? UNTIMED;
        if (version === UNTIMED) untimedText.set(path, args?.text);
        return { kind: "saved", path, version, encoding };
      })();
  }
  return undefined;
}
