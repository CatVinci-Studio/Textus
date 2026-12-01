import { afterEach, describe, expect, it, vi } from "vitest";
import {
  createEndpoint,
  isDeadline,
  type Endpoint,
  type Handlers,
} from "./rpc";

/** Two endpoints joined by a channel: the window's and a frame's. */
let open: Endpoint[] = [];
function pair(frameHandlers: Handlers): Endpoint {
  const channel = new MessageChannel();
  const frame = createEndpoint(channel.port2, frameHandlers);
  const window = createEndpoint(channel.port1, {});
  open.push(frame, window);
  return window;
}
afterEach(() => {
  for (const endpoint of open) endpoint.close();
  open = [];
});

/** A handler that never answers, and the signal it was given. */
function hanging() {
  const seen: { signal: AbortSignal | null } = { signal: null };
  const handlers: Handlers = {
    work: (_params: never, { signal }) => {
      seen.signal = signal;
      return new Promise(() => {});
    },
    /** Answered: what was sent before it has arrived. */
    ping: () => "pong",
  };
  return { seen, handlers };
}

describe("a call with a deadline", () => {
  it("rejects as a DeadlineError once it passes, and stops the work there", async () => {
    const { seen, handlers } = hanging();
    const window = pair(handlers);
    const err = await window
      .call("work", null, { deadline: Date.now() + 10 })
      .catch((e: unknown) => e);
    expect(isDeadline(err)).toBe(true);
    await vi.waitFor(() => expect(seen.signal?.aborted).toBe(true));
  });

  it("is answered as usual when the answer comes in time", async () => {
    const window = pair({ add: (p: never) => (p as number[])[0] + 1 });
    await expect(
      window.call("add", [1], { deadline: Date.now() + 1000 }),
    ).resolves.toBe(2);
  });

  it("already past is not sent at all", async () => {
    const { seen, handlers } = hanging();
    const window = pair(handlers);
    const err = await window
      .call("work", null, { deadline: Date.now() - 1 })
      .catch((e: unknown) => e);
    expect(isDeadline(err)).toBe(true);
    await window.call("ping");
    expect(seen.signal).toBeNull();
  });
});

describe("a call with a signal", () => {
  it("called off rejects, not as a deadline, and aborts the handler's signal", async () => {
    const { seen, handlers } = hanging();
    const window = pair(handlers);
    const off = new AbortController();
    const call = window.call("work", null, { signal: off.signal });
    await window.call("ping");
    expect(seen.signal?.aborted).toBe(false);
    off.abort();
    const err = await call.catch((e: unknown) => e);
    expect((err as Error).name).toBe("AbortError");
    expect(isDeadline(err)).toBe(false);
    await vi.waitFor(() => expect(seen.signal?.aborted).toBe(true));
  });
});

it("aborts every handler still running when it closes", async () => {
  const { seen, handlers } = hanging();
  const channel = new MessageChannel();
  const frame = createEndpoint(channel.port2, handlers);
  const window = createEndpoint(channel.port1, {});
  void window.call("work").catch(() => {});
  await window.call("ping");
  frame.close();
  window.close();
  expect(seen.signal?.aborted).toBe(true);
});
