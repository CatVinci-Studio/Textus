import { fill } from "../../../platform/i18n/fill";
import { useEffect, useId, useState } from "react";
import { fs, imageHostAuth } from "../../../platform/ipc";
import type { Strings } from "../../../platform/i18n/strings";
import {
  useSettings,
  type ImageHost,
  type ImageNamingMode,
  type ImageStorageMode,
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
import { RowHelp, SecretInput, SettingRow, VERBATIM_INPUT } from "./controls";
import { explainError } from "../../../platform/utils/error-explain";

/** Settings > Images: one choice - this computer or an image host - and
 *  then only what that choice needs; how a picture is named, wherever it
 *  goes. */
export function ImageStorageSection({
  t,
  docPath,
}: {
  t: Strings;
  /** The document in front: its project may name its own folder. */
  docPath: string | null;
}) {
  const { settings, setSettings } = useSettings();
  const remote = settings.imageStorageMode === "image-host";
  return (
    <>
      <SettingRow label={t.imageStorageLabel}>
        <Select
          className="settings-select"
          aria-label={t.imageStorageLabel}
          value={settings.imageStorageMode}
          onChange={(e) =>
            setSettings({
              imageStorageMode: e.target.value as ImageStorageMode,
            })
          }
        >
          <option value="local">{t.imageStorageLocal}</option>
          <option value="image-host">{t.imageStorageRemote}</option>
        </Select>
      </SettingRow>
      {remote ? (
        <ImageHostRows t={t} />
      ) : (
        <ImageFolderRow t={t} docPath={docPath} />
      )}
      <ImageNamingRow t={t} />
    </>
  );
}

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
function ImageFolderRow({
  t,
  docPath,
}: {
  t: Strings;
  docPath: string | null;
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

/** What a stored picture is called: the same rule for a file beside the
 *  document and for an upload. */
function ImageNamingRow({ t }: { t: Strings }) {
  const { settings, setSettings } = useSettings();
  return (
    <SettingRow label={t.imageNamingLabel}>
      <Select
        className="settings-select"
        aria-label={t.imageNamingLabel}
        value={settings.imageNamingMode}
        onChange={(e) =>
          setSettings({
            imageNamingMode: e.target.value as ImageNamingMode,
          })
        }
      >
        <option value="auto">{t.imageNamingAuto}</option>
        <option value="original">{t.imageNamingOriginal}</option>
        <option value="ask">{t.imageNamingAsk}</option>
      </Select>
    </SettingRow>
  );
}

const HOST_NAMES: Record<Exclude<ImageHost, "custom">, string> = {
  picgo: "PicGo / PicList",
  smms: "SM.MS",
  imgur: "Imgur",
};

function ImageHostRows({ t }: { t: Strings }) {
  const { settings, setSettings } = useSettings();
  const host = settings.imageHost;
  return (
    <>
      <SettingRow label={t.imageHostLabel}>
        <Select
          className="settings-select"
          aria-label={t.imageHostLabel}
          value={host}
          onChange={(e) =>
            setSettings({ imageHost: e.target.value as ImageHost })
          }
        >
          {Object.entries(HOST_NAMES).map(([id, label]) => (
            <option key={id} value={id}>
              {label}
            </option>
          ))}
          <option value="custom">{t.imageHostCustom}</option>
        </Select>
      </SettingRow>
      {host === "picgo" && (
        <TextFieldRow
          label={t.imagePicgoEndpointLabel}
          help={t.imagePicgoEndpointHint}
          type="url"
          placeholder="http://127.0.0.1:36677/upload"
          value={settings.imagePicgoEndpoint}
          onChange={(v) => setSettings({ imagePicgoEndpoint: v })}
        />
      )}
      {host === "custom" && (
        <>
          <TextFieldRow
            label={t.imageUploadEndpointLabel}
            help={t.imageUploadEndpointHint}
            type="url"
            placeholder="https://images.example.com/upload"
            value={settings.imageUploadEndpoint}
            onChange={(v) => setSettings({ imageUploadEndpoint: v })}
          />
          <TextFieldRow
            label={t.imageUploadUrlFieldLabel}
            help={t.imageUploadUrlFieldHint}
            placeholder="url"
            value={settings.imageUploadUrlField}
            onChange={(v) => setSettings({ imageUploadUrlField: v })}
          />
        </>
      )}
      {/* Keyed: each host keeps its own token. */}
      <ImageHostTokenRow key={host} host={host} t={t} />
    </>
  );
}

function TextFieldRow({
  label,
  help,
  type = "text",
  placeholder,
  value,
  onChange,
}: {
  label: string;
  help: string;
  type?: "text" | "url";
  placeholder: string;
  value: string;
  onChange: (value: string) => void;
}) {
  // Named by the label alone: the "?" sits inside the <label>.
  const id = useId();
  return (
    <label className="settings-row image-settings-row" htmlFor={id}>
      <div className="settings-row-label">
        <span id={`${id}-label`}>{label}</span>
        <RowHelp label={label}>{help}</RowHelp>
      </div>
      <input
        id={id}
        aria-labelledby={`${id}-label`}
        {...VERBATIM_INPUT}
        className="tx-input settings-text-input image-settings-input"
        type={type}
        placeholder={placeholder}
        value={value}
        onChange={(e) => onChange(e.target.value)}
      />
    </label>
  );
}

function ImageHostTokenRow({ host, t }: { host: ImageHost; t: Strings }) {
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
