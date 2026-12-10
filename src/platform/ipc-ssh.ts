import { backend } from "./backend";
import type * as Generated from "./bindings/plugin-access";
import { backendBytes } from "./backend-bytes";

/** A plugin's links to servers through the user's own ssh (desktop). */
export const ssh = {
  hosts: (id: string) => backend.plugins.plugin_ssh_hosts(id),
  /** The user's yes to `id` reaching `host`, kept. */
  allow: (id: string, host: string) =>
    backend.plugins.plugin_ssh_allow(id, host),
  connect: (id: string, host: string) =>
    backend.plugins.plugin_ssh_connect(id, host),
  home: (id: string, session: number) =>
    backend.plugins.plugin_ssh_home(id, session),
  list: (
    id: string,
    session: number,
    path: string,
  ): Promise<Generated.RemoteEntry[]> =>
    backend.plugins.plugin_ssh_list(id, session, path),
  read: async (id: string, session: number, path: string) =>
    new Uint8Array(await backendBytes.plugin_ssh_read(id, session, path)),
  write: (
    id: string,
    session: number,
    path: string,
    contents: string,
    base64: boolean,
  ) => backend.plugins.plugin_ssh_write(id, session, path, contents, base64),
  create: (id: string, session: number, path: string, folder: boolean) =>
    backend.plugins.plugin_ssh_create(id, session, path, folder),
  rename: (id: string, session: number, from: string, to: string) =>
    backend.plugins.plugin_ssh_rename(id, session, from, to),
  remove: (id: string, session: number, path: string) =>
    backend.plugins.plugin_ssh_remove(id, session, path),
  /** One link, or (null) every link of the plugin. */
  close: (id: string, session: number | null) =>
    backend.plugins.plugin_ssh_close(id, session),
};
