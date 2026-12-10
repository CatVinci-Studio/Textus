import { within } from "../deadlines";
import { FrameLink, hostsContainer, sandboxedFrame } from "./frames";
import type { Endpoint, Handlers } from "./rpc";

/**
 * A plugin's code in a hidden frame of its own, from the page's load to its
 * removal: the one lifecycle the plugin's host (broker.ts) and a background
 * job's run (background-host.ts) both have.
 */
export class FrameHost {
  private readonly frame: HTMLIFrameElement;
  private readonly link: FrameLink;
  private gone = false;

  constructor(
    page: string,
    title: string,
    handlers: Handlers,
    init: () => Record<string, unknown>,
  ) {
    this.frame = sandboxedFrame(page, title);
    this.link = new FrameLink(this.frame, handlers, init);
    hostsContainer().append(this.frame);
  }

  /** The code's endpoint once its page has loaded; rejects when removed
   *  before. */
  get ready(): Promise<Endpoint> {
    return this.link.ready;
  }

  get endpoint(): Endpoint | null {
    return this.link.endpoint;
  }

  /** Asks the code to tidy up - answered, failed or past its deadline -
   *  then removes it. */
  async stop(): Promise<void> {
    const endpoint = this.link.endpoint;
    if (endpoint && !this.gone)
      await endpoint
        .call("$deactivate", undefined, within("deactivate"))
        .catch(() => {});
    this.remove();
  }

  remove(): void {
    if (this.gone) return;
    this.gone = true;
    this.link.close();
    this.frame.remove();
  }
}
