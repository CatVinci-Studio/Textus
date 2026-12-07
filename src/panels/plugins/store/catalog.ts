import { fill } from "../../../platform/i18n/fill";
import {
  plugins as pluginsIpc,
  type PluginCatalogEntry,
} from "../../../platform/ipc";
import type { SkillEntry_Serialize as SkillEntry } from "../../../platform/bindings/plugins";
import { type PluginManifest } from "./manifest-types";
import { compareVersions } from "./versions";
import { currentStrings } from "../../../platform/i18n/current";
import { loadPlugins } from "../manager";
import { pluginName, pluginRecord } from "./plugin-records";
import { setPluginEnabled } from "../plugin-switches";
import { offeredHere } from "../plugin-platform";
import { pluginMatches } from "./plugin-records";
import { errorText } from "../../../platform/utils/error-text";
import { compareNames } from "../../../platform/utils/name-order";
import { createSubscribers } from "../../../platform/utils/store";

/**
 * The plugins Textus offers to install, from the textus-plugins catalog that
 * Rust fetches, checks and installs. No plugin comes with Textus.
 */

export interface CatalogItem {
  id: string;
  version: string;
  official: boolean;
  manifest: PluginManifest;
  size: number;
  /** Pictures of it at work, from the catalog's release. */
  screenshots: string[];
  /** Whether it has a README for its page (pluginReadme). */
  hasReadme: boolean;
  icon?: string;
  /** How many devices installed it, ever and in the last 30 days (not
   *  reinstalls or updates); unknown when uncounted. */
  installs?: number;
  installs30?: number;
  /** Its latest version's date, YYYY-MM-DD. */
  updated?: string;
  /** Not offered to install any more (merged into another); updated still. */
  unlisted?: boolean;
  /** The Textus it needs, when not this one: the backend reads its engine
   *  range (catalog/fitting.rs). */
  needsTextus: string | null;
}

export type { SkillEntry };

/** Ready with last time's list while a fresh one is fetched; `error` when
 *  fetching failed. `skills`: the skills the same catalog lists. */
export type CatalogState =
  | { status: "idle" | "loading" }
  | {
      status: "ready";
      items: CatalogItem[];
      skills: SkillEntry[];
      error?: string;
    }
  | { status: "failed"; error: string };

let state: CatalogState = { status: "idle" };
const subscribers = createSubscribers();

function publish(next: CatalogState) {
  state = next;
  subscribers.publish();
}

export const subscribeCatalog = subscribers.subscribe;

/** What the market offers to install: not installed, not unlisted. */
export function offeredItems(
  items: readonly CatalogItem[],
  installed: ReadonlySet<string>,
): CatalogItem[] {
  return items.filter((item) => !installed.has(item.id) && !item.unlisted);
}

export function catalogSnapshot(): CatalogState {
  return state;
}

/** A catalog entry whose manifest can't be read is left out (Rust leaves
 *  it out first). */
function item(entry: PluginCatalogEntry): CatalogItem | null {
  if (!entry.manifest) return null;
  return {
    id: entry.id,
    version: entry.version,
    official: entry.official,
    manifest: entry.manifest as PluginManifest,
    size: entry.size,
    screenshots: entry.screenshots,
    hasReadme: Object.keys(entry.readme).length > 0,
    icon: entry.icon ?? undefined,
    installs: entry.installs ?? undefined,
    installs30: entry.installs30 ?? undefined,
    updated: entry.updated ?? undefined,
    unlisted: entry.unlisted || undefined,
    needsTextus: entry.needsTextus ?? null,
  };
}

/** The catalog's plugins that run on this system and do something there. */
const items = (entries: PluginCatalogEntry[]) =>
  entries
    .map(item)
    .filter((i): i is CatalogItem => i !== null && offeredHere(i.manifest));

let fetching: Promise<void> | null = null;

/** The skills the catalog just read lists; none from an older backend. */
const skills = (): Promise<SkillEntry[]> =>
  pluginsIpc.skillCatalog().catch(() => []);

/** Fetches the catalog (again, with `force`). Last time's list shows at once
 *  the first time; when fetching fails, a list already shown stays. */
export function loadCatalog(force = false): Promise<void> {
  if (fetching) return fetching;
  if (!force && state.status === "ready") return Promise.resolve();
  fetching = (async () => {
    if (state.status !== "ready") {
      publish({ status: "loading" });
      const kept = await pluginsIpc.cachedCatalog().catch(() => null);
      if (kept)
        publish({
          status: "ready",
          items: items(kept),
          skills: await skills(),
        });
    }
    try {
      const fresh = items(await pluginsIpc.catalog());
      publish({ status: "ready", items: fresh, skills: await skills() });
    } catch (err) {
      const error = errorText(err);
      publish(
        state.status === "ready"
          ? { ...state, error }
          : { status: "failed", error },
      );
    }
  })().finally(() => {
    fetching = null;
  });
  return fetching;
}

/** Resolves once a list can be read: last time's at once when one is
 *  kept, else the fresh one (or its failure). For a lookup on the way to
 *  something else, such as which plugin opens a file: the fresh catalog is
 *  over a megabyte from the network, and waiting for it held the first
 *  script file opened by seconds. */
export function catalogAtHand(): Promise<void> {
  const loading = loadCatalog().catch(() => {});
  if (state.status === "ready") return Promise.resolve();
  return new Promise((resolve) => {
    const stop = subscribeCatalog(() => {
      if (state.status === "loading") return;
      stop();
      resolve();
    });
    void loading.then(() => {
      stop();
      resolve();
    });
  });
}

/** The Textus version the catalog's `item` needs, when it is newer than
 *  this one; null when it runs here. */
export const neededTextus = (item: CatalogItem): string | null =>
  item.needsTextus;

/** The catalog's item `id`, once the catalog is read. */
export function catalogItem(
  id: string | null | undefined,
  from: CatalogState = state,
): CatalogItem | undefined {
  return id && from.status === "ready"
    ? from.items.find((i) => i.id === id)
    : undefined;
}

/** The catalog's newer version of an installed plugin, if it has one that
 *  runs on this Textus; one that needs a newer Textus waits for it, and a
 *  developer's loaded folder is never replaced. */
export function updateFor(
  id: string,
  from: CatalogState = state,
): string | null {
  if (from.status !== "ready") return null;
  const record = pluginRecord(id);
  if (record?.origin !== "installed") return null;
  const installed = record.manifest?.version;
  const offered = catalogItem(id, from);
  return installed &&
    offered &&
    !neededTextus(offered) &&
    compareVersions(offered.version, installed) > 0
    ? offered.version
    : null;
}

/** Installs (or updates) `id` from the catalog. A new plugin is turned on,
 *  which asks for its permissions; an update keeps it as it was. One that
 *  needs a newer Textus is refused before anything is fetched. */
export async function installFromCatalog(id: string): Promise<void> {
  const offered = catalogItem(id);
  const needs = offered && neededTextus(offered);
  if (needs)
    throw new Error(
      fill(currentStrings().pluginNeedsTextus, { version: needs }),
    );
  const before = pluginRecord(id);
  await pluginsIpc.installFromCatalog(id);
  await loadPlugins(true);
  const wasOn = before?.status === "on";
  if (!before || wasOn) await setPluginEnabled(id, true);
}

export type CatalogSort = "popular" | "newest" | "name";

/** `list` in the order Get more shows: the most installed first, the
 *  latest updated, or by name in the UI language. Ties go by name. */
export function sortCatalog(
  list: CatalogItem[],
  by: CatalogSort,
): CatalogItem[] {
  const name = (i: CatalogItem) =>
    pluginName({ id: i.id, manifest: i.manifest });
  const byName = (a: CatalogItem, b: CatalogItem) =>
    compareNames(name(a), name(b));
  const key: Record<CatalogSort, (a: CatalogItem, b: CatalogItem) => number> = {
    popular: (a, b) => (b.installs ?? 0) - (a.installs ?? 0),
    newest: (a, b) => (b.updated ?? "").localeCompare(a.updated ?? ""),
    name: () => 0,
  };
  return [...list].sort((a, b) => key[by](a, b) || byName(a, b));
}

/** The items `query` finds: see pluginMatches. */
export function searchCatalog(
  list: CatalogItem[],
  query: string,
): CatalogItem[] {
  return list.filter((i) => pluginMatches(i, query));
}
