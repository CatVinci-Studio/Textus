import { describe, expect, it } from "vitest";
import { asOwnLines } from "./source-drop";

describe("asOwnLines", () => {
  const put = (text: string, at: number) => {
    const { insert, caret } = asOwnLines(text, at, "![](a.png)");
    const out = text.slice(0, at) + insert + text.slice(at);
    return `${out.slice(0, caret)}|${out.slice(caret)}`;
  };
  it("stands a blank line from the lines around it", () => {
    expect(put("One.\n\nTwo.", 4)).toBe("One.\n\n![](a.png)|\n\nTwo.");
    expect(put("One.\nTwo.", 4)).toBe("One.\n\n![](a.png)|\n\nTwo.");
  });
  it("adds nothing at the ends of the text", () => {
    expect(put("", 0)).toBe("![](a.png)|");
    expect(put("One.", 4)).toBe("One.\n\n![](a.png)|");
    expect(put("One.", 0)).toBe("![](a.png)|\n\nOne.");
    expect(put("One.\n\n", 6)).toBe("One.\n\n![](a.png)|");
  });
});
