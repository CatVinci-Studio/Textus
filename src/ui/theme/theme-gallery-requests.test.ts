import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  loadGalleryCatalog,
  loadGalleryPreview,
} from "./theme-gallery-requests";

const gallery = vi.hoisted(() => ({
  catalog: vi.fn<() => Promise<[]>>(),
  preview: vi.fn<(path: string) => Promise<string>>(),
}));

vi.mock("../../platform/ipc", () => ({ themeGallery: gallery }));

let now = Date.now();

beforeEach(() => {
  vi.useFakeTimers();
  now += 10 * 60_000;
  vi.setSystemTime(now);
  gallery.catalog.mockReset().mockResolvedValue([]);
  gallery.preview.mockReset().mockImplementation(async (path) => path);
});

afterEach(() => vi.useRealTimers());

describe("theme gallery requests", () => {
  it("shares a catalog request and reopens within 30 seconds without a second trip", async () => {
    await Promise.all([loadGalleryCatalog(), loadGalleryCatalog()]);
    vi.advanceTimersByTime(29_999);
    await loadGalleryCatalog();
    expect(gallery.catalog).toHaveBeenCalledTimes(1);
    vi.advanceTimersByTime(1);
    await loadGalleryCatalog();
    expect(gallery.catalog).toHaveBeenCalledTimes(2);
  });

  it("lets Retry make a fresh catalog request after a network failure", async () => {
    gallery.catalog.mockRejectedValueOnce(new Error("offline"));
    await expect(loadGalleryCatalog()).rejects.toThrow("offline");
    await expect(loadGalleryCatalog()).resolves.toEqual([]);
    expect(gallery.catalog).toHaveBeenCalledTimes(2);
  });

  it("shares the preview used on a card, its details and in the viewer", async () => {
    const light = "themes/example/preview.png";
    const dark = "themes/example/dark.png";
    await Promise.all([loadGalleryPreview(light), loadGalleryPreview(light)]);
    await expect(loadGalleryPreview(light)).resolves.toBe(light);
    await expect(loadGalleryPreview(dark)).resolves.toBe(dark);
    expect(gallery.preview.mock.calls).toEqual([[light], [dark]]);
    vi.advanceTimersByTime(60_000);
    await loadGalleryPreview(light);
    expect(gallery.preview).toHaveBeenCalledTimes(3);
  });

  it("does not cache failures and evicts old large previews to bound memory", async () => {
    gallery.preview
      .mockRejectedValueOnce(new Error("offline"))
      .mockResolvedValue("x".repeat(2_500_000));
    await expect(loadGalleryPreview("a")).rejects.toThrow("offline");
    await loadGalleryPreview("a");
    await loadGalleryPreview("b");
    await loadGalleryPreview("b");
    await loadGalleryPreview("a");
    expect(gallery.preview.mock.calls).toEqual([["a"], ["a"], ["b"], ["a"]]);
  });
});
