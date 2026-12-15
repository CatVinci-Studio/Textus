import { describe, expect, it, vi } from "vitest";

const ssh = vi.hoisted(() => ({
  connect: vi.fn(),
  allow: vi.fn(async () => null),
}));
vi.mock("../../../platform/ipc-ssh", () => ({ ssh }));
vi.mock("../../../platform/capabilities", () => ({ isDesktopApp: true }));
const confirm = vi.hoisted(() => vi.fn());
vi.mock("../../../ui/controls/app-dialog", () => ({ showConfirm: confirm }));

import en from "../../../platform/i18n/locales/en";
import { IpcError } from "../../../platform/backend";
import { standIn } from "../../../platform/utils/stand-in";
import { sshHandlers } from "./broker-ssh";
import type { PluginScope } from "./broker-scope";

const scope = standIn<PluginScope>({
  id: "catvinci.ssh",
  name: () => "SSH Folders",
  t: () => en,
});
const refused = (code: string) => new IpcError("plugin_ssh_connect", code);

describe("a plugin reaching a server", () => {
  it("asks the user about a new host, then connects", async () => {
    ssh.connect
      .mockRejectedValueOnce(refused("plugin-ssh-not-allowed"))
      .mockResolvedValueOnce(7);
    confirm.mockResolvedValueOnce(true);
    await expect(
      sshHandlers(scope)["ssh.connect"]({ host: "box" }),
    ).resolves.toBe(7);
    expect(confirm).toHaveBeenCalledTimes(1);
    expect(ssh.allow).toHaveBeenCalledWith("catvinci.ssh", "box");
  });

  it("says in words why ssh couldn't log in", async () => {
    ssh.connect.mockRejectedValueOnce(
      refused("ssh-needs-login: me@box: Permission denied (password)."),
    );
    await expect(
      sshHandlers(scope)["ssh.connect"]({ host: "box" }),
    ).rejects.toThrow(en.pluginSshNeedsLogin.split("{")[0]!);
  });
});
