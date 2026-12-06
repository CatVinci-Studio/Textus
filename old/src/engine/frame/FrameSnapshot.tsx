import { Component, type ReactNode } from "react";
import { frameClock } from "./clock";

/**
 * Reads, before each commit that redraws the islands' area, where the
 * clock's views show their columns (frameClock.seeColumns): what changes
 * in the same commit as the islands move - Zen's room at the top, a view's
 * new width - is then held from where it was drawn. A class, because
 * getSnapshotBeforeUpdate is the one hook that runs before the DOM changes.
 */
export class FrameSnapshot extends Component {
  getSnapshotBeforeUpdate(): null {
    frameClock.seeColumns();
    return null;
  }

  componentDidUpdate(): void {}

  render(): ReactNode {
    return null;
  }
}
