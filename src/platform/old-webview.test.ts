import { describe, expect, it } from "vitest";
import { tooOldAndroidWebView } from "./old-webview";

const android = (chrome: string) =>
  `Mozilla/5.0 (Linux; Android 12; wv) AppleWebKit/537.36 (KHTML, like Gecko) Version/4.0 Chrome/${chrome} Mobile Safari/537.36`;

describe("tooOldAndroidWebView", () => {
  it("names an Android WebView older than Chromium 105", () => {
    expect(tooOldAndroidWebView(android("92.0.4515.131"))).toBe(
      "92.0.4515.131",
    );
    expect(tooOldAndroidWebView(android("104.0.5112.97"))).toBe(
      "104.0.5112.97",
    );
  });

  it("lets a supported one start", () => {
    expect(tooOldAndroidWebView(android("105.0.5195.68"))).toBeNull();
    expect(tooOldAndroidWebView(android("140.0.7339.207"))).toBeNull();
  });

  it("leaves other systems to their own checks", () => {
    expect(
      tooOldAndroidWebView(
        "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/92.0.4515.131 Safari/537.36 Edg/92.0.902.73",
      ),
    ).toBeNull();
    expect(
      tooOldAndroidWebView(
        "Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Mobile/15E148",
      ),
    ).toBeNull();
  });
});
