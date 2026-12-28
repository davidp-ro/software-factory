import {
  type Chat,
  type Item,
  itemLabel,
  type OpenBody,
  type ReviewPr,
  type ThreadId,
  type Workspace,
} from "@sf/shared";
import { useNavigate, useParams } from "@tanstack/react-router";
import {
  Archive,
  Code,
  Copy,
  ExternalLink,
  FolderOpen,
  MessageSquarePlus,
  Play,
  RotateCcw,
  Settings,
  Square,
  SquareTerminal,
  Trash2,
  UserCheck,
} from "lucide-react";
import { type ReactElement, useState } from "react";
import { toast } from "sonner";
import { api } from "../lib/api";
import { openExternal } from "../lib/external";
import { toastError, useAction } from "../lib/queries";
import { RUNNING_ITEM_STATUSES } from "../lib/status";
import { requestReview } from "./reviewers";
import { Button } from "./ui/button";
import { ContextMenu, copyText, type MenuEntry } from "./ui/context-menu";
import { Dialog } from "./ui/dialog";

export type OpenTarget = OpenBody["target"];

export function threadTarget(thread: ThreadId): OpenTarget {
  const at = thread.indexOf(":");
  return { kind: thread.slice(0, at) as OpenTarget["kind"], id: thread.slice(at + 1) };
}

/** Opens a target's folder, or a file in it, in another app. A PR checkout may take a moment to create. */
export function openIn(target: OpenTarget, app: OpenBody["app"], file?: string, line?: number) {
  const slow = setTimeout(() => toast.loading("Opening…", { id: "open" }), 400);
  void api
    .open({ target, app, file, line })
    .finally(() => {
      clearTimeout(slow);
      toast.dismiss("open");
    })
    .catch(toastError);
}

/** Open in VS Code / Finder / Ghostty. */
export function openEntries(target: OpenTarget, disabled = false): MenuEntry[] {
  return [
    {
      label: "Open in VS Code",
      icon: <Code size={13} />,
      onSelect: () => openIn(target, "vscode"),
      disabled,
    },
    {
      label: "Reveal in Finder",
      icon: <FolderOpen size={13} />,
      onSelect: () => openIn(target, "finder"),
      disabled,
    },
    {
      label: "Open in Ghostty",
      icon: <SquareTerminal size={13} />,
      onSelect: () => openIn(target, "terminal"),
      disabled,
    },
  ];
}

/** Open a file at a line in VS Code, or copy its path. */
export function fileEntries(
  target: OpenTarget,
  path: string | null | undefined,
  line?: number | null,
): MenuEntry[] {
  if (!path) return [];
  return [
    {
      label: line ? `Open in VS Code at line ${line}` : "Open in VS Code",
      icon: <Code size={13} />,
      onSelect: () => openIn(target, "vscode", path, line ?? undefined),
    },
    {
      label: "Reveal in Finder",
      icon: <FolderOpen size={13} />,
      onSelect: () => openIn(target, "finder", path),
    },
    copy("Copy path", path, "path"),
  ];
}

export function link(label: string, url: string): MenuEntry {
  return {
    label,
    icon: <ExternalLink size={13} />,
    onSelect: () => openExternal(url),
  };
}

export function copy(label: string, text: string | null | undefined, what: string): MenuEntry {
  return text ? { label, icon: <Copy size={13} />, onSelect: () => copyText(text, what) } : null;
}

const run = (p: Promise<unknown>) => void p.catch(toastError);

export function ItemMenu({ item, children }: { item: Item; children: ReactElement }) {
  const [archiving, setArchiving] = useState(false);
  const linear = item.linearUrl ?? item.prep?.url;
  const items: MenuEntry[] = [
    ...openEntries({ kind: "item", id: item.id }, !item.worktreePath),
    "-",
    linear && link("Open in Linear", linear),
    item.pr && link(`Open PR #${item.pr.number} on GitHub`, item.pr.url),
    "-",
    copy("Copy issue key", item.linearKey, "issue key"),
    copy("Copy branch name", item.branch, "branch name"),
    copy("Copy worktree path", item.worktreePath, "worktree path"),
    item.pr && copy("Copy PR link", item.pr.url, "PR link"),
    "-",
    ...(item.pr?.state === "OPEN"
      ? item.pr.reviewers
          .filter((r) => !r.requested)
          .map((r) => ({
            label: `Re-request review from @${r.login}`,
            icon: <UserCheck size={13} />,
            onSelect: () => requestReview(item.id, [r.login]),
          }))
      : []),
    "-",
    RUNNING_ITEM_STATUSES.includes(item.status) && {
      label: "Stop agent",
      icon: <Square size={11} fill="currentColor" />,
      onSelect: () => run(api.stopItem(item.id)),
    },
    { label: "Archive…", icon: <Archive size={13} />, onSelect: () => setArchiving(true), danger: true },
  ];
  return (
    <>
      <ContextMenu items={items}>{children}</ContextMenu>
      <ArchiveItemDialog item={item} open={archiving} onOpenChange={setArchiving} />
    </>
  );
}

const ENDED = ["posted", "failed", "interrupted", "cancelled"];

export function ReviewMenu({ pr, children }: { pr: ReviewPr; children: ReactElement }) {
  const [dismissing, setDismissing] = useState(false);
  const round = pr.latestRound;
  const items: MenuEntry[] = [
    ...openEntries({ kind: "review", id: pr.id }),
    "-",
    link(`Open #${pr.number} on GitHub`, pr.url),
    link("Open the diff on GitHub", `${pr.url}/files`),
    "-",
    copy("Copy PR link", pr.url, "PR link"),
    copy("Copy branch name", pr.headRef, "branch name"),
    "-",
    !round &&
      !pr.agentRunning && {
        label: "Start review",
        icon: <Play size={12} fill="currentColor" />,
        onSelect: () => run(api.startReview(pr.id)),
      },
    round &&
      ENDED.includes(round.status) &&
      !pr.agentRunning && {
        label: "Review the latest changes",
        icon: <RotateCcw size={13} />,
        onSelect: () => run(api.newRound(pr.id, { fresh: false })),
      },
    pr.agentRunning && {
      label: "Stop agent",
      icon: <Square size={11} fill="currentColor" />,
      onSelect: () => run(api.stopReview(pr.id)),
    },
    {
      label: "Remove from the list…",
      icon: <Trash2 size={13} />,
      onSelect: () => setDismissing(true),
      danger: true,
    },
  ];
  return (
    <>
      <ContextMenu items={items}>{children}</ContextMenu>
      <DismissReviewDialog pr={pr} open={dismissing} onOpenChange={setDismissing} />
    </>
  );
}

export function ChatMenu({ chat, children }: { chat: Chat; children: ReactElement }) {
  const archive = useArchiveChat(chat);
  const items: MenuEntry[] = [
    ...openEntries({ kind: "chat", id: chat.id }),
    "-",
    copy("Copy title", chat.title, "title"),
    "-",
    chat.agentRunning && {
      label: "Stop",
      icon: <Square size={11} fill="currentColor" />,
      onSelect: () => run(api.stopChat(chat.id)),
    },
    { label: "Archive", icon: <Archive size={13} />, onSelect: () => void archive.run(), danger: true },
  ];
  return <ContextMenu items={items}>{children}</ContextMenu>;
}

export function WorkspaceMenu({ ws, children }: { ws: Workspace; children: ReactElement }) {
  const navigate = useNavigate();
  const repo = `https://github.com/${ws.ghOwner}/${ws.ghRepo}`;
  const items: MenuEntry[] = [
    ...openEntries({ kind: "workspace", id: ws.id }),
    "-",
    link("Open on GitHub", repo),
    link("Open pull requests on GitHub", `${repo}/pulls`),
    "-",
    copy("Copy repo path", ws.repoPath, "repo path"),
    "-",
    {
      label: "New chat",
      icon: <MessageSquarePlus size={13} />,
      onSelect: () => void navigate({ to: "/w/$workspaceId/chat", params: { workspaceId: ws.id } }),
    },
    {
      label: "Settings",
      icon: <Settings size={13} />,
      onSelect: () => void navigate({ to: "/settings" }),
    },
  ];
  return <ContextMenu items={items}>{children}</ContextMenu>;
}

/** Archives a chat, leaving its page if it's the one open. */
export function useArchiveChat(chat: Chat) {
  const navigate = useNavigate();
  const params = useParams({ strict: false });
  const archive = useAction(() => api.archiveChat(chat.id), "Chat archived");
  return {
    pending: archive.pending,
    run: async () => {
      if (!(await archive.run())) return;
      if (params.chatId === chat.id)
        void navigate({ to: "/w/$workspaceId/chat", params: { workspaceId: chat.workspaceId } });
    },
  };
}

export function ArchiveItemDialog({
  item,
  open,
  onOpenChange,
}: {
  item: Item;
  open: boolean;
  onOpenChange: (o: boolean) => void;
}) {
  const navigate = useNavigate();
  const params = useParams({ strict: false });
  const archive = useAction(() => api.archiveItem(item.id), `Archived ${itemLabel(item)}`);
  const submit = async () => {
    if (!(await archive.run())) return;
    onOpenChange(false);
    if (params.itemId === item.id)
      void navigate({ to: "/w/$workspaceId/implement", params: { workspaceId: item.workspaceId } });
  };
  return (
    <Dialog
      open={open}
      onOpenChange={onOpenChange}
      title={`Archive ${item.linearKey ?? "this item"}?`}
      description="Stops any running agent and hides the item. The branch and PR stay on GitHub."
      onSubmit={() => void submit()}
      footer={
        <>
          <Button variant="ghost" onClick={() => onOpenChange(false)}>
            Cancel
          </Button>
          <Button type="submit" variant="primary" disabled={archive.pending}>
            Archive
          </Button>
        </>
      }
    >
      <p className="text-xs text-muted">{item.title}</p>
    </Dialog>
  );
}

export function DismissReviewDialog({
  pr,
  open,
  onOpenChange,
}: {
  pr: ReviewPr;
  open: boolean;
  onOpenChange: (o: boolean) => void;
}) {
  const navigate = useNavigate();
  const params = useParams({ strict: false });
  const dismiss = useAction(() => api.dismissReview(pr.id), `Removed #${pr.number}`);
  const submit = async () => {
    if (!(await dismiss.run())) return;
    onOpenChange(false);
    if (params.prId === pr.id)
      void navigate({ to: "/w/$workspaceId/review", params: { workspaceId: pr.workspaceId } });
  };
  return (
    <Dialog
      open={open}
      onOpenChange={onOpenChange}
      title={`Remove #${pr.number} from the list?`}
      description="Stops any running review agent. A new review request brings it back."
      onSubmit={() => void submit()}
      footer={
        <>
          <Button variant="ghost" onClick={() => onOpenChange(false)}>
            Cancel
          </Button>
          <Button type="submit" variant="primary" disabled={dismiss.pending}>
            Remove
          </Button>
        </>
      }
    >
      <p className="text-xs text-muted">{pr.title}</p>
    </Dialog>
  );
}
