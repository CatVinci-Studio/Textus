import { Suspense, type ComponentProps, type ComponentType } from "react";
import { PluginTabIcon } from "./plugin-tab-icon";
import { lazyComponent } from "../../../platform/lazy/lazy-component";
import { lazyModule } from "../../../platform/lazy/lazy-module";
import { FramePlaceholder } from "./frame-heights";

/**
 * What draws plugins in the window, loaded the first time one is shown. The
 * rest of the app imports them from here, not from their modules.
 */
const webviews = lazyModule(
  "plugin-webviews",
  () => import("./plugin-webview-hosts"),
);
const lists = lazyModule("plugin-lists", () => import("./PluginListView"));
const codeBlocks = lazyModule(
  "plugin-code-blocks",
  () => import("./PluginCodeBlock"),
);
const webPages = lazyModule("plugin-web-page", () => import("./WebPagePane"));

/** A lazy component that waits by itself: nothing shows until it loads. */
function waiting<P extends object>(Lazy: ComponentType<P>): ComponentType<P> {
  return function Waiting(props: P) {
    return (
      <Suspense fallback={null}>
        <Lazy {...props} />
      </Suspense>
    );
  };
}

export const PluginTabPane = waiting(
  lazyComponent(webviews, (m) => m.PluginTabPane),
);
export const PluginWebviewPanel = waiting(
  lazyComponent(webviews, (m) => m.PluginWebviewPanel),
);
export const PluginSettingsWebview = waiting(
  lazyComponent(webviews, (m) => m.PluginSettingsWebview),
);
const LazyCodeBlock = lazyComponent(codeBlocks, (m) => m.PluginCodeBlock);
/** Kept at its page's last height while it loads, not collapsed. */
export function PluginCodeBlock(props: ComponentProps<typeof LazyCodeBlock>) {
  return (
    <Suspense fallback={<FramePlaceholder heightKey={props.widget} />}>
      <LazyCodeBlock {...props} />
    </Suspense>
  );
}
export const PluginListPane = waiting(
  lazyComponent(lists, (m) => m.PluginListPane),
);
export const WebPagePane = waiting(
  lazyComponent(webPages, (m) => m.WebPagePane),
);

export { PluginTabIcon };
