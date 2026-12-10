import type { Permission } from "./store/manifest";
import PERMISSIONS from "./store/permissions.json";

const INCLUDES: Readonly<Record<string, readonly string[]>> =
  PERMISSIONS.includes;

/** Whether `granted` covers `permission`: itself, or one that includes it
 *  (writing files includes reading them, as every write goes through the
 *  folder's root) - permissions.json's `includes`, which the backend reads
 *  too. Its own module: the window checks it at startup without the API's
 *  table. */
export function grants(
  granted: readonly string[],
  permission: Permission,
): boolean {
  return granted.some(
    (g) => g === permission || !!INCLUDES[g]?.includes(permission),
  );
}
