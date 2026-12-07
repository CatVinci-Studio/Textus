import {
  canPickFolder,
  canRevealInFileManager,
  canSearchWeb,
} from "../../capabilities";
import BACKEND_DEFAULTS from "../backend-defaults.json";
import {
  AI_CHANGE_MODES,
  COMPLETION_TONES,
  REVISION_DISPLAYS,
  SEARCH_SERVICES,
} from "../settings-values";
import { choice, custom, named, row, stored, toggle } from "./types";

const chat = (group: string) => ({ page: "chat", group });
const memory = (group: string) => ({ page: "memory", group });

/** Textus AI: Models (the master switch, then the model each use takes and
 *  the providers), Chat & writing (from what is used most to what is set
 *  once), Memory & projects, Skills, External tools. */
export const AI = [
  // Its own switch: it must stay in reach while Textus AI is off.
  custom("textusAi", BACKEND_DEFAULTS.textusAi, "textusAi", {
    page: "models",
    group: "switch",
  }),
  stored("textusAiResumeAt", null),
  // The model each use takes, then the providers to sign in to.
  custom("aiProvider", "openai", "models", { page: "models", group: "models" }),
  stored("writingProvider", ""),
  stored("writingModels", {}),
  stored("agentModels", {}),
  stored("chatAgent", ""),
  stored("agentOptions", {}),
  stored("imageModelProvider", "chat"),
  stored("imageModel", ""),
  stored("imagesPerRequest", 2),
  stored("imageModelEndpoint", ""),
  stored("providerAddresses", {}),

  // What it switches: the chat's button in the window bar and its entries
  // in the menus - not whether Textus AI is on.
  toggle("enableAskAi", true, { ...chat("chat"), title: "aiAskToggleLabel" }),
  choice("aiChangeMode", "revision", named("aiChangeMode", AI_CHANGE_MODES), {
    ...chat("chat"),
    title: "aiChangeModeLabel",
    help: "aiChangeModeHint",
    when: (s) => s.enableAskAi,
  }),
  // A view the window has no room for can't be picked.
  custom(
    "revisionDisplay",
    "final",
    "revisionDisplay",
    { ...chat("chat"), when: (s) => s.enableAskAi },
    REVISION_DISPLAYS,
  ),
  // Research is a mode of the chat: with the chat off, none of it.
  toggle("researchSubHelpers", false, {
    ...chat("research"),
    title: "researchSubHelpersLabel",
    help: "researchSubHelpersHint",
    when: (s) => s.enableAskAi,
  }),
  toggle("researchCheckClaims", false, {
    ...chat("research"),
    title: "researchCheckClaimsLabel",
    help: "researchCheckClaimsHint",
    when: (s) => s.enableAskAi,
  }),
  custom(
    "searchService",
    "auto",
    "searchService",
    { ...chat("research"), when: (s) => canSearchWeb && s.enableAskAi },
    SEARCH_SERVICES,
  ),
  stored("searxngUrl", ""),
  stored("sourcesAsFootnotes", false),

  toggle("enableCompletion", true, {
    ...chat("writing"),
    title: "aiCompletionLabel",
  }),
  // Textus AI's, or a plugin's source.
  custom("completionSource", "textus", "completionSource", {
    ...chat("writing"),
    when: (s) => s.enableCompletion,
  }),
  choice(
    "completionTone",
    "default",
    COMPLETION_TONES.map((tone) => ({
      value: tone,
      label: `completionTone_${tone}` as const,
    })),
    {
      ...chat("writing"),
      title: "completionToneLabel",
      when: (s) => s.enableCompletion,
    },
  ),
  toggle("enableGrammarCheck", true, {
    ...chat("writing"),
    title: "aiGrammarLabel",
  }),
  choice(
    "grammarStrictness",
    "standard",
    named("grammarStrictness", ["typos", "standard", "strict"]),
    {
      ...chat("writing"),
      title: "grammarStrictnessLabel",
      when: (s) => s.enableGrammarCheck,
    },
  ),
  custom("writingConventions", "automatic", "writingConventions", {
    ...chat("writing"),
  }),
  stored("aiButtonsHidden", []),
  stored("aiButtonsAdded", []),
  stored("aiTranslateTo", ""),
  stored("pinAgentWindow", false),

  toggle("rememberAutomatically", BACKEND_DEFAULTS.rememberAutomatically, {
    ...memory("memory"),
    title: "rememberAutomaticallyLabel",
    help: "rememberAutomaticallyHint",
  }),
  custom("agentWorkspaceRoot", "", "agentWorkspaceRoot", {
    ...memory("project"),
    when: () => canPickFolder,
  }),
  row({ ...memory("project"), custom: "agentSystemPrompt" }),
  row({
    ...memory("project"),
    custom: "agentWorkspace",
    when: () => canRevealInFileManager,
  }),

  // The AI panel's buttons, each mode's built-in skills, one's own, then
  // the catalog's to install.
  row({ page: "skills", group: "skills", custom: "skills" }),
  // The MCP servers that give the AI more tools, and plugins' agents.
  custom("mcpServers", [], "mcp", { page: "mcp", group: "servers" }),
];
