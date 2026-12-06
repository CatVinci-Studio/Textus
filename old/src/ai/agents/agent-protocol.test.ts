import { describe, expect, it } from "vitest";
import { capabilitiesOf, optionsOf, reasonOf } from "./agent-protocol";

describe("what an agent's ACP answers say", () => {
  const methods = {
    authMethods: [
      { id: "terminal-login", type: "terminal" },
      { id: "chatgpt" },
      { id: "api-key", type: "agent" },
    ],
  };

  it("signs in by the method its plugin names, else one it runs itself", () => {
    expect(capabilitiesOf(methods, {}).signIn).toBe("chatgpt");
    expect(capabilitiesOf(methods, { signIn: "api-key" }).signIn).toBe(
      "api-key",
    );
    // "" in the manifest: Textus runs none.
    expect(capabilitiesOf(methods, { signIn: "" }).signIn).toBeNull();
    // A terminal sign-in is the user's.
    expect(
      capabilitiesOf({ authMethods: [methods.authMethods[0]!] }, {}).signIn,
    ).toBeNull();
    expect(capabilitiesOf(null, {})).toEqual({ images: false, signIn: null });
  });

  it("reads images from the prompt capabilities", () => {
    const init = { agentCapabilities: { promptCapabilities: { image: true } } };
    expect(capabilitiesOf(init, {}).images).toBe(true);
  });

  it("reads the older modes and models as config options", () => {
    const { raw, older } = optionsOf({
      sessionId: "s",
      modes: {
        currentModeId: "ask",
        availableModes: [{ id: "ask", name: "Ask" }],
      },
    });
    expect(older).toBe(true);
    expect(raw).toEqual([
      {
        id: "mode",
        name: "Mode",
        category: "mode",
        type: "select",
        currentValue: "ask",
        options: [{ value: "ask", name: "Ask", description: undefined }],
      },
    ]);
    expect(optionsOf({ sessionId: "s", configOptions: [] }).older).toBe(false);
  });

  it("finds the reason wherever the agent put it", () => {
    expect(reasonOf({ message: " limit " })).toBe("limit");
    expect(reasonOf({ details: "denied" })).toBe("denied");
    expect(reasonOf({ error: { message: "bad key" } })).toBe("bad key");
    expect(reasonOf({ message: "", details: "x" })).toBe("x");
    expect(reasonOf("text")).toBeUndefined();
    expect(reasonOf(null)).toBeUndefined();
  });
});
