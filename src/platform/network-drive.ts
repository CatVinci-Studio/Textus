import { parentDir } from "../utils/path";
import { fs } from "./ipc";

/** Each folder asked about, and whether it is on a network drive. */
const known = new Map<string, boolean>();
const asking = new Set<string>();

/**
 * Whether the file at `path` is on a network drive, as far as is known
 * yet: asked once per folder, the answer coming later; until then false,
 * so a check that waits on it behaves as for a local file.
 */
export function onNetworkDrive(path: string): boolean {
  const dir = parentDir(path) ?? path;
  const answer = known.get(dir);
  if (answer !== undefined) return answer;
  if (!asking.has(dir)) {
    asking.add(dir);
    void fs.onNetworkDrive(dir).then((far) => {
      known.set(dir, far);
      asking.delete(dir);
    });
  }
  return false;
}
