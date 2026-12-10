import { within } from "../deadlines";
import type { CallOptions } from "../host/rpc";

/** The first string `ask` gets from the plugins in turn, each given the
 *  answer budget (deadlines.ts); null when none has one. */
export async function firstAnswer<P>(
  providers: readonly P[],
  ask: (provider: P, options: CallOptions) => Promise<string | null>,
): Promise<string | null> {
  for (const provider of providers) {
    const answer = await ask(provider, within("answer")).catch(() => null);
    if (typeof answer === "string") return answer;
  }
  return null;
}
