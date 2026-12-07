// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from "vitest";
import { FrameHost } from "./frame-host";
import { FrameLink, sandboxedFrame } from "./frames";
import { createEndpoint, type Handlers } from "./rpc";
import { standIn } from "../../../platform/utils/stand-in";

/** What the window posts the frame's page: its `init`, with the port. */
function posted(frame: HTMLIFrameElement) {
  const post = vi.fn();
  Object.defineProperty(frame, "contentWindow", {
    value: { postMessage: post },
  });
  return post;
}

const loads = (frame: HTMLIFrameElement) =>
  frame.dispatchEvent(new Event("load"));

afterEach(() => {
  document.body.replaceChildren();
  vi.restoreAllMocks();
});

describe("the link to a frame's page", () => {
  it("connects when the page has loaded, without the page saying so", async () => {
    const frame = sandboxedFrame("<p>page</p>", "page");
    const post = posted(frame);
    const link = new FrameLink(frame, {}, () => ({ env: { a: 1 } }));
    expect(post).not.toHaveBeenCalled();
    loads(frame);
    expect(post).toHaveBeenCalledTimes(1);
    const [message, , ports] = post.mock.calls[0];
    expect(message).toEqual({ textus: "init", env: { a: 1 } });
    expect(ports).toHaveLength(1);
    expect(await link.ready).toBe(link.endpoint);
    link.close();
  });

  it("hands no port to a page it didn't load: it loads its own page again", () => {
    const frame = sandboxedFrame("<p>ours</p>", "page");
    const post = posted(frame);
    const link = new FrameLink(frame, {}, () => ({}));
    loads(frame);
    const reloaded = vi.spyOn(frame, "setAttribute");
    // The page sent itself elsewhere: that page loads.
    loads(frame);
    expect(post).toHaveBeenCalledTimes(1);
    expect(link.endpoint).toBeNull();
    expect(reloaded).toHaveBeenCalledWith("srcdoc", "<p>ours</p>");
    // Its own page, loaded again: connected anew.
    loads(frame);
    expect(post).toHaveBeenCalledTimes(2);
    expect(link.endpoint).not.toBeNull();
    link.close();
  });

  it("closed before the page loaded, says so to whoever waits", async () => {
    const frame = sandboxedFrame("", "page");
    posted(frame);
    const link = new FrameLink(frame, {}, () => ({}));
    link.close();
    await expect(link.ready).rejects.toThrow("Closed");
    loads(frame);
    expect(link.endpoint).toBeNull();
  });
});

describe("a plugin's code in its frame", () => {
  /** The host, its page loaded and answering with `handlers`. */
  async function loaded(handlers: Handlers) {
    const post = vi.fn();
    vi.spyOn(
      HTMLIFrameElement.prototype,
      "contentWindow",
      "get",
    ).mockReturnValue(standIn<Window>({ postMessage: post }));
    const host = new FrameHost("", "a.b", {}, () => ({}));
    const frame = document.querySelector<HTMLIFrameElement>(
      "#plugin-hosts iframe",
    )!;
    // jsdom loads the frame put in the page, as a browser does.
    await host.ready;
    const port = (post.mock.calls[0][2] as MessagePort[])[0];
    createEndpoint(port, handlers);
    return { host, frame };
  }

  it("stays until its deactivate has answered, then goes", async () => {
    let answer = () => {};
    let asked = false;
    const { host, frame } = await loaded({
      $deactivate: () =>
        new Promise<void>((resolve) => {
          asked = true;
          answer = resolve;
        }),
    });
    await host.ready;
    const stopped = host.stop();
    // Asked: the frame has its deactivate, and stays while it runs.
    await vi.waitFor(() => expect(asked).toBe(true));
    expect(frame.isConnected).toBe(true);
    answer();
    await stopped;
    expect(frame.isConnected).toBe(false);
    expect(host.endpoint).toBeNull();
  });
});
