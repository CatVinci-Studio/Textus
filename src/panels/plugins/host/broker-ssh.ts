import { showConfirm } from "../../../ui/controls/app-dialog";
import { fill } from "../../../platform/i18n/fill";
import { isDesktopApp } from "../../../platform/capabilities";
import { ssh } from "../../../platform/ipc-ssh";
import { toBase64 } from "../../../platform/utils/base64";
import { type PluginScope } from "./broker-scope";
import { withParams } from "./api-params";
import { errorText } from "../../../platform/utils/error-text";

/** What Rust refuses a link with until the user answers; it arrives
 *  wrapped in an IpcError, so it is read with errorText. */
const NOT_ALLOWED = "plugin-ssh-not-allowed";

/** Takes a stopped plugin's links down. */
export function stopPluginSsh(plugin: string): void {
  if (isDesktopApp) void ssh.close(plugin, null).catch(() => {});
}

const sessionOf = (value: unknown): number => {
  if (typeof value !== "number" || !Number.isInteger(value))
    throw new Error("session is a number connect gave.");
  return value;
};

/** `textus.ssh`: a folder on a server through the user's own ssh; each host
 *  asked of the user once per plugin. */
export function sshHandlers(p: PluginScope) {
  const desktop = () => {
    if (!isDesktopApp) throw new Error("SSH is on the desktop only.");
  };
  /** ssh's reason in the user's words. */
  const said = (error: unknown, host: string): Error => {
    const text = errorText(error);
    const t = p.t();
    if (text.startsWith("ssh-unknown-host"))
      return new Error(fill(t.pluginSshUnknownHost, { host }));
    if (text.startsWith("ssh-needs-login"))
      return new Error(fill(t.pluginSshNeedsLogin, { host }));
    return error instanceof Error ? error : new Error(text);
  };
  return {
    "ssh.hosts": () => {
      desktop();
      return ssh.hosts(p.id);
    },
    "ssh.connect": withParams({ host: "string" }, async ({ host: name }) => {
      desktop();
      try {
        return await ssh.connect(p.id, name);
      } catch (error) {
        if (errorText(error) !== NOT_ALLOWED) throw said(error, name);
      }
      const t = p.t();
      const ok = await showConfirm(
        fill(t.pluginSshAsk, { plugin: p.name(), host: name }),
        { title: p.name(), okLabel: t.pluginAiAllow, cancelLabel: t.cancel },
      );
      if (!ok) throw new Error("The user didn't allow it.");
      await ssh.allow(p.id, name);
      return ssh.connect(p.id, name).catch((error) => {
        throw said(error, name);
      });
    }),
    "ssh.home": withParams({ session: "unknown" }, ({ session }) =>
      ssh.home(p.id, sessionOf(session)),
    ),
    "ssh.list": withParams(
      { session: "unknown", path: "string" },
      ({ session, path }) => ssh.list(p.id, sessionOf(session), path),
    ),
    "ssh.read": withParams(
      { session: "unknown", path: "string" },
      ({ session, path }) => ssh.read(p.id, sessionOf(session), path),
    ),
    "ssh.write": withParams(
      { session: "unknown", path: "string", data: "string|bytes" },
      ({ session, path, data }) =>
        data instanceof Uint8Array
          ? ssh.write(p.id, sessionOf(session), path, toBase64(data), true)
          : ssh.write(p.id, sessionOf(session), path, data, false),
    ),
    "ssh.create": withParams(
      { session: "unknown", path: "string", folder: "boolean?" },
      ({ session, path, folder }) =>
        ssh.create(p.id, sessionOf(session), path, folder === true),
    ),
    "ssh.rename": withParams(
      { session: "unknown", from: "string", to: "string" },
      ({ session, from, to }) => ssh.rename(p.id, sessionOf(session), from, to),
    ),
    "ssh.delete": withParams(
      { session: "unknown", path: "string" },
      ({ session, path }) => ssh.remove(p.id, sessionOf(session), path),
    ),
    "ssh.close": withParams({ session: "unknown" }, ({ session }) =>
      ssh.close(p.id, sessionOf(session)),
    ),
  };
}
