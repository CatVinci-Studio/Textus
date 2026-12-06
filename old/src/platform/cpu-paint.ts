import { readBoot } from "../storage/boot";

/**
 * Whether this window is painted through the CPU, where a large movement
 * (the sidebar opening, the islands making room) runs at a few frames a
 * second on a big screen: Linux's older WebKitGTK renderer (Rust says so,
 * linux_renderer.rs), or WebGL drawn in software - a computer without a
 * graphics card, a virtual machine, a remote desktop, a blocked driver. The
 * page then moves as with reduced motion (motion.ts). Judged once.
 */
let judged: boolean | null = null;

export function paintsOnCpu(): boolean {
  judged ??= readBoot()?.cpuPaint === true || (shipped() && softwareGl());
  return judged;
}

/** The app as shipped, in its own window: not the dev server, whose
 *  browsers (the e2e flows, on CI's machines without a graphics card)
 *  stand in for Tauri, nor a page in a browser. */
const shipped = () =>
  !import.meta.env.DEV &&
  typeof window !== "undefined" &&
  "__TAURI_INTERNALS__" in window;

/** WebGL is there but only without a graphics card: a context that must
 *  not be slow is refused while a plain one is given. Where WebGL is off
 *  altogether nothing is known, and nothing is assumed. */
function softwareGl(): boolean {
  if (typeof document === "undefined") return false;
  const context = (options?: WebGLContextAttributes) => {
    try {
      const gl = document.createElement("canvas").getContext("webgl", options);
      gl?.getExtension("WEBGL_lose_context")?.loseContext();
      return !!gl;
    } catch {
      return false;
    }
  };
  return !context({ failIfMajorPerformanceCaveat: true }) && context();
}

/** For tests: judge again. */
export function forgetCpuPaint(): void {
  judged = null;
}
