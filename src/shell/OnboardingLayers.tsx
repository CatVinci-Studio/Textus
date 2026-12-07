import { Suspense } from "react";
import { lazyModule } from "../platform/lazy/lazy-module";
import { lazyComponent } from "../platform/lazy/lazy-component";
import type { Tutorial } from "./onboarding/useTutorial";
import type { Settings } from "../platform/prefs/SettingsContext";
import { Presence } from "../ui/motion/usePresence";
import { usePhoneLayout } from "../ui/controls/usePhoneLayout";
import type { Strings } from "../platform/i18n/strings";
import { hasFirstRunWelcome } from "../platform/capabilities";

// The tour runs once, on first launch, so it loads only when it starts.
const TutorialExperience = lazyComponent(
  lazyModule("tutorial", () => import("./onboarding/TutorialExperience"), {
    warm: true,
  }),
  (m) => m.TutorialExperience,
);

// The language welcome shows once, on first launch: loaded only then.
const LanguageWelcome = lazyComponent(
  lazyModule("language-welcome", () => import("./onboarding/LanguageWelcome")),
  (m) => m.LanguageWelcome,
);

/** The first-run layers over the window: the onboarding tour, and before
 *  it the language welcome. */
export function OnboardingLayers({
  tutorial,
  settings,
  setSettings,
  t,
}: {
  tutorial: Tutorial;
  settings: Settings;
  setSettings: (patch: Partial<Settings>) => void;
  t: Strings;
}) {
  const phone = usePhoneLayout();
  // Without the welcome, the language is the one detected until changed.
  const languageSettled = settings.languageChosen || !hasFirstRunWelcome;
  return (
    <>
      <Presence show={tutorial.active && languageSettled}>
        {tutorial.active && languageSettled && (
          <Suspense fallback={null}>
            <TutorialExperience
              tutorial={tutorial}
              t={t}
              language={settings.language}
              phone={phone}
            />
          </Suspense>
        )}
      </Presence>
      <Presence show={!languageSettled}>
        {!languageSettled && (
          <LanguageWelcome
            language={settings.language}
            onLanguage={(language) => setSettings({ language })}
            onContinue={() => setSettings({ languageChosen: true })}
          />
        )}
      </Presence>
    </>
  );
}
