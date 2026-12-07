import { whenIdle } from "../../../platform/lazy/lazy-module";
import { getActiveDocument, onActiveDocument } from "../app-bridge";
import type { PluginManifest } from "../store/manifest-types";
import { startOnEmbed } from "./embeds";
import { startOnHover } from "./hover-providers";

/**
 * When a plugin's code starts before it is first used: each of the
 * manifest's `activationEvents` names a way, and an embed of a kind it
 * declares coming into sight is one more. Without any, its code starts
 * the first time one of its contributions is used.
 */

/** Starts the plugin, if it may still run. */
type Start = () => Promise<void>;
/** Waits for the event and starts the plugin then; returns the stop. */
type Subscribe = (start: Start, manifest: PluginManifest) => () => void;

const startNow: Subscribe = (start) => {
  void start();
  return () => {};
};

/** A plugin that marks the text starts once a document is in front - when
 *  the window is idle, so it never holds up the first paint. */
const startOnEditor: Subscribe = (start) => {
  let stopped = false;
  const go = () => {
    stopListening();
    whenIdle(() => {
      if (!stopped) void start();
    });
  };
  const stopListening = getActiveDocument() ? () => {} : onActiveDocument(go);
  if (getActiveDocument()) go();
  return () => {
    stopped = true;
    stopListening();
  };
};

const ACTIVATION: Record<string, Subscribe> = {
  "*": startNow,
  onStartupFinished: startNow,
  onHover: (start) => startOnHover(start),
  onEditor: startOnEditor,
};

/** Each way `manifest` asks to start, waited for; the stops. */
export function activate(
  id: string,
  manifest: PluginManifest,
  start: Start,
): (() => void)[] {
  const stops = manifest.activationEvents.flatMap((event) =>
    Object.prototype.hasOwnProperty.call(ACTIVATION, event)
      ? [ACTIVATION[event](start, manifest)]
      : [],
  );
  const embedKinds = manifest.contributes.embeds.flatMap((e) => e.targets);
  if (embedKinds.length)
    stops.push(startOnEmbed(id, embedKinds, () => void start()));
  return stops;
}
