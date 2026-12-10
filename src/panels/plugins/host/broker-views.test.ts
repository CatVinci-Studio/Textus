// @vitest-environment jsdom
import { describe, expect, it } from "vitest";
import { viewHandlers } from "./broker-views";
import {
  databaseViewHandlers,
  stopPluginDatabaseViews,
} from "./broker-database-views";
import type { PluginScope } from "./broker-scope";
import { createWebview, removeWebview, webview } from "../views/webviews";
import { standIn } from "../../../platform/utils/stand-in";
import { embedProvider } from "../../../editor/embeds/embed-sources";
import { forgetEmbeds } from "../contributions/embeds";
import { DEADLINES } from "../deadlines";
import type { CallOptions } from "./rpc";

function scopeOf(id: string): PluginScope {
  return standIn<PluginScope>({
    id,
    ownWebview: (wv: string) => {
      const record = webview(wv);
      if (!record || record.plugin !== id) throw new Error(`No webview ${wv}.`);
      return record;
    },
  });
}

describe("webview.postMessage", () => {
  it("answers false for a view closed meanwhile, without throwing", () => {
    const record = createWebview("a.plugin", "view", "k-closed");
    removeWebview(record.id);
    const post = viewHandlers(scopeOf("a.plugin"))["webview.postMessage"];
    expect(post({ webview: record.id, message: { x: 1 } })).toBe(false);
  });

  it("still refuses another plugin's view", () => {
    const record = createWebview("b.plugin", "view", "k-other");
    const post = viewHandlers(scopeOf("a.plugin"))["webview.postMessage"];
    expect(() => post({ webview: record.id, message: 1 })).toThrow();
    removeWebview(record.id);
  });
});

describe("database views", () => {
  it("are listed for the plugin drawing databases, drawn by their own plugin without scripts, and go with it", async () => {
    const request = async (_method: string, params: unknown) => {
      const { data } = params as { data: { rows: { path: string }[] } };
      return `<ol>${data.rows
        .map((r) => `<li data-row="${r.path}" onclick="x()">${r.path}</li>`)
        .join("")}</ol><script>steal()</script>`;
    };
    const timeline = databaseViewHandlers(
      standIn<PluginScope>({
        id: "a.timeline",
        request,
      }),
    );
    const database = databaseViewHandlers(
      standIn<PluginScope>({
        id: "a.database",
      }),
    );
    timeline["views.registerDatabaseView"]({ id: "line", label: "Timeline" });
    expect(database["views.databaseViews"]()).toEqual([
      {
        id: "a.timeline#line",
        label: "Timeline",
        icon: null,
        plugin: "a.timeline",
      },
    ]);
    const html = await database["views.renderDatabaseView"]({
      id: "a.timeline#line",
      data: { rows: [{ path: "x.md" }], columns: [], types: {} },
    });
    expect(html).toBe('<ol><li data-row="x.md">x.md</li></ol>');
    stopPluginDatabaseViews("a.timeline");
    expect(database["views.databaseViews"]()).toEqual([]);
  });
});

describe("a note embed's provider", () => {
  it("is asked within the embed budget, and with the embed's own signal", async () => {
    const asked: { method: string; options: unknown }[] = [];
    const scope = standIn<PluginScope>({
      id: "a.notes",
      manifest: () => ({
        contributes: { embeds: [{ id: "notes", targets: ["note"] }] },
      }),
      request: async (method: string, _params: unknown, options: unknown) => {
        asked.push({ method, options });
        return { markdown: "x" };
      },
    });
    viewHandlers(scope)["views.registerEmbed"]({ id: "notes" });
    const drawn = new AbortController();
    const before = Date.now();
    await embedProvider("note")!.provide({ path: "/n.md" }, drawn.signal);
    const options = asked[0].options as CallOptions;
    expect(asked[0].method).toBe("$provideEmbed");
    expect(options.signal).toBe(drawn.signal);
    expect(options.deadline! - before).toBeGreaterThanOrEqual(DEADLINES.embed);
    expect(options.deadline! - Date.now()).toBeLessThanOrEqual(DEADLINES.embed);
    forgetEmbeds("a.notes");
  });
});
