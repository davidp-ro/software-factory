import type { Chat } from "@sf/shared";
import { Link, Outlet, useNavigate, useParams } from "@tanstack/react-router";
import { Plus } from "lucide-react";
import { useCallback, useEffect, useMemo } from "react";
import { Composer } from "../components/chat/composer";
import { ChatMenu } from "../components/menus";
import { ListPane, PageHeader } from "../components/pane";
import { EmptyState, Kbd, Lamp, NeedsYou } from "../components/ui/bits";
import { Button } from "../components/ui/button";
import { api } from "../lib/api";
import { upsertChat } from "../lib/cache";
import { cx, timeAgo } from "../lib/format";
import { useListKeys } from "../lib/keys";
import { toastError, useChats, useWorkspace } from "../lib/queries";

export function ChatLayout() {
  const { workspaceId } = useParams({ from: "/w/$workspaceId/chat" });
  const all = useChats();
  const chats = useMemo(
    () =>
      all
        .filter((c) => c.workspaceId === workspaceId)
        .sort((a, b) => b.needsYou - a.needsYou || b.updatedAt.localeCompare(a.updatedAt)),
    [all, workspaceId],
  );
  const { chatId } = useParams({ strict: false });
  const navigate = useNavigate();

  const ids = useMemo(() => chats.map((c) => c.id), [chats]);
  const select = useCallback(
    (id: string) =>
      void navigate({ to: "/w/$workspaceId/chat/$chatId", params: { workspaceId, chatId: id } }),
    [navigate, workspaceId],
  );
  const create = useCallback(
    () => void navigate({ to: "/w/$workspaceId/chat", params: { workspaceId } }),
    [navigate, workspaceId],
  );
  useListKeys(ids, chatId, select, create);

  return (
    <div className="flex min-h-0 flex-1">
      <ListPane
        title="Chat"
        action={
          <Button size="xs" onClick={create} title="New chat (n)">
            <Plus size={13} /> New chat
          </Button>
        }
      >
        {chats.length === 0 ? (
          <EmptyState title="No conversations yet">
            Ask about the code or its Linear issues, or tell it what to work on or review.
          </EmptyState>
        ) : (
          chats.map((c) => <ChatRow key={c.id} chat={c} selected={c.id === chatId} />)
        )}
      </ListPane>
      <section className="flex min-w-0 flex-1 flex-col">
        <Outlet />
      </section>
    </div>
  );
}

function ChatRow({ chat, selected }: { chat: Chat; selected: boolean }) {
  return (
    <ChatMenu chat={chat}>
      <Link
        to="/w/$workspaceId/chat/$chatId"
        params={{ workspaceId: chat.workspaceId, chatId: chat.id }}
        className={cx(
          "relative flex flex-col gap-1 border-b border-line/60 px-4 py-2.5 hover:bg-raised/60",
          selected && "bg-raised",
        )}
      >
        {chat.needsYou > 0 && <span className="absolute inset-y-0 left-0 w-[3px] bg-andon" />}
        <div className="flex items-start gap-2">
          <span className="line-clamp-2 min-w-0 flex-1 text-sm leading-5">{chat.title}</span>
          <NeedsYou count={chat.needsYou} />
        </div>
        <div className="flex items-center gap-1.5 text-2xs text-muted">
          {chat.agentRunning ? (
            <>
              <Lamp tone="run" />
              <span className="min-w-0 truncate font-mono text-faint">{chat.activity ?? "Working"}</span>
            </>
          ) : (
            <span className="ml-auto shrink-0 text-faint">{timeAgo(chat.updatedAt)}</span>
          )}
        </div>
      </Link>
    </ChatMenu>
  );
}

/** A blank conversation: the first message creates the chat. */
export function ChatEmpty() {
  const { workspaceId } = useParams({ from: "/w/$workspaceId/chat" });
  const ws = useWorkspace(workspaceId);
  const navigate = useNavigate();

  useEffect(() => {
    document.querySelector<HTMLTextAreaElement>("[data-composer]")?.focus();
  }, []);

  const send = async (text: string) => {
    try {
      const chat = await api.createChat({ workspaceId, text });
      upsertChat(chat);
      void navigate({ to: "/w/$workspaceId/chat/$chatId", params: { workspaceId, chatId: chat.id } });
    } catch (err) {
      toastError(err);
      throw err;
    }
  };

  return (
    <>
      <PageHeader title="New chat" />
      <div className="min-h-0 flex-1">
        <EmptyState title={`Ask about ${ws?.name ?? "this workspace"}`}>
          It can read the code and Linear, check on the factory's work, and start things for you, like{" "}
          <span className="font-mono text-fg">work on ENG-123</span> or{" "}
          <span className="font-mono text-fg">review 412 and 415</span>. Press <Kbd>j</Kbd> / <Kbd>k</Kbd> to
          move through earlier chats.
        </EmptyState>
      </div>
      <Composer onSend={send} placeholder={`Ask about ${ws?.name ?? "the code"}, or say what to start`} />
    </>
  );
}
