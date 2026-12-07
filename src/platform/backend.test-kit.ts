// Test-only: a stand-in for backend.ts whose every command, in every
// group, is answered by one function given the command's name and its
// arguments. For vi.mock("./backend", ...).

type Answer = (name: string, ...args: unknown[]) => unknown;

export function backendAnswering(answer: Answer) {
  const group = new Proxy(
    {},
    {
      get: (_target, name) =>
        Object.assign((...args: unknown[]) => answer(String(name), ...args), {
          command: String(name),
        }),
    },
  );
  class IpcError extends Error {
    constructor(
      readonly command: string,
      readonly cause: unknown,
    ) {
      super(`${command}: ${String(cause)}`);
      this.name = "IpcError";
    }
  }
  return {
    IpcError,
    backend: new Proxy({}, { get: () => group }),
  };
}
