import { invoke } from "@tauri-apps/api/core";
import { IpcError } from "./backend";
import type { SavedImage } from "./bindings/files";

/**
 * The commands that answer or take raw bytes: Rust hands those over
 * outside JSON, so no function is generated for them. They are named
 * here, each with its Rust signature by hand, and nowhere else.
 */

async function call<T>(
  command: string,
  args?: object | Uint8Array | string,
  options?: { headers: Record<string, string> },
): Promise<T> {
  try {
    return await invoke<T>(
      command,
      args as Record<string, unknown> | undefined,
      options,
    );
  } catch (err) {
    throw new IpcError(command, err);
  }
}

export const backendBytes = {
  /** plugins/files.rs */
  plugin_file: (id: string, rel: string) =>
    call<ArrayBuffer>("plugin_file", { id, rel }),
  plugin_read_resource: (id: string, path: string) =>
    call<ArrayBuffer>("plugin_read_resource", { id, path }),
  plugin_fs_read: (id: string, root: string, path: string) =>
    call<ArrayBuffer>("plugin_fs_read", { id, root, path }),
  plugin_ssh_read: (id: string, session: number, path: string) =>
    call<ArrayBuffer>("plugin_ssh_read", { id, session, path }),
  /** commands/fs.rs: the picture is the request's body, where it goes
   *  and its name ride in the headers. */
  save_pasted_image: (
    body: Uint8Array | string,
    headers: Record<string, string>,
  ) => call<SavedImage>("save_pasted_image", body, { headers }),
};
