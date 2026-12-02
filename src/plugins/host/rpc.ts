/**
 * JSON-RPC 2.0 over a MessagePort, between the window, a plugin's host and its
 * webviews. The frames get this function as source text, so it must stay
 * self-contained: no imports, nothing from outside its body.
 *
 * Each call may carry a deadline and a signal. Either ending it rejects the
 * call and tells the other side with a `$cancel` note, which aborts the
 * signal its handler was given: the work stops, not only the wait.
 */

/** What a handler is given besides its params. */
export interface Incoming {
  /** Aborted when the caller no longer wants the answer. */
  signal: AbortSignal;
}

export type Handlers = Record<
  string,
  (params: never, incoming: Incoming) => unknown
>;

export interface CallOptions {
  /** When the answer stops being wanted, as `Date.now()` counts: the call
   *  then rejects with a DeadlineError. */
  deadline?: number;
  /** Calls it off: the call rejects with an AbortError. */
  signal?: AbortSignal;
}

export interface Endpoint {
  /** The other side's answer to `method`. */
  call<T = unknown>(
    method: string,
    params?: unknown,
    options?: CallOptions,
  ): Promise<T>;
  /** A message that expects no answer. */
  notify(method: string, params?: unknown): void;
  /** Stops listening; every call still waiting is rejected, every handler
   *  still running is aborted. */
  close(): void;
}

interface Message {
  jsonrpc: "2.0";
  id?: number;
  method?: string;
  params?: unknown;
  result?: unknown;
  error?: { code: number; message: string };
}

/** A call that ran out of time (CallOptions.deadline). */
export const isDeadline = (err: unknown): boolean =>
  (err as Error | null)?.name === "DeadlineError";

/** Answers the requests `handlers` names on `port`. */
export function createEndpoint(
  port: MessagePort,
  handlers: Handlers,
): Endpoint {
  let nextId = 1;
  const pending = new Map<
    number,
    {
      resolve: (value: unknown) => void;
      reject: (err: Error) => void;
      end: () => void;
    }
  >();
  /** The requests this side is answering, by the caller's id. */
  const running = new Map<number, AbortController>();
  const send = (message: Message) => port.postMessage(message);
  const named = (name: string, message: string) => {
    const err = new Error(message);
    err.name = name;
    return err;
  };
  const fail = (id: number, err: unknown) =>
    send({
      jsonrpc: "2.0",
      id,
      error: {
        code: -32000,
        message: String(
          (err as { message?: string } | null)?.message ?? err ?? "Failed",
        ),
      },
    });
  port.onmessage = (event: MessageEvent<Message>) => {
    const m = event.data;
    if (!m || m.jsonrpc !== "2.0") return;
    if (m.method === undefined) {
      const waiting = m.id === undefined ? undefined : pending.get(m.id);
      if (!waiting || m.id === undefined) return;
      pending.delete(m.id);
      waiting.end();
      if (m.error) waiting.reject(new Error(m.error.message));
      else waiting.resolve(m.result);
      return;
    }
    if (m.method === "$cancel") {
      const id = (m.params as { id?: unknown } | null)?.id;
      if (typeof id === "number") running.get(id)?.abort();
      return;
    }
    const handler = Object.prototype.hasOwnProperty.call(handlers, m.method)
      ? (handlers[m.method] as (params: unknown, incoming: Incoming) => unknown)
      : undefined;
    if (m.id === undefined) {
      try {
        handler?.(m.params, { signal: new AbortController().signal });
      } catch (err) {
        setTimeout(() => {
          throw err;
        });
      }
      return;
    }
    const id = m.id;
    if (!handler) {
      fail(id, `No method ${m.method}`);
      return;
    }
    const controller = new AbortController();
    running.set(id, controller);
    Promise.resolve()
      .then(() => handler(m.params, { signal: controller.signal }))
      .then(
        (result) => {
          // Called off: the caller has stopped listening.
          if (controller.signal.aborted) return;
          // A reply that can't be sent (one that can't be cloned) is told
          // as a failure, not left unanswered.
          try {
            send({
              jsonrpc: "2.0",
              id,
              result: result === undefined ? null : result,
            });
          } catch (e) {
            fail(id, e);
          }
        },
        (err) => {
          if (!controller.signal.aborted) fail(id, err);
        },
      )
      .finally(() => running.delete(id));
  };
  return {
    call<T>(method: string, params?: unknown, options: CallOptions = {}) {
      return new Promise<T>((resolve, reject) => {
        const { deadline, signal } = options;
        if (signal?.aborted) {
          reject(named("AbortError", `${method} was called off`));
          return;
        }
        const left = deadline === undefined ? Infinity : deadline - Date.now();
        if (left <= 0) {
          reject(named("DeadlineError", `${method} took too long`));
          return;
        }
        const id = nextId++;
        const stop = (err: Error) => {
          if (!pending.delete(id)) return;
          end();
          try {
            send({ jsonrpc: "2.0", method: "$cancel", params: { id } });
          } catch {
            // The port is gone: nothing is running there either.
          }
          reject(err);
        };
        const timer =
          left === Infinity
            ? undefined
            : setTimeout(
                () => stop(named("DeadlineError", `${method} took too long`)),
                left,
              );
        const abort = () =>
          stop(named("AbortError", `${method} was called off`));
        signal?.addEventListener("abort", abort);
        const end = () => {
          clearTimeout(timer);
          signal?.removeEventListener("abort", abort);
        };
        pending.set(id, {
          resolve: resolve as (value: unknown) => void,
          reject,
          end,
        });
        try {
          send({ jsonrpc: "2.0", id, method, params });
        } catch (e) {
          pending.delete(id);
          end();
          reject(e instanceof Error ? e : new Error(String(e)));
        }
      });
    },
    notify(method: string, params?: unknown) {
      send({ jsonrpc: "2.0", method, params });
    },
    close() {
      for (const waiting of pending.values()) {
        waiting.end();
        waiting.reject(new Error("Closed"));
      }
      pending.clear();
      for (const controller of running.values()) controller.abort();
      running.clear();
      port.onmessage = null;
      port.close();
    },
  };
}
