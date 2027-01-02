import { isConversationTab } from "./ai-tabs";
import {
  useEffect,
  useMemo,
  useRef,
  useSyncExternalStore,
  type MutableRefObject,
} from "react";
import {
  DRAFT,
  closeConversation,
  conversationScope,
  liveConversation,
  onLiveConversation,
  onOpenConversations,
  openConversations,
  setLiveConversation,
} from "../../panels/ai/chat/conversation-scope";
import { useChatHistory } from "../../panels/ai/chat/chat-history";
import {
  makeBlankTab,
  makeStartTab,
  type DocTab,
} from "../../editor/document/doc-tabs";
import {
  documentInFront,
  ifFits,
  placeOnArrival,
  windowLayout,
} from "../../ui/layout/store";
import { moveTab, splitOff } from "../../ui/layout/ops";
import { paneWithTab } from "../../ui/layout/tree";
import type { TabState } from "../tabs/useTabState";
import { isPhoneLayout } from "../../platform/phone-layout";
import { usePhoneLayout } from "../../ui/controls/usePhoneLayout";
import { onBack } from "../mobile/back";
import {
  conversationIn,
  onAiPress,
  openConversationTab,
  setConversationOpener,
  setTextusAiOpener,
} from "./ai-tabs";
import { conversationFor } from "../../panels/ai/chat/conversation/conversation-registry";
import { storeAgent } from "../../panels/ai/chat/conversation/conversation-agent";
import { externalAgent } from "../../panels/plugins/contributions/agents";
import { chatTitles } from "../../panels/ai/chat/chat-title";

const NONE: string[] = [];

const conversationOf = (tab: DocTab) => conversationIn(tab.view?.state);

/** The folder's live conversation, and those its AI tabs are wanted for:
 *  none while the AI is hidden, else the open ones (the live one, or a
 *  draft, when none is). */
function useConversations(scope: string | null, shown: boolean) {
  const open = useSyncExternalStore(onOpenConversations, () =>
    scope ? openConversations(scope) : NONE,
  );
  const live = useSyncExternalStore(
    (changed) => onLiveConversation(() => changed()),
    () => (scope ? liveConversation(scope) : null),
  );
  const wanted = useMemo(
    () => (!shown ? NONE : open.length ? open : [live ?? DRAFT]),
    [shown, open, live],
  );
  return { wanted, live };
}

/** The AI tabs' titles as History names them, and the tab in front making
 *  its conversation the live one. */
function useAiTabFollows(tabs: TabState, scope: string | null, aiKey: string) {
  const { tabsRef, updateTab, activeTabId } = tabs;
  const history = useChatHistory();
  const titles = useMemo(() => chatTitles(history), [history]);
  // Titles as History names them; a tab given a conversation not named yet
  // keeps none of the last one's. aiKey: the AI tabs, which the ref hides.
  useEffect(() => {
    for (const tab of tabsRef.current.filter(isConversationTab)) {
      const id = conversationOf(tab);
      const title = titles.get(id) || undefined;
      if (tab.view?.title !== title)
        updateTab(tab.id, { view: { ...tab.view!, title } });
    }
  }, [aiKey, titles, tabsRef, updateTab]);

  // The tab brought to the front makes its conversation the live one.
  const front = tabsRef.current.find((tab) => tab.id === activeTabId);
  const frontConversation =
    front && isConversationTab(front) ? conversationOf(front) : null;
  useEffect(() => {
    if (scope && frontConversation && frontConversation !== DRAFT)
      setLiveConversation(scope, frontConversation);
  }, [scope, frontConversation]);
}

/** What opens a conversation in a tab (+, History, Quick Ask) and the AI
 *  button, while shown. */
function useAiCommands({
  tabs,
  scope,
  workspaceRoot,
  live,
  setShown,
  asked,
}: {
  tabs: TabState;
  scope: string | null;
  workspaceRoot: string | null;
  live: string | null;
  setShown: (shown: boolean) => void;
  asked: MutableRefObject<{ id: string; beside: string } | null>;
}) {
  const { tabsRef, activeTabId } = tabs;
  const phone = usePhoneLayout();
  // A + (or History, Quick Ask): a conversation in a tab of its own, open
  // in the folder's AI from now on; one already open comes to the front.
  const liveRef = useRef(live);
  liveRef.current = live;
  useEffect(() => {
    setConversationOpener((from, id = crypto.randomUUID(), docPath) => {
      // Kept per document (no folder): one of another document's joins
      // that document's tabs, shown once it comes to the front.
      const home = conversationScope(docPath ?? null, workspaceRoot) ?? scope;
      if (home && home !== scope) {
        setLiveConversation(home, id);
        setShown(true);
        return true;
      }
      if (!scope) return false;
      const open = tabsRef.current.find(
        (tab) => isConversationTab(tab) && conversationOf(tab) === id,
      );
      if (open) {
        tabs.setActiveTabId(open.id);
        return true;
      }
      asked.current = { id, beside: from ?? liveRef.current ?? DRAFT };
      setLiveConversation(scope, id);
      setShown(true);
      return true;
    });
    return () => setConversationOpener(null);
  }, [scope, workspaceRoot, tabs, tabsRef, setShown, asked]);

  // Textus AI's own button over an outside agent's conversation: one of
  // Textus AI's comes to the front, the agent's stays open beside it.
  useEffect(() => {
    const isAgents = (id: string) =>
      !!externalAgent(conversationFor(id, scope).snapshot().agent);
    setTextusAiOpener(() => {
      const id = live ?? DRAFT;
      if (!isAgents(id)) return false;
      const own =
        scope &&
        [...openConversations(scope)].reverse().find((open) => !isAgents(open));
      if (own) return openConversationTab(own);
      if (scope && id !== DRAFT) {
        const fresh = crypto.randomUUID();
        storeAgent(fresh, "");
        return openConversationTab(fresh);
      }
      // Not sent yet, or with nowhere to keep another: it changes hands.
      conversationFor(id, scope).setAgent("");
      const tab = tabsRef.current.find(
        (tab) => isConversationTab(tab) && conversationOf(tab) === id,
      );
      if (tab) tabs.setActiveTabId(tab.id);
      else setShown(true);
      return true;
    });
    return () => setTextusAiOpener(null);
  }, [scope, live, tabs, tabsRef, setShown]);

  // The AI button, while shown.
  useEffect(() => {
    const press = () => {
      const ai = tabsRef.current.filter(isConversationTab);
      const target =
        ai.find((tab) => conversationOf(tab) === (live ?? DRAFT)) ?? ai[0];
      if (!target) return setShown(false);
      // A phone shows one island, whose front is the tab in use.
      if (isPhoneLayout())
        return activeTabId === target.id
          ? setShown(false)
          : tabs.setActiveTabId(target.id);
      const pane = paneWithTab(windowLayout().root, target.id);
      if (pane?.front !== target.id) return tabs.setActiveTabId(target.id);
      const onlyAi = pane.tabs.every((id) =>
        tabsRef.current.some((tab) => tab.id === id && isConversationTab(tab)),
      );
      if (onlyAi) setShown(false);
    };
    return onAiPress(press);
  }, [tabs, tabsRef, live, activeTabId, setShown]);

  // Android's Back on a phone: from an AI tab it returns to the document
  // the AI was opened over. The conversation's tab stays open; the AI
  // button brings it back.
  useEffect(() => {
    if (!phone) return;
    return onBack(() => {
      const front = tabsRef.current.find((tab) => tab.id === activeTabId);
      if (!front || !isConversationTab(front)) return false;
      const doc = documentInFront();
      if (!doc || doc === activeTabId) return false;
      tabs.setActiveTabId(doc);
      return true;
    });
  }, [phone, tabs, tabsRef, activeTabId]);
}

/**
 * The AI's conversations as tabs (desktop): while the AI is shown, one tab
 * per conversation open in the folder (a draft's while none is), first in
 * an island of their own on the right, then wherever they are dragged.
 * Closing one closes its conversation; closing the last hides the AI. The
 * tab brought to the front makes its conversation the live one; each tab
 * draws its own (AiTab).
 * The AI button, pressed while shown, brings that tab to the front - or,
 * already there in an island of AI tabs only, hides the AI.
 */
export function useAiTabs({
  tabs,
  scope,
  workspaceRoot,
  shown,
  setShown,
}: {
  tabs: TabState;
  scope: string | null;
  workspaceRoot: string | null;
  shown: boolean;
  setShown: (shown: boolean) => void;
}): void {
  const { wanted, live } = useConversations(scope, shown);
  const had = useRef<ReadonlySet<string>>(new Set());
  // The window's first tabs: shown as it opens, the document stays in use.
  const opening = useRef(true);
  // A conversation a + asked for: its tab beside the asking one's, in front.
  const asked = useRef<{ id: string; beside: string } | null>(null);

  const { tabsRef, setTabs, updateTab, setActiveTabId } = tabs;
  // What the effects below follow besides: the AI tabs, which the ref
  // holds - not every render of the window.
  const aiKey = tabsRef.current
    .filter(isConversationTab)
    .map((tab) => `${tab.id}:${conversationOf(tab)}`)
    .join();

  // The tabs follow the conversations: one each, a closed one's gone, a
  // draft's tab becoming its conversation once sent.
  useEffect(() => {
    const current = tabsRef.current.filter(isConversationTab);
    const have = new Set(current.map(conversationOf));
    // A tab the user closed: its conversation closes (it stays in History).
    for (const id of had.current)
      if (!have.has(id) && wanted.includes(id) && scope && id !== DRAFT) {
        const next = closeConversation(scope, id);
        if (next) setLiveConversation(scope, next);
      }
    if (shown && had.current.size > 0 && current.length === 0) {
      had.current = new Set();
      setShown(false);
      return;
    }
    const missing = wanted.filter((id) => !have.has(id));
    const spare = current.filter(
      (tab) => !wanted.includes(conversationOf(tab)),
    );
    // A spare tab takes a missing conversation (the draft, once sent).
    missing.forEach((id, i) => {
      const tab = spare[i];
      if (tab)
        updateTab(tab.id, {
          view: { ...tab.view!, state: { conversation: id } },
        });
    });
    const gone = spare.slice(missing.length).map((tab) => tab.id);
    const made = missing.slice(spare.length).map((id): DocTab => ({
      ...makeBlankTab(),
      view: {
        plugin: "textus",
        view: "ai",
        kind: "page",
        state: { conversation: id },
      },
    }));
    const starting = opening.current;
    opening.current = false;
    // Each placed as it arrives: its place asked for before it is added.
    const ask = asked.current;
    const beside =
      ask && made.some((tab) => conversationOf(tab) === ask.id)
        ? current.find((tab) => conversationOf(tab) === ask.beside)
        : undefined;
    const kept = beside ?? current.find((tab) => !gone.includes(tab.id));
    const home = kept && paneWithTab(windowLayout().root, kept.id);
    if (made.length) {
      // Beside the AI's other tabs; the first in an island of its own at
      // the right of everything, not beside whichever island came last.
      // The tab in use stays in front where the AI opens beside it.
      // Several at once (the AI shown again with more than one
      // conversation open) share that island: the rest join the first.
      const first = made[0].id;
      for (const tab of made)
        placeOnArrival(tab.id, (now) => {
          const to =
            home ?? (tab.id === first ? null : paneWithTab(now.root, first));
          return to
            ? (moveTab(now, tab.id, to.id) ?? now)
            : (ifFits(splitOff(now, tab.id, null, "right")) ?? now);
        });
    }
    if (gone.length || made.length)
      setTabs((prev) => {
        const next = [...prev.filter((tab) => !gone.includes(tab.id)), ...made];
        // Hiding the AI must not leave a window with nothing open (the
        // store's own guard would put a blank document there): the start
        // page is what a window with no tab in use shows.
        return next.length ? next : [makeStartTab()];
      });
    // Opened with the button, the AI is what is in use; so is one a + made.
    const front = made.find((tab) => conversationOf(tab) === ask?.id);
    if (front) {
      asked.current = null;
      setActiveTabId(front.id);
    } else if (made.length && !home && !starting) {
      // Shown again: the one last in use, not the first opened.
      const last = made.find((tab) => conversationOf(tab) === live);
      setActiveTabId((last ?? made[0]).id);
    }
    had.current = new Set(wanted);
  }, [
    aiKey,
    wanted,
    live,
    shown,
    scope,
    tabsRef,
    setTabs,
    updateTab,
    setActiveTabId,
    setShown,
  ]);

  useAiTabFollows(tabs, scope, aiKey);

  useAiCommands({ tabs, scope, workspaceRoot, live, setShown, asked });
}
