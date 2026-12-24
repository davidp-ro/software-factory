import type { Item } from "@sf/shared";
import { Link, Outlet, useNavigate, useParams } from "@tanstack/react-router";
import { Plus } from "lucide-react";
import { useCallback, useMemo, useState } from "react";
import { itemLine, LineMark } from "../components/line";
import { ItemMenu } from "../components/menus";
import { ListGroupLabel, ListPane, listRow } from "../components/pane";
import { EmptyState, Kbd, NeedsYou } from "../components/ui/bits";
import { Button } from "../components/ui/button";
import { cx, timeAgo } from "../lib/format";
import { useListKeys } from "../lib/keys";
import { useItems } from "../lib/queries";
import { ITEM_STATUS, itemState, itemTitle } from "../lib/status";
import { NewItemDialog } from "./new-item-dialog";

const DONE: Item["status"][] = ["done_merged", "closed_unmerged"];

function sortItems(items: Item[]): Item[] {
  return items.slice().sort((a, b) => b.needsYou - a.needsYou || b.updatedAt.localeCompare(a.updatedAt));
}

export function ImplementLayout() {
  const { workspaceId } = useParams({ from: "/w/$workspaceId/implement" });
  const allItems = useItems();
  const items = useMemo(() => allItems.filter((i) => i.workspaceId === workspaceId), [allItems, workspaceId]);
  const { itemId } = useParams({ strict: false });
  const navigate = useNavigate();
  const [creating, setCreating] = useState(false);

  const { active, done } = useMemo(() => {
    const visible = items.filter((i) => !i.archivedAt);
    return {
      active: sortItems(visible.filter((i) => !DONE.includes(i.status))),
      done: sortItems(visible.filter((i) => DONE.includes(i.status))),
    };
  }, [items]);
  const ids = useMemo(() => [...active, ...done].map((i) => i.id), [active, done]);
  const select = useCallback(
    (id: string) =>
      void navigate({ to: "/w/$workspaceId/implement/$itemId", params: { workspaceId, itemId: id } }),
    [navigate, workspaceId],
  );
  const create = useCallback(() => setCreating(true), []);
  useListKeys(ids, itemId, select, create);

  return (
    <div className="flex min-h-0 flex-1">
      <ListPane
        title="Work"
        action={
          <Button size="xs" onClick={create} title="New item (n)">
            <Plus size={13} /> New item
          </Button>
        }
      >
        {active.length === 0 && done.length === 0 ? (
          <EmptyState title="No work in progress">
            Start one from a Linear issue, or describe what you want looked into or built. Each item gets its
            own worktree.
          </EmptyState>
        ) : (
          <>
            {active.map((i) => (
              <ItemRow key={i.id} item={i} selected={i.id === itemId} />
            ))}
            {done.length > 0 && <ListGroupLabel>Finished</ListGroupLabel>}
            {done.map((i) => (
              <ItemRow key={i.id} item={i} selected={i.id === itemId} />
            ))}
          </>
        )}
      </ListPane>
      <section className="flex min-w-0 flex-1 flex-col bg-panel">
        <Outlet />
      </section>
      <NewItemDialog key={workspaceId} workspaceId={workspaceId} open={creating} onOpenChange={setCreating} />
    </div>
  );
}

function ItemRow({ item, selected }: { item: Item; selected: boolean }) {
  const status = ITEM_STATUS[item.status];
  const activity = status.tone === "run" ? item.activity : null;
  return (
    <ItemMenu item={item}>
      <Link
        to="/w/$workspaceId/implement/$itemId"
        params={{ workspaceId: item.workspaceId, itemId: item.id }}
        className={listRow(selected)}
      >
        <span className="flex items-center gap-2 text-2xs text-muted">
          <span>{item.linearKey ?? "No ticket"}</span>
          {item.pr && <span>PR #{item.pr.number}</span>}
          <span className="ml-auto text-faint">{timeAgo(item.updatedAt)}</span>
        </span>
        <span className="flex items-start gap-2">
          <span
            className={cx(
              "line-clamp-2 min-w-0 flex-1 text-sm leading-5",
              !item.title && "text-muted italic",
            )}
          >
            {itemTitle(item)}
          </span>
          <NeedsYou count={item.needsYou} />
        </span>
        <span className="mt-0.5 flex items-center gap-2 text-2xs text-muted">
          <LineMark line={itemLine(item)} />
          <span className="min-w-0 truncate">{itemState(item)}</span>
          {activity && <span className="min-w-0 flex-1 basis-0 truncate text-faint">{activity}</span>}
        </span>
      </Link>
    </ItemMenu>
  );
}

export function ImplementEmpty() {
  return (
    <EmptyState title="Pick an item">
      Select an item on the left, or press <Kbd>n</Kbd> to start a new one. Use <Kbd>j</Kbd> and <Kbd>k</Kbd>{" "}
      to move through the list.
    </EmptyState>
  );
}
