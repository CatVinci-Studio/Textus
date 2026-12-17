import { themeGallery } from "../../platform/ipc";

type Entry<T> = { value: T; expiresAt: number; cost: number };

/** Share in-flight work and briefly keep successful responses in this window.
 *  Failures are never cached, so trying again can reach a recovered gallery. */
function galleryRequests<T>(
  fetch: (key: string) => Promise<T>,
  ttl: number,
  budget: number,
  costOf: (value: T) => number,
) {
  const ready = new Map<string, Entry<T>>();
  const pending = new Map<string, Promise<T>>();
  let used = 0;

  function evict(key: string, entry: Entry<T>) {
    ready.delete(key);
    used -= entry.cost;
  }

  return (key: string): Promise<T> => {
    const cached = ready.get(key);
    if (cached) {
      if (cached.expiresAt > Date.now()) {
        ready.delete(key);
        ready.set(key, cached);
        return Promise.resolve(cached.value);
      }
      evict(key, cached);
    }
    const existing = pending.get(key);
    if (existing) return existing;

    const request = fetch(key)
      .then((value) => {
        const cost = costOf(value);
        if (cost <= budget) {
          for (const [oldKey, entry] of ready) {
            if (used + cost <= budget) break;
            evict(oldKey, entry);
          }
          ready.set(key, { value, cost, expiresAt: Date.now() + ttl });
          used += cost;
        }
        return value;
      })
      .finally(() => pending.delete(key));
    pending.set(key, request);
    return request;
  };
}

const catalog = galleryRequests(
  () => themeGallery.catalog(),
  30_000,
  1,
  () => 1,
);
export const loadGalleryCatalog = () => catalog("index");

// Data URLs cross the IPC bridge as strings. Budget by UTF-16 bytes, with a
// minimum per entry to also bound the size of the map for tiny previews.
export const loadGalleryPreview = galleryRequests(
  (path) => themeGallery.preview(path),
  60_000,
  8 * 1024 * 1024,
  (url) => Math.max(64 * 1024, 2 * url.length),
);
