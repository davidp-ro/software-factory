import { Navigate, Outlet, useParams } from "@tanstack/react-router";
import { EmptyState } from "../components/ui/bits";
import { useChats, useItems, useReviews, useWorkspace, useWorkspaces } from "../lib/queries";

/** Workspace pages render only while the workspace exists; a deleted one falls back to Overview. */
export function WorkspaceGate() {
  const { workspaceId } = useParams({ from: "/w/$workspaceId" });
  const ws = useWorkspace(workspaceId);
  if (!ws) return <Navigate to="/overview" replace />;
  return <Outlet />;
}

export function SectionRedirect({ section }: { section: "implement" | "review" }) {
  const first = useWorkspaces()[0];
  if (!first) return <Navigate to="/settings" replace />;
  return section === "implement" ? (
    <Navigate to="/w/$workspaceId/implement" params={{ workspaceId: first.id }} replace />
  ) : (
    <Navigate to="/w/$workspaceId/review" params={{ workspaceId: first.id }} replace />
  );
}

function Missing({ what }: { what: string }) {
  return <EmptyState title={`${what} not found`}>It may have been archived or removed.</EmptyState>;
}

export function ItemRedirect() {
  const { itemId } = useParams({ from: "/implement/$itemId" });
  const item = useItems().find((i) => i.id === itemId);
  if (!item) return <Missing what="Item" />;
  return (
    <Navigate
      to="/w/$workspaceId/implement/$itemId"
      params={{ workspaceId: item.workspaceId, itemId }}
      replace
    />
  );
}

export function ReviewRedirect() {
  const { prId } = useParams({ from: "/review/$prId" });
  const pr = useReviews().find((r) => r.id === prId);
  if (!pr) return <Missing what="Pull request" />;
  return (
    <Navigate to="/w/$workspaceId/review/$prId" params={{ workspaceId: pr.workspaceId, prId }} replace />
  );
}

export function ChatRedirect() {
  const { chatId } = useParams({ from: "/chat/$chatId" });
  const chat = useChats().find((c) => c.id === chatId);
  if (!chat) return <Missing what="Chat" />;
  return (
    <Navigate to="/w/$workspaceId/chat/$chatId" params={{ workspaceId: chat.workspaceId, chatId }} replace />
  );
}
