import { loadSettings } from "../../../../platform/prefs/settings-store";
import { loadConversationTurns } from "../chat-history";
import {
  conversationScope,
  DRAFT,
  liveConversation,
  onLiveConversation,
  onOpenConversations,
  openConversations,
} from "../conversation-scope";
import { ConversationModel } from "./conversation-model";
import type { ConversationEnv } from "./conversation-types";
import { attachedDocument } from "./document-port";
import { aiRoot } from "../../workspace/ai-root";
import { subscribeSplit, windowTabs } from "../../../../ui/layout/store";
import { BoundedCache } from "../../../../platform/utils/bounded-cache";

/**
 * The window's conversations, one model each, whatever draws them: an AI
 * tab its own, the document in front its scope's live one. They outlive
 * every editor; one goes when its tab is closed.
 */
const models: ConversationModel[] = [];
/** The one not yet sent in any scope. */
let draft: ConversationModel | null = null;
let watching = false;
/** Conversations with no scope an AI tab has shown: one goes once none
 *  does. Not before, as a restored one's tab comes after it. */
const tabbed = new WeakSet<ConversationModel>();

/** The conversations the window's AI tabs show. */
function inAiTabs(): Set<string> {
  const ids = new Set<string>();
  for (const tab of windowTabs()) {
    const view = tab.view as { view?: string; state?: unknown } | undefined;
    const id = (view?.state as { conversation?: string } | undefined)
      ?.conversation;
    if (view?.view === "ai" && id) ids.add(id);
  }
  return ids;
}

/** The window as a conversation finds it: the document in front, if any,
 *  and the settings as they are now. */
function windowEnv(): ConversationEnv {
  const settings = loadSettings();
  const port = attachedDocument()?.port ?? null;
  return {
    docPath: port?.docPath ?? null,
    workspaceRoot: aiRoot(settings),
    settings,
    port,
  };
}

/**
 * The model of conversation `id` in `scope`, read from History the first
 * time; `DRAFT` is the window's conversation not yet sent anywhere.
 */
export function conversationFor(
  id: string,
  scope: string | null,
): ConversationModel {
  watch();
  if (id === DRAFT) {
    if (draft?.scope !== null) draft = create();
    return draft;
  }
  const found = models.find((model) => model.id === id);
  const model = found ?? create(id);
  model.scope ??= scope;
  if (!found)
    void loadConversationTurns(id)
      .catch(() => null)
      .then((turns) => model.adopt(id, turns ?? []));
  return model;
}

function create(id?: string): ConversationModel {
  const model = new ConversationModel({
    env: windowEnv,
    id,
    onIdentity: dropTwins,
  });
  models.push(model);
  return model;
}

function drop(model: ConversationModel) {
  if (draft === model) draft = null;
  left.delete(model.id);
  models.splice(models.indexOf(model), 1);
  model.dispose();
}

/** `model` became a conversation another model held: that one gives way. */
function dropTwins(model: ConversationModel) {
  for (const other of [...models])
    if (other !== model && other.id === model.id) drop(other);
}

/** The scopes this window's tabs are in. */
function scopesShown(): Set<string> {
  const root = aiRoot(loadSettings());
  const scopes = new Set<string>();
  for (const tab of windowTabs()) {
    const path = (tab as { path?: string | null }).path ?? null;
    const scope = conversationScope(path, root);
    if (scope) scopes.add(scope);
  }
  return scopes;
}

/** The open and live conversations of scopes no tab here is in any more,
 *  the most
 *  recently left first to stay: coming back to a folder finds its
 *  conversation as it was, without one model kept for every folder ever
 *  visited. Emptied when the window goes idle. */
const left = new BoundedCache<string, ConversationModel>({
  name: "AI: conversations of folders left",
  maxBytes: 8 * 1024 * 1024,
  maxEntries: 4,
  weigh: (_id, model) => model.bytes,
});

/** A conversation whose tab was closed, here or in another window, ends;
 *  those of a scope this window has left go into `left`, and out
 *  of it once others push it out; one with no scope, kept nowhere else,
 *  once this window's tab goes. One in use (writing, or drawn) is not
 *  left behind. */
function watch() {
  if (watching) return;
  watching = true;
  const closed = () => {
    const shown = scopesShown();
    for (const model of [...models]) {
      const { scope, id } = model;
      if (!scope) continue;
      const kept =
        openConversations(scope).includes(id) || liveConversation(scope) === id;
      if (!kept) drop(model);
      else if (shown.has(scope) || model.inUse) left.delete(id);
      else if (!left.has(id)) left.set(id, model);
    }
    // Pushed out of `left`, or let go with it when the window went idle:
    // read from History again when its folder is come back to.
    for (const model of [...models]) {
      const { scope, id } = model;
      if (scope && !shown.has(scope) && !model.inUse && !left.has(id))
        drop(model);
    }
  };
  const untabbed = () => {
    const shown = inAiTabs();
    for (const model of [...models]) {
      if (model.scope || model === draft) continue;
      if (shown.has(model.id)) tabbed.add(model);
      else if (tabbed.has(model)) drop(model);
    }
  };
  onOpenConversations(closed);
  onLiveConversation(closed);
  subscribeSplit(() => {
    untabbed();
    closed();
  });
}

/** Conversation `id`, restored for a tab that never came: it goes. */
export function forgetConversation(id: string): void {
  const model = models.find((m) => m.id === id && m !== draft);
  if (model) drop(model);
}

/** Forgets every conversation, for tests. */
export function resetConversationsForTests(): void {
  for (const model of [...models]) drop(model);
}
