// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import en from "../../../platform/i18n/locales/en";
import { TablePage } from "./TablePage";
import type { SettingsPageProps } from "./types";

const AboutPage = (props: SettingsPageProps) => (
  <TablePage {...props} page="about" />
);

import { standIn } from "../../../platform/utils/stand-in";

const openAboutLink = vi.hoisted(() => vi.fn());
vi.mock("../../../platform/ipc", () => ({
  links: {
    openAboutLink,
    openCommunityPage: vi.fn(),
  },
}));
vi.mock("../../../platform/app-info", () => ({
  appVersion: () => Promise.resolve("1.0.0"),
}));
vi.mock("../sections/general", async (importOriginal) => ({
  ...(await importOriginal<object>()),
  UpdateButton: () => null,
  UpdateChannelRow: () => null,
}));
vi.mock("../sections/guides", () => ({ GuidesSection: () => null }));

afterEach(cleanup);

it("has a Star on GitHub button, last, that opens the repository", () => {
  render(
    <AboutPage
      {...standIn<SettingsPageProps>({
        t: en,
        settings: { language: "en" },
        openHelp: () => {},
        onClose: () => {},
      })}
    />,
  );
  const star = screen.getByRole("button", { name: en.aboutStar });
  expect(star.parentElement?.lastElementChild).toBe(star);
  fireEvent.click(star);
  expect(openAboutLink).toHaveBeenCalledWith("github");
});
