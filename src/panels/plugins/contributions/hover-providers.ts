/**
 * What the pointer rests on in the editor (a document link, another link, or
 * a `[@key]` citation), and the plugins with a card for it. A kind a plugin
 * declares (contributes.hovers) is asked of its owner alone; any other, of
 * the plugins that declared none, the first that answers shown.
 */

import type { HoverCard, HoverTarget } from "../../../editor/extension-points";
import { claimKey, ownerOf } from "./owners";
import { within } from "../deadlines";
import type { CallOptions } from "../host/rpc";
export type { HoverCard };

type Provide = (
  target: HoverTarget,
  options: CallOptions,
) => Promise<HoverCard | null>;

/** By plugin, with the kinds its manifest declares. */
const providers = new Map<string, { provide: Provide; declared: boolean }>();

export function addHoverProvider(
  plugin: string,
  provide: Provide,
  declared = false,
): void {
  providers.set(plugin, { provide, declared });
}

export function removeHoverProvider(plugin: string): void {
  providers.delete(plugin);
}

/** What starts each plugin waiting for the first hover (`"onHover"`): a
 *  plugin that only shows cards needs to run no sooner. */
const waiting = new Set<() => Promise<void>>();

/** Starts the plugin `start` starts on the first hover; returns the stop. */
export function startOnHover(start: () => Promise<void>): () => void {
  waiting.add(start);
  return () => waiting.delete(start);
}

export function hasHoverProviders(): boolean {
  return providers.size > 0 || waiting.size > 0;
}

/** The first card a plugin has for `target`, or null. */
export async function provideHover(
  target: HoverTarget,
): Promise<HoverCard | null> {
  if (waiting.size) {
    const starts = [...waiting];
    waiting.clear();
    await Promise.all(starts.map((start) => start().catch(() => {})));
  }
  const owner = ownerOf(claimKey.hover(target.type));
  const asked = owner
    ? [providers.get(owner)?.provide]
    : [...providers.values()].filter((p) => !p.declared).map((p) => p.provide);
  for (const provide of asked) {
    if (!provide) continue;
    const card = await provide(target, within("hover")).catch(() => null);
    if (card) return card;
  }
  return null;
}
