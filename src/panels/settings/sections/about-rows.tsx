import { useEffect, useState } from "react";
import type { SettingsPageProps } from "../pages/types";
import { GuidesSection } from "./guides";
import { LinkRow } from "./controls";
import { UpdateButton } from "./general";
import { appVersion } from "../../../platform/app-info";
import { isDesktopApp } from "../../../platform/capabilities";
import { emitMenuEvent } from "../../../platform/menu-events";
import { links } from "../../../platform/ipc";
import appIcon from "../../../../src-tauri/icons/128x128@2x.png";
import { useShareTextus } from "./about";

/** About's head: Textus and its version, passing it on, and checking for
 *  updates. */
export function AboutCard({ t, checkUpdates = false }: SettingsPageProps) {
  const [version, setVersion] = useState("");
  const { copied, share } = useShareTextus(t);
  useEffect(() => {
    appVersion()
      .then(setVersion)
      .catch(() => setVersion(""));
  }, []);
  return (
    <div className="settings-about-card">
      <img className="settings-about-card-icon" src={appIcon} alt="" />
      {/* The name, then the button: under the name, not the icon, when
          the two don't fit side by side. */}
      <div className="settings-about-card-main">
        <div className="settings-about-card-text">
          <div className="settings-about-card-name">Textus</div>
          <div className="settings-about-card-version">{version}</div>
          {/* Passing Textus on, then starring it. */}
          <div className="settings-about-card-links">
            <button
              type="button"
              className="settings-about-card-link"
              onClick={share}
            >
              {copied ? t.codeBlockCopied : t.aboutShare}
            </button>
            <button
              type="button"
              className="settings-about-card-link"
              onClick={() => void links.openAboutLink("github")}
            >
              {t.aboutStar}
            </button>
          </div>
        </div>
        <UpdateButton t={t} checkOnOpen={checkUpdates} />
      </div>
    </div>
  );
}

/** Help: the welcome, the guides, reporting a problem, the community. */
export function HelpLinks({
  t,
  settings,
  openHelp,
  onClose,
}: SettingsPageProps) {
  return (
    <>
      {isDesktopApp && (
        <LinkRow label={t.menuHelpWelcome} onOpen={() => openHelp("welcome")} />
      )}
      <GuidesSection t={t} language={settings.language} openHelp={openHelp} />
      {isDesktopApp && (
        <LinkRow
          label={t.menuHelpReport}
          onOpen={() => {
            onClose();
            emitMenuEvent("help-report");
          }}
        />
      )}
      <LinkRow
        label={t.menuHelpCommunity}
        onOpen={() => void links.openCommunityPage(settings.language)}
      />
    </>
  );
}

/** Last: where Textus lives and who made it. */
export function AboutLinks({ t, openHelp }: SettingsPageProps) {
  return (
    <p className="settings-about-links">
      <button type="button" onClick={() => void links.openAboutLink("github")}>
        GitHub
      </button>
      <button type="button" onClick={() => void links.openAboutLink("discord")}>
        Discord
      </button>
      <button type="button" onClick={() => void links.openAboutLink("qq")}>
        {t.aboutQq}
      </button>
      <button type="button" onClick={() => openHelp("licenses")}>
        {t.aboutLicenses}
      </button>
      <span>{t.aboutMadeBy}</span>
    </p>
  );
}
