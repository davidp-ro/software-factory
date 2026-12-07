import type { Chat, Effort } from "@sf/shared";
import { useNavigate, useParams } from "@tanstack/react-router";
import { Archive, Square } from "lucide-react";
import { Composer } from "../components/chat/composer";
import { ThreadView } from "../components/chat/thread-view";
import { ModelEffort } from "../components/model-effort";
import { EmptyState, StatusText } from "../components/ui/bits";
import { Button } from "../components/ui/button";
import { api } from "../lib/api";
import { formatDateTime } from "../lib/format";
import { toastError, useAction, useChat, useSettings } from "../lib/queries";

export function ChatPage() {
  const { chatId } = useParams({ from: "/w/$workspaceId/chat/$chatId" });
  const chat = useChat(chatId);
  if (!chat) return <EmptyState title="Chat not found">It may have been archived.</EmptyState>;
  return <ChatView key={chat.id} chat={chat} />;
}

function ChatView({ chat }: { chat: Chat }) {
  const send = (text: string) =>
    api.sendChatMessage(chat.id, text).catch((err) => {
      toastError(err);
      throw err;
    });
  return (
    <>
      <ChatHeader chat={chat} />
      <ThreadView thread={chat.thread} running={chat.agentRunning} activity={chat.activity} />
      <Composer onSend={send} placeholder="Ask a follow-up, or say what to start" />
    </>
  );
}

function ChatHeader({ chat }: { chat: Chat }) {
  const navigate = useNavigate();
  const defaults = useSettings().defaults.chat;
  const update = useAction((body: { model?: string; effort?: Effort }) => api.updateChat(chat.id, body));
  const stop = useAction(() => api.stopChat(chat.id));
  const archive = useAction(() => api.archiveChat(chat.id), "Chat archived");

  const onArchive = async () => {
    if (!(await archive.run())) return;
    void navigate({ to: "/w/$workspaceId/chat", params: { workspaceId: chat.workspaceId } });
  };

  return (
    <header className="flex h-12 shrink-0 items-center gap-3 border-b border-line px-5">
      <h1
        className="min-w-0 flex-1 truncate text-sm font-semibold"
        title={`Started ${formatDateTime(chat.createdAt)}`}
      >
        {chat.title}
      </h1>
      {chat.needsYou > 0 && <StatusText tone="andon" label="Needs you" />}
      <ModelEffort
        model={chat.model ?? defaults.model}
        effort={chat.effort ?? defaults.effort}
        defaults={defaults}
        onChange={(body) => void update.run(body)}
      />
      {chat.agentRunning && (
        <Button
          size="sm"
          variant="danger"
          onClick={() => void stop.run()}
          disabled={stop.pending}
          title="Stop"
        >
          <Square size={11} fill="currentColor" /> Stop
        </Button>
      )}
      <Button
        size="sm"
        variant="ghost"
        onClick={() => void onArchive()}
        disabled={archive.pending}
        title="Archive this chat"
      >
        <Archive size={13} />
      </Button>
    </header>
  );
}
