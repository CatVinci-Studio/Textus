import type { Page } from "@playwright/test";

/** A rewrite by sentences as the backend resolves one: the run's units (as
 *  its segmenter cut them) and the changes, each replacing units
 *  [from, to) - an insertion where they are equal. */
export interface ReviseOps {
  units: string[];
  ops: { from: number; to: number; text: string }[];
}

/**
 * The backend streaming propose_edit `calls` as it tells them to the window
 * (agent/drafts.rs): each placed, then its text - or, for a rewrite by
 * sentences (`ops`), each change after the units it replaces - in
 * `chunk`-sized fragments every `every` ms. `hold`: stop after this many
 * fragments, or once the text streamed so far has this in it, and wait for
 * ai_cancel - or for `releaseRevise(page)`, which streams the rest.
 */
export async function streamRevise(
  page: Page,
  calls: { id: string; args: object; ops?: ReviseOps }[],
  options: { chunk?: number; every?: number; hold?: number | string } = {},
) {
  await page.evaluate(
    ({ calls, chunk, every, hold }) => {
      type Send = (event: unknown) => void;
      const w = window as unknown as {
        __TAURI_INTERNALS__: {
          invoke: (cmd: string, args?: unknown) => Promise<unknown>;
        };
        __devNameCall: (blocks: unknown, args: object) => object;
        __devSettle: (blocks: unknown, name: string, args: string) => string;
      };
      const internals = w.__TAURI_INTERNALS__;
      const original = internals.invoke;
      let cancel: (() => void) | null = null;
      internals.invoke = (cmd, args) => {
        if (cmd === "ai_cancel") {
          cancel?.();
          return Promise.resolve(null);
        }
        if (cmd !== "ai_agent_message") return original(cmd, args);
        const { request, onEvent } = args as {
          request: { message: string; blocks: unknown };
          onEvent?: { onmessage?: Send };
        };
        const { message, blocks } = request;
        const send: Send = (event) => onEvent?.onmessage?.(event);
        const steps: (() => void)[] = [];
        const turns: unknown[] = [];
        let fragments = 0;
        let streamed = "";
        const pieces = (text: string) => {
          const out: string[] = [];
          for (let from = 0; from < text.length; from += chunk)
            out.push(text.slice(from, from + chunk));
          return out.length ? out : [""];
        };
        const fragment = (delta: string, event: object) =>
          steps.push(() => {
            fragments++;
            streamed += delta;
            send(event);
          });
        for (const call of calls) {
          const callId = call.id;
          const named = w.__devNameCall(blocks, call.args);
          const settled = JSON.parse(
            w.__devSettle(blocks, "propose_edit", JSON.stringify(named)),
          ) as Record<string, unknown>;
          let final: Record<string, unknown> = settled;
          steps.push(() =>
            send({ type: "toolStart", callId, name: "propose_edit" }),
          );
          if (call.ops) {
            const { units, ops } = call.ops;
            // The backend's composition: each change's text, with the space
            // or break its last original had after it.
            const gap = (to: number) => units[to - 1]?.match(/\s*$/)?.[0] ?? "";
            const after = (op: (typeof ops)[number]) =>
              op.text ? op.text.trim() + gap(op.to) : "";
            const hunks: object[] = [];
            let at = 0;
            for (const op of ops) {
              for (const u of units.slice(at, op.from))
                hunks.push({ kind: "same", text: u });
              hunks.push({
                kind: "change",
                before: units.slice(op.from, op.to).join(""),
                after: after(op),
              });
              at = op.to;
            }
            for (const u of units.slice(at))
              hunks.push({ kind: "same", text: u });
            const text = hunks
              .map((h) =>
                "text" in h ? h.text : (h as { after: string }).after,
              )
              .join("");
            final = {
              ...settled,
              action: "replace",
              anchor: units.join(""),
              text: text.trimEnd(),
              hunks,
              units,
            };
            steps.push(() =>
              send({
                type: "editPlace",
                callId,
                action: "replace",
                block: settled.block,
                lastBlock: settled.last_block ?? null,
                anchor: units.join(""),
                units,
              }),
            );
            ops.forEach((op, index) => {
              const parts = pieces(op.text);
              parts.forEach((delta, k) =>
                fragment(delta, {
                  type: "editOp",
                  callId,
                  index,
                  from: op.from,
                  to: op.to,
                  delta,
                  done: k === parts.length - 1,
                }),
              );
            });
          } else {
            steps.push(() =>
              send({
                type: "editPlace",
                callId,
                action: settled.action,
                block: settled.block ?? null,
                lastBlock: settled.last_block ?? null,
                anchor: settled.anchor ?? null,
                units: null,
              }),
            );
            const parts = pieces(String(settled.text ?? ""));
            parts.forEach((delta, k) =>
              fragment(delta, {
                type: "editText",
                callId,
                delta,
                done: k === parts.length - 1,
              }),
            );
          }
          steps.push(() => send({ type: "editDone", callId }));
          const turn = {
            kind: "ToolCall",
            call_id: callId,
            name: "propose_edit",
            arguments: JSON.stringify(final),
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
              resolve([{ kind: "User", text: message }, ...turns]);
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
      chunk: options.chunk ?? 6,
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

/**
 * A short story and its classical Chinese rewrite, which folds three lines
 * of dialogue into one change spanning three paragraphs.
 */
export const STORY = [
  "雨下了一整夜，楼道里的灯坏了两盏。",
  "林阿姨把那台旧收音机搬到窗边，打开了工具盒。",
  "收音机是她父亲留下的，外壳已经发黄，旋钮也松了。",
  "她儿子站在门口看了一会儿，说这东西早就该扔了。",
  "她没有回头，只是用手按住了螺丝刀。",
  "“别打开后盖。”",
  "“里面全是灰。”",
  "“小心会触电的。”",
  "儿子说完这些，又觉得自己说多了，就回房间去了。",
  "林阿姨拧下第一颗螺丝，听见窗外的雨停了。",
].join("\n\n");

export const STORY_CLASSICAL = [
  "雨下一整夜，楼道灯坏两盏。",
  "林阿姨移旧收音机至窗边，启工具盒。",
  "收音机乃其父留下，外壳已黄，旋钮亦松。",
  "其子立门口看之，曰此东西早该扔。",
  "妇不回头，以手按其螺丝刀。",
  "“勿开后盖，里面全是灰，小心触电。”",
  "儿子说完，自觉说多，遂回房间。",
  "林阿姨拧下第一颗螺丝，闻窗外雨停。",
].join("\n\n");
