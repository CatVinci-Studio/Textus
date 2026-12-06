// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from "vitest";
import { forgetCpuPaint, paintsOnCpu } from "./cpu-paint";

const boot = vi.hoisted(() => ({ cpuPaint: false }));
vi.mock("../storage/boot", () => ({ readBoot: () => boot }));

/** WebGL as an engine gives it: `fast` with a graphics card behind it,
 *  `plain` at all. */
function webgl({ fast, plain }: { fast: boolean; plain: boolean }) {
  vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockImplementation(
    // cast: getContext's overloads can't be written as one function.
    ((_kind: string, options?: WebGLContextAttributes) =>
      (options?.failIfMajorPerformanceCaveat ? fast : plain)
        ? { getExtension: () => null }
        : null) as unknown as HTMLCanvasElement["getContext"],
  );
}

// The shipped app's window, which alone judges WebGL.
vi.stubEnv("DEV", false);
Object.assign(window, { __TAURI_INTERNALS__: {} });

afterEach(() => {
  vi.restoreAllMocks();
  boot.cpuPaint = false;
  forgetCpuPaint();
});

describe("painting through the CPU", () => {
  it("is told by Rust on Linux's older renderer", () => {
    webgl({ fast: true, plain: true });
    boot.cpuPaint = true;
    expect(paintsOnCpu()).toBe(true);
  });

  it("is WebGL given only in software", () => {
    webgl({ fast: false, plain: true });
    expect(paintsOnCpu()).toBe(true);
  });

  it("is not judged from WebGL on the dev server", () => {
    webgl({ fast: false, plain: true });
    vi.stubEnv("DEV", true);
    expect(paintsOnCpu()).toBe(false);
    vi.stubEnv("DEV", false);
  });

  it("is not assumed with a graphics card, or with WebGL off", () => {
    webgl({ fast: true, plain: true });
    expect(paintsOnCpu()).toBe(false);
    forgetCpuPaint();
    webgl({ fast: false, plain: false });
    expect(paintsOnCpu()).toBe(false);
  });
});
