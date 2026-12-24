import type { Item } from "@sf/shared";
import { Link, Outlet, useNavigate, useParams } from "@tanstack/react-router";
import { Plus } from "lucide-react";
import { useCallback, useMemo, useState } from "react";
import { itemLine, LineMark } from "../components/line";
import { ItemMenu } from "../components/menus";
import { ListGroupLabel, ListPane } from "../components/pane";
import { EmptyState, Kbd, Lamp, ModeChip, NeedsYou } from "../components/ui/bits";
import { Button } from "../components/ui/button";
import { cx, lowerFirst, timeAgo } from "../lib/format";
import { useListKeys } from "../lib/keys";
import { LOOK } from "../lib/look";
import { useItems } from "../lib/queries";
import { ITEM_STATUS, itemTitle, MODE_LABEL } from "../lib/status";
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
        title="Implement"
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
      <section className="flex min-w-0 flex-1 flex-col la:bg-panel">
        <Outlet />
      </section>
      <NewItemDialog workspaceId={workspaceId} open={creating} onOpenChange={setCreating} />
    </div>
  );
}

/** The list row in the two looks being compared. */
export const ROW_LOOK =
  "la:ml-2 la:rounded-l-[3px] la:border-b-0 la:px-3 la:hover:bg-raised/70 lb:mx-2 lb:rounded-md lb:border-b-0 lb:px-3";

function ItemRow({ item, selected }: { item: Item; selected: boolean }) {
  const status = ITEM_STATUS[item.status];
  return (
    <ItemMenu item={item}>
      <Link
        to="/w/$workspaceId/implement/$itemId"
        params={{ workspaceId: item.workspaceId, itemId: item.id }}
        className={cx(
          "relative flex flex-col gap-1 border-b border-line/60 px-4 py-2.5 hover:bg-raised/60",
          ROW_LOOK,
          selected && "bg-raised la:bg-panel la:hover:bg-panel",
        )}
      >
        {LOOK !== "now" && <RowBody item={item} />}
        {LOOK === "now" && (
          <>
            {item.needsYou > 0 && <span className="absolute inset-y-0 left-0 w-[3px] bg-andon" />}
            <div className="flex items-center gap-2">
              {item.linearKey && <span className="font-mono text-xs text-muted">{item.linearKey}</span>}
              <ModeChip mode={item.mode} />
              <span className="ml-auto flex items-center gap-2">
                {item.pr && <span className="font-mono text-2xs text-faint">#{item.pr.number}</span>}
                <NeedsYou count={item.needsYou} />
              </span>
            </div>
            <div className={cx("line-clamp-2 text-sm leading-5", !item.title && "text-faint italic")}>
              {itemTitle(item)}
            </div>
            <div className="flex items-center gap-1.5 text-2xs text-muted">
              <Lamp tone={status.tone} />
              <span className="shrink-0">{status.label}</span>
              {item.activity && status.tone === "run" ? (
                <span className="min-w-0 truncate font-mono text-faint">{item.activity}</span>
              ) : (
                <span className="ml-auto shrink-0 text-faint">{timeAgo(item.updatedAt)}</span>
              )}
            </div>
          </>
        )}
      </Link>
    </ItemMenu>
  );
}

function RowBody({ item }: { item: Item }) {
  const status = ITEM_STATUS[item.status];
  const activity = item.activity && status.tone === "run" ? item.activity : null;
  const title = (
    <span className={cx("line-clamp-2 min-w-0 flex-1 text-sm leading-5", !item.title && "text-muted italic")}>
      {itemTitle(item)}
    </span>
  );
  if (LOOK === "quiet")
    return (
      <>
        <span className="flex items-start gap-2 font-medium">
          {title}
          <NeedsYou count={item.needsYou} />
        </span>
        <span className="flex items-center gap-2 text-2xs text-muted">
          <ModeChip mode={item.mode} />
          <span className="flex min-w-0 items-center gap-1.5">
            <Lamp tone={status.tone} />
            <span className="truncate">{status.label}</span>
          </span>
          <span className="ml-auto flex shrink-0 gap-2 text-faint">
            {item.linearKey && <span>{item.linearKey}</span>}
            {timeAgo(item.updatedAt)}
          </span>
        </span>
      </>
    );
  return (
    <>
      <span className="flex items-center gap-2 text-2xs text-muted">
        <span>{item.linearKey ?? "No ticket"}</span>
        {item.pr && <span>PR #{item.pr.number}</span>}
        <span className="ml-auto text-faint">{timeAgo(item.updatedAt)}</span>
      </span>
      <span className="flex items-start gap-2">
        {title}
        <NeedsYou count={item.needsYou} />
      </span>
      <span className="mt-0.5 flex items-center gap-2 text-2xs text-muted">
        <LineMark line={itemLine(item)} />
        <span className="min-w-0 truncate">
          {item.status === "done_merged"
            ? status.label
            : `${MODE_LABEL[item.mode]}, ${lowerFirst(status.label)}`}
        </span>
        {activity && <span className="min-w-0 flex-1 basis-0 truncate text-faint">{activity}</span>}
      </span>
    </>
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
