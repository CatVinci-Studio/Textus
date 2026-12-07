import { readFileSync } from "node:fs";
import type { Page } from "@playwright/test";

const fixture = (name: string): unknown =>
  JSON.parse(
    readFileSync(new URL(`./fixtures/${name}`, import.meta.url), "utf8"),
  );

/** The edit cases as the tests write them (e2e/fixtures/ai-edits.json). */
export const cases = fixture("ai-edits.json") as Record<
  string,
  {
    markdown: string;
    calls: { id: string; args: { text?: string } }[];
  }
>;
const generated = fixture("generated/ai-edits.json") as Record<
  string,
  { calls: BackendCall[] }
>;

/** One propose_edit as the backend tells it (src-tauri/crates/ai/src/agent/
 *  e2e_fixtures.rs): what streams to the window, and the settled call. */
export interface BackendCall {
  id: string;
  events: object[];
  arguments: string;
}

/** A scripted edit case: its document as Markdown, and its calls as the
 *  backend tells them. */
export function edits(name: string): {
  markdown: string;
  calls: BackendCall[];
} {
  return {
    markdown: cases[name].markdown,
    calls: (generated as Record<string, { calls: BackendCall[] }>)[name].calls,
  };
}

/** A canned reply proposing `name`'s calls, settled as the backend settles
 *  them: for `ai_agent_message`. */
export function proposedTurns(name: string, message: string, reply: string) {
  return [
    { kind: "User", text: message },
    ...edits(name).calls.flatMap((call) => [
      {
        kind: "ToolCall",
        call_id: call.id,
        name: "propose_edit",
        arguments: call.arguments,
      },
      {
        kind: "ToolResult",
        call_id: call.id,
        output: "Edit proposed",
        refused: false,
      },
    ]),
    { kind: "Assistant", text: reply },
  ];
}

/**
 * The backend streaming propose_edit `calls` as it tells them to the window,
 * one event every `every` ms. `hold`: stop after this many text fragments,
 * or once the text streamed so far has this in it, and wait for ai_cancel -
 * or for `releaseRevise(page)`, which streams the rest.
 */
export async function streamRevise(
  page: Page,
  calls: BackendCall[],
  options: { every?: number; hold?: number | string } = {},
) {
  await page.evaluate(
    ({ calls, every, hold }) => {
      type Send = (event: unknown) => void;
      const w = window;
      const internals = w.__TAURI_INTERNALS__!;
      const original = internals.invoke;
      let cancel: (() => void) | null = null;
      internals.invoke = (cmd, args) => {
        if (cmd === "ai_cancel") {
          cancel?.();
          return Promise.resolve(null);
        }
        if (cmd !== "ai_agent_message") return original(cmd, args);
        const { request, onEvent } = args as {
          request: { message: string };
          onEvent?: { onmessage?: Send };
        };
        const send: Send = (event) => onEvent?.onmessage?.(event);
        const steps: (() => void)[] = [];
        const turns: unknown[] = [];
        let fragments = 0;
        let streamed = "";
        for (const call of calls) {
          const callId = call.id;
          steps.push(() =>
            send({ type: "toolStart", callId, name: "propose_edit" }),
          );
          for (const event of call.events) {
            const { delta } = event as { delta?: string };
            steps.push(() => {
              if (delta !== undefined) {
                fragments++;
                streamed += delta;
              }
              send(event);
            });
          }
          const turn = {
            kind: "ToolCall",
            call_id: callId,
            name: "propose_edit",
            arguments: call.arguments,
          };
          const result = {
            kind: "ToolResult",
            call_id: callId,
            output: "Edit proposed",
            refused: false,
          };
          turns.push(turn, result);
          steps.push(() => send({ type: "turn", turn }));
          steps.push(() => send({ type: "turn", turn: result }));
        }
        const reply = { kind: "Assistant", text: "Tightened." };
        turns.push(reply);
        steps.push(() => send({ type: "turn", turn: reply }));
        return new Promise((resolve, reject) => {
          let timer = 0;
          cancel = () => {
            window.clearTimeout(timer);
            reject("cancelled");
          };
          const next = () => {
            if (
              !(window as { __reviseGo?: boolean }).__reviseGo &&
              (typeof hold === "string"
                ? streamed.includes(hold)
                : hold !== null && fragments >= hold)
            ) {
              timer = window.setTimeout(next, every);
              return;
            }
            const step = steps.shift();
            if (!step) {
              resolve([{ kind: "User", text: request.message }, ...turns]);
              return;
            }
            step();
            timer = window.setTimeout(next, every);
          };
          next();
        });
      };
    },
    {
      calls,
      every: options.every ?? 30,
      hold: options.hold ?? null,
    },
  );
}

/** Lets a rewrite `streamRevise` holds stream on to its end. */
export function releaseRevise(page: Page) {
  return page.evaluate(() => {
    (window as { __reviseGo?: boolean }).__reviseGo = true;
  });
}

/** A short story, whose lines the edit cases rewrite. */
export const STORY = cases["story-line"].markdown;
