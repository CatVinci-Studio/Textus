import { useCatalogWork } from "../pages/useCatalogWork";
import { catalogMessage } from "../pages/CatalogStatus";
import { Byline } from "../pages/CatalogRow";
import { useSettingsIndexing } from "../indexing";
import {
  useEffect,
  useRef,
  useState,
  type HTMLAttributes,
  type ReactNode,
} from "react";
import type { Strings } from "../../../platform/i18n/strings";
import { links } from "../../../platform/ipc";
import {
  loadGalleryCatalog,
  loadGalleryPreview,
} from "../../../ui/theme/theme-gallery-requests";
import {
  galleryStatus,
  installGalleryTheme,
  installedCopy,
  type GalleryTheme,
  localizedTheme,
} from "../../../ui/theme/theme-gallery";
import { withUserTheme } from "../../../ui/theme/theme-import";
import { isEffectiveDark } from "../../../ui/theme/imported-theme";
import { useLatest } from "../../../platform/utils/hooks/useLatest";
import { useSettings } from "../../../platform/prefs/SettingsContext";
import { explainError } from "../../../platform/utils/error-explain";
import { openDiagramViewer } from "../../../editor/diagram-zoom";
import { AvailableSection } from "../pages/AvailableSection";
import { installsText } from "../pages/installs-text";
import { matchesWords } from "../../../platform/utils/match-words";
import { ThemeSample } from "./ThemeSample";

/** The themes whose name, author or description hold every word of
 *  `query`. */
function searchThemes(list: GalleryTheme[], query: string): GalleryTheme[] {
  return list.filter((theme) =>
    matchesWords(
      [theme.name, theme.author, theme.description].join("\n"),
      query,
    ),
  );
}

/** The user's themes the gallery has a newer version of, by their id. */
export function galleryUpdates(
  catalog: GalleryTheme[] | null,
  userThemes: Parameters<typeof installedCopy>[1],
): Map<string, GalleryTheme> {
  const out = new Map<string, GalleryTheme>();
  for (const theme of catalog ?? []) {
    const installed = installedCopy(theme, userThemes);
    if (installed && galleryStatus(theme, installed) === "update")
      out.set(installed.id, theme);
  }
  return out;
}

/** Installing a gallery theme (or its update) into the user's themes; a
 *  first install is put to use. */
export function useGalleryInstall(t: Strings) {
  const { settings, setSettings } = useSettings();
  const latest = useLatest(settings);
  const { busy, error, run } = useCatalogWork();
  const install = (theme: GalleryTheme) =>
    run(
      theme.id,
      async () => {
        const installed = installedCopy(theme, latest.current.userThemes);
        const meta = await installGalleryTheme(theme, installed);
        setSettings({
          userThemes: withUserTheme(latest.current.userThemes, meta),
          ...(installed ? {} : { themeId: meta.id }),
        });
      },
      (err) => `${t.themeGalleryInstallFailed} ${explainError(err, t)}`,
    );
  return { busy, error, install };
}

/** Settings › Extensions › Themes, under the user's themes: the gallery's
 *  themes not installed yet. */
export function AvailableThemes({
  t,
  query,
  gallery,
  install,
  onOpen,
}: {
  t: Strings;
  query: string;
  gallery: ReturnType<typeof useGalleryCatalog>;
  install: ReturnType<typeof useGalleryInstall>;
  onOpen: (theme: GalleryTheme) => void;
}) {
  const { settings } = useSettings();
  const { catalog, failed, retry } = gallery;
  const shown = (catalog ? searchThemes(catalog, query) : []).filter(
    (theme) => !installedCopy(theme, settings.userThemes),
  );
  const message = catalogMessage({
    t,
    status: failed !== null ? "failed" : catalog ? "ready" : "loading",
    error: failed,
    retry,
    extra: (
      <button
        type="button"
        className="tx-button text-button settings-inline-button"
        onClick={() => void links.openAboutLink("themes")}
      >
        {t.themeGalleryWebsite}
      </button>
    ),
    query,
    shown: shown.length,
  });
  return (
    <AvailableSection
      t={t}
      kind="themes"
      cards
      searching={!!query.trim()}
      message={message}
      note={
        install.error && (
          <div className="settings-error" role="alert">
            {install.error}
          </div>
        )
      }
      rows={shown.map((theme) => (
        <GalleryItem
          key={theme.id}
          t={t}
          theme={theme}
          busy={install.busy === theme.id}
          onInstall={() => void install.install(theme)}
          onOpen={() => onOpen(theme)}
        />
      ))}
    />
  );
}

/** A theme's card, installed or in the gallery alike: its screenshot (an
 *  sample drawn from the theme's CSS when it has none), its name, line and byline - opening its
 *  page when it has one - and its buttons. */
export function ThemeCard({
  t,
  name,
  description,
  previews,
  sampleOf,
  byline,
  onOpen,
  children,
  ...rest
}: {
  t: Strings;
  name: string;
  description?: string;
  previews?: string[];
  /** An installed theme with no screenshot: drawn from its own CSS. */
  sampleOf?: { id: string; hasDark: boolean; dark: boolean };
  byline?: ReactNode;
  onOpen?: () => void;
  children: ReactNode;
} & HTMLAttributes<HTMLDivElement>) {
  const title = (
    <span className="settings-row-label plugin-card-name tx-truncate theme-card-name">
      {name}
    </span>
  );
  return (
    <div
      {...rest}
      className="theme-gallery-item"
      aria-label={name}
      role="group"
    >
      {previews?.length ? (
        <GalleryPreview
          paths={previews}
          label={`${t.themePreviewEnlarge}: ${name}`}
        />
      ) : sampleOf ? (
        <ThemeSample {...sampleOf} />
      ) : (
        <div className="theme-gallery-preview theme-sample" aria-hidden>
          <span className="theme-sample-heading">Aa</span>
        </div>
      )}
      {/* Its name and its buttons on one line; what it is under them. */}
      <div className="theme-card-head">
        {onOpen ? (
          <button type="button" className="theme-card-open" onClick={onOpen}>
            {title}
          </button>
        ) : (
          title
        )}
        <div className="theme-card-actions">{children}</div>
      </div>
      {description && (
        <span className="settings-row-hint tx-clamp plugin-card-description">
          {description}
        </span>
      )}
      {byline}
    </div>
  );
}

/** A gallery theme's card: Install beside it. */
function GalleryItem({
  t,
  theme,
  busy,
  onInstall,
  onOpen,
}: {
  t: Strings;
  theme: GalleryTheme;
  busy: boolean;
  onInstall: () => void;
  onOpen: () => void;
}) {
  return (
    <ThemeCard
      t={t}
      name={theme.name}
      description={theme.description}
      previews={theme.previews}
      byline={<ThemeByline t={t} theme={theme} />}
      onOpen={onOpen}
    >
      <button
        type="button"
        className="tx-button text-button settings-inline-button"
        disabled={busy}
        onClick={onInstall}
      >
        {t.themeGalleryInstall}
      </button>
    </ThemeCard>
  );
}

/** The gallery's entry for each installed theme, by the installed id. */
export function galleryCopies(
  catalog: GalleryTheme[] | null,
  userThemes: Parameters<typeof installedCopy>[1],
): Map<string, GalleryTheme> {
  const out = new Map<string, GalleryTheme>();
  for (const theme of catalog ?? []) {
    const installed = installedCopy(theme, userThemes);
    if (installed) out.set(installed.id, theme);
  }
  return out;
}

/** Who made a gallery theme and how often it was installed. */
export function ThemeByline({ t, theme }: { t: Strings; theme: GalleryTheme }) {
  return (
    <Byline t={t} author={theme.author} installs={installsText(theme, t)} />
  );
}

/** Screenshots fetched at once, at most: a long catalog scrolled quickly
 *  shouldn't start a download per row. */
const MAX_PREVIEW_FETCHES = 3;
let previewFetches = 0;
const waitingFetches: (() => void)[] = [];

/** Runs `task` once one of the preview slots is free. A finished task hands
 *  its slot straight to the next waiting one, so the count never overshoots. */
async function inPreviewSlot<T>(task: () => Promise<T>): Promise<T> {
  if (previewFetches < MAX_PREVIEW_FETCHES) previewFetches++;
  else await new Promise<void>((resolve) => waitingFetches.push(resolve));
  try {
    return await task();
  } finally {
    const next = waitingFetches.shift();
    if (next) next();
    else previewFetches--;
  }
}

/** A theme's screenshot - `at`, else the one for the current appearance:
 *  the second, a theme's dark look, in dark - fetched through the backend as
 *  a `data:` URL once it scrolls into view; an empty frame until then. A
 *  click shows it large in the picture viewer, the others a step away. */
export function GalleryPreview({
  paths,
  label,
  at,
  large,
}: {
  paths: string[];
  label: string;
  at?: number;
  large?: boolean;
}) {
  const { settings } = useSettings();
  const shown =
    at ?? (isEffectiveDark(settings.theme) && paths.length > 1 ? 1 : 0);
  const path = paths[shown];
  const frame = useRef<HTMLDivElement>(null);
  const [visible, setVisible] = useState(false);
  const [preview, setPreview] = useState<{ path: string; url: string }>();
  const src = preview && preview.path === path ? preview.url : undefined;

  useEffect(() => {
    const el = frame.current;
    if (!el || visible) return;
    const observer = new IntersectionObserver((entries) => {
      if (entries.some((entry) => entry.isIntersecting)) setVisible(true);
    });
    observer.observe(el);
    return () => observer.disconnect();
  }, [visible]);

  useEffect(() => {
    if (!path || !visible) return;
    let cancelled = false;
    inPreviewSlot(() =>
      // A row closed while it waited for a slot needs no download.
      cancelled ? Promise.resolve(null) : loadGalleryPreview(path),
    )
      .then((url) => {
        if (!cancelled && url !== null) setPreview({ path, url });
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, [path, visible]);

  return (
    <div
      className={`theme-gallery-preview${large ? " is-large" : ""}`}
      ref={frame}
    >
      {src && (
        <button
          type="button"
          className="theme-gallery-enlarge"
          aria-label={label}
          onClick={(e) => {
            const img = e.currentTarget.querySelector("img");
            const pictures = paths.map((p, i) =>
              i === shown && src
                ? src
                : loadGalleryPreview(p).catch(() => null),
            );
            if (img)
              openDiagramViewer(img, e.currentTarget, { pictures, at: shown });
          }}
        >
          <img src={src} alt="" draggable={false} />
        </button>
      )}
    </div>
  );
}

/** The gallery's catalog, reused if fresh on open. A failed request can
 *  be made again with `retry`. */
export function useGalleryCatalog() {
  const { settings } = useSettings();
  const [themes, setCatalog] = useState<GalleryTheme[] | null>(null);
  const catalog =
    themes?.map((theme) => localizedTheme(theme, settings.language)) ?? null;
  const [failed, setFailed] = useState<unknown>(null);
  const [attempt, setAttempt] = useState(0);

  const indexing = useSettingsIndexing();
  useEffect(() => {
    if (indexing) return;
    let cancelled = false;
    setCatalog(null);
    setFailed(null);
    loadGalleryCatalog()
      .then((themes) => !cancelled && setCatalog(themes))
      .catch((error: unknown) => !cancelled && setFailed(error ?? "?"));
    return () => {
      cancelled = true;
    };
  }, [attempt, indexing]);

  return { catalog, failed, retry: () => setAttempt((n) => n + 1) };
}
