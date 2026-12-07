import { describe, expect, it } from "vitest";
import { explainAiError, readAiError } from "./error-messages";
import en from "../../platform/i18n/locales/en";

// Which failure is which kind is decided in the backend, where the status
// and the provider's code are known (aicompat/src/error_kind_tests.rs);
// here only the mark is read.
describe("readAiError", () => {
  it("reads the kind the backend marked", () => {
    expect(
      readAiError("Claude request failed (401 Unauthorized): bad [ai:auth]"),
    ).toEqual({
      message: "Claude request failed (401 Unauthorized): bad",
      kind: "auth",
    });
  });
  it("does not read a provider's words", () => {
    for (const text of [
      "request failed (429): rate limit",
      "something odd",
      "odd [ai:rateLimit] then more",
      "odd [ai:nonsense]",
    ])
      expect(readAiError(text).kind).toBeNull();
  });
  it("leaves unknown errors alone", () => {
    expect(explainAiError("something odd", en)).toBe("something odd");
  });
  it("puts what to do above the provider's message", () => {
    const text = "request failed (402): Insufficient Balance";
    expect(explainAiError(`${text} [ai:balance]`, en)).toBe(
      `${en.aiErrorBalance}\n${text}`,
    );
  });
});
