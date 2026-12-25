// How near a lazy picture starts to load is the engine's own choice, and
// WebKit's newer builds wait until it is all but on screen: it then opened
// under the reader's eye and pushed the text below it down. Within this
// many screens of the document's, the app asks for it itself.
const LOAD_SCREENS = 2;

const observers = new WeakMap<Element, IntersectionObserver>();

function observerOf(scroller: Element): IntersectionObserver {
  let near = observers.get(scroller);
  if (!near) {
    near = new IntersectionObserver(
      (entries, observer) => {
        for (const { target, isIntersecting } of entries) {
          if (!isIntersecting) continue;
          observer.unobserve(target);
          (target as HTMLImageElement).loading = "eager";
        }
      },
      { root: scroller, rootMargin: `${LOAD_SCREENS * 100}% 0px` },
    );
    observers.set(scroller, near);
  }
  return near;
}

/** Loads `img`, a lazy picture about to be placed in a document, once it
 *  is within two screens of the screen. Outside a document's scroller it
 *  stays the engine's to load. */
export function loadWhenNear(img: HTMLImageElement): void {
  if (typeof IntersectionObserver === "undefined") return;
  requestAnimationFrame(() => {
    const scroller = img.closest(".editor-scroll");
    if (!scroller || img.loading !== "lazy") return;
    const near = observerOf(scroller);
    // Another picture in the same place: asked about anew.
    near.unobserve(img);
    near.observe(img);
  });
}
