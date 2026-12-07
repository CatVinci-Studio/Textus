import { fill } from "../../../platform/i18n/fill";
import { useEffect, useState } from "react";
import { fs, imageHostAuth } from "../../../platform/ipc";
import type { Strings } from "../../../platform/i18n/strings";
import {
  useSettings,
  type ImageHost,
} from "../../../platform/prefs/SettingsContext";
import {
  DEFAULT_IMAGE_SUBFOLDER,
  SAME_FOLDER,
  attachmentsFolderName,
  conventionsAppName,
  imageFolderExample,
  isImageSubfolder,
} from "../../../platform/prefs/image-folder";
import { Select } from "../../../ui/controls/Select";
import { SecretInput, SettingRow, VERBATIM_INPUT } from "./controls";
import { explainError } from "../../../platform/utils/error-explain";

/** The sentence naming the picture folder the document's project sets (its
 *  .textus/settings.json, or another app's settings it follows), which
 *  wins over Settings there; null when it sets none. */
function useProjectPictures(docPath: string | null, t: Strings): string | null {
  const [found, setFound] = useState<string | null>(null);
  useEffect(() => {
    setFound(null);
    if (!docPath) return;
    let current = true;
    void fs
      .folderConventions(docPath)
      .then((c) => {
        const rule = c.attachments;
        if (current && rule)
          setFound(
            fill(t.imageFolderProjectNote, {
              folder: attachmentsFolderName(rule.value, t),
              source: conventionsAppName(rule.app),
            }),
          );
      })
      .catch(() => {});
    return () => {
      current = false;
    };
  }, [docPath, t]);
  return found;
}

/** Where a saved document's images go, with the link a paste writes shown
 *  under it. A name is stored only once the backend would take it, so a
 *  half-typed one never reaches a paste. */
export function ImageFolderRow({
  t,
  docPath = null,
}: {
  t: Strings;
  /** The document in front: its project may name its own folder. */
  docPath?: string | null;
}) {
  const { settings, setSettings } = useSettings();
  const project = useProjectPictures(docPath, t);
  const same = settings.imageFolder === SAME_FOLDER;
  const [name, setName] = useState(() =>
    same ? DEFAULT_IMAGE_SUBFOLDER : settings.imageFolder,
  );
  const valid = isImageSubfolder(name);
  const example = imageFolderExample(same ? SAME_FOLDER : name, "photo.png");
  // The project decides there: nothing here would apply.
  if (project) return <SettingRow label={t.imageFolderLabel} hint={project} />;
  return (
    <SettingRow
      label={t.imageFolderLabel}
      hint={
        example === null ? undefined : (
          <code className="image-folder-example">{`![](${example})`}</code>
        )
      }
      error={!same && !valid ? t.imageFolderInvalid : null}
    >
      <div className="image-folder-control">
        <Select
          className="settings-select"
          aria-label={t.imageFolderLabel}
          value={same ? "same" : "subfolder"}
          onChange={(e) =>
            setSettings({
              imageFolder:
                e.target.value === "same"
                  ? SAME_FOLDER
                  : valid
                    ? name.trim()
                    : DEFAULT_IMAGE_SUBFOLDER,
            })
          }
        >
          <option value="subfolder">{t.imageFolderSubfolder}</option>
          <option value="same">{t.imageFolderSameFolder}</option>
        </Select>
        {!same && (
          <input
            {...VERBATIM_INPUT}
            className="tx-input settings-text-input image-folder-input"
            aria-label={t.imageFolderNameLabel}
            aria-invalid={!valid}
            placeholder={DEFAULT_IMAGE_SUBFOLDER}
            value={name}
            onChange={(e) => {
              setName(e.target.value);
              if (isImageSubfolder(e.target.value))
                setSettings({ imageFolder: e.target.value.trim() });
            }}
          />
        )}
      </div>
    </SettingRow>
  );
}

/** The chosen host's token; each host keeps its own. */
export function ImageHostTokenRow({ t }: { t: Strings }) {
  const { settings } = useSettings();
  return (
    <HostTokenRow key={settings.imageHost} host={settings.imageHost} t={t} />
  );
}

function HostTokenRow({ host, t }: { host: ImageHost; t: Strings }) {
  const [token, setToken] = useState("");
  const [tokenConfigured, setTokenConfigured] = useState(false);
  const [error, setError] = useState<string | null>(null);
  // What each host calls its token, and whether it can do without one.
  const { label, help, optional } = {
    picgo: {
      label: t.imagePicgoKeyLabel,
      help: t.imagePicgoKeyHint,
      optional: true,
    },
    smms: {
      label: t.imageSmmsTokenLabel,
      help: t.imageSmmsTokenHint,
      optional: false,
    },
    imgur: {
      label: t.imageImgurClientIdLabel,
      help: t.imageImgurClientIdHint,
      optional: false,
    },
    custom: {
      label: t.imageUploadTokenLabel,
      help: t.imageUploadTokenHint,
      optional: true,
    },
  }[host];

  useEffect(() => {
    imageHostAuth
      .tokenStatus(host)
      .then(setTokenConfigured)
      .catch(() => {});
  }, [host]);

  async function saveToken() {
    if (!token.trim()) return;
    try {
      await imageHostAuth.setToken(host, token.trim());
      setToken("");
      setTokenConfigured(true);
      setError(null);
    } catch (err) {
      setError(explainError(err, t));
    }
  }

  async function clearToken() {
    try {
      await imageHostAuth.clearToken(host);
      setTokenConfigured(false);
      setError(null);
    } catch (err) {
      setError(explainError(err, t));
    }
  }

  return (
    <SettingRow label={label} help={help} error={error}>
      <SecretInput
        t={t}
        label={label}
        saved={tokenConfigured}
        value={token}
        onChange={setToken}
        onSave={saveToken}
        onClear={clearToken}
        placeholder={optional ? t.imageUploadTokenPlaceholder : ""}
        saveDisabled={!token.trim()}
      />
    </SettingRow>
  );
}
