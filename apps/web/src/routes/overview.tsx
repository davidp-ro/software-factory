import type { Health, UsageWindow } from "@sf/shared";
import { Link } from "@tanstack/react-router";
import { MessageSquare, RefreshCw } from "lucide-react";
import { useMemo } from "react";
import { itemLine, LineMark, reviewLine } from "../components/line";
import { ChatMenu, ItemMenu, ReviewMenu } from "../components/menus";
import { PageHeader } from "../components/pane";
import { EmptyState, Lamp, NeedsYou } from "../components/ui/bits";
import { Button } from "../components/ui/button";
import { UsageBar } from "../components/usage";
import { api } from "../lib/api";
import { cx, formatDateTime, timeAgo, timeUntil } from "../lib/format";
import { changedAt, type Entry, overview } from "../lib/overview";
import { useAction, useChats, useHealth, useItems, useReviews, useWorkspaces } from "../lib/queries";
import { ITEM_STATUS, itemState, itemTitle, reviewState, type Tone } from "../lib/status";

export function OverviewPage() {
  const workspaces = useWorkspaces();
  const items = useItems();
  const reviews = useReviews();
  const chats = useChats();
  const groups = useMemo(() => overview(items, reviews, chats), [items, reviews, chats]);
  const poll = useAction(() => api.pollNow(), "Checking GitHub and Linear now");
  // Rows name their workspace only when there is more than one
  const wsName = (id: string) =>
    workspaces.length > 1 ? workspaces.find((w) => w.id === id)?.name : undefined;

  return (
    <>
      <PageHeader title="Overview">
        <Button size="xs" variant="ghost" onClick={() => void poll.run()} disabled={poll.pending}>
          <RefreshCw size={12} /> Check now
        </Button>
      </PageHeader>
      <div className="min-h-0 flex-1 overflow-y-auto">
        <div className="mx-auto grid max-w-[1280px] grid-cols-1 gap-8 px-5 pt-2 pb-6 lg:grid-cols-[minmax(0,1fr)_300px]">
          <div className="flex min-w-0 flex-col gap-7">
            {groups.length === 0 && (
              <div className="rounded-md bg-panel px-4 py-10">
                <EmptyState title="Nothing going on">
                  Start an item from a workspace's Work list, or a review from its Review list.
                </EmptyState>
              </div>
            )}
            {groups.map((g) => (
              <section key={g.key}>
                <h2 className="mb-2 flex min-h-6 items-center gap-2 text-sm font-semibold">
                  {g.title}
                  <span className="font-normal text-muted tabular-nums">{g.entries.length}</span>
                </h2>
                <div className="overflow-hidden rounded-md bg-panel">
                  {g.key === "waiting" && <div className="hazard h-1.5" />}
                  <div className="divide-y divide-line/70">
                    {g.entries.map((e) => (
                      <EntryRow key={entryId(e)} entry={e} wsName={wsName} />
                    ))}
                  </div>
                </div>
              </section>
            ))}
          </div>
          <HealthColumn />
        </div>
      </div>
    </>
  );
}

const entryId = (e: Entry) => (e.kind === "item" ? e.item.id : e.kind === "review" ? e.pr.id : e.chat.id);

const ROW = "grid grid-cols-[72px_minmax(0,1fr)_auto] items-center gap-x-4 px-4 py-2.5 hover:bg-raised/70";

function EntryRow({ entry, wsName }: { entry: Entry; wsName: (id: string) => string | undefined }) {
  if (entry.kind === "review") {
    const { pr } = entry;
    return (
      <ReviewMenu pr={pr}>
        <Link
          to="/w/$workspaceId/review/$prId"
          params={{ workspaceId: pr.workspaceId, prId: pr.id }}
          className={ROW}
        >
          <LineMark line={reviewLine(pr)} />
          <RowText
            title={pr.title}
            state={reviewState(pr)}
            detail={
              pr.reviewDecision === "CHANGES_REQUESTED" ? "changes requested" : pr.author && `by ${pr.author}`
            }
          />
          <RowMeta
            facts={[wsName(pr.workspaceId), `PR #${pr.number}`]}
            at={changedAt(entry)}
            needsYou={pr.needsYou}
          />
        </Link>
      </ReviewMenu>
    );
  }
  if (entry.kind === "chat") {
    const { chat } = entry;
    return (
      <ChatMenu chat={chat}>
        <Link
          to="/w/$workspaceId/chat/$chatId"
          params={{ workspaceId: chat.workspaceId, chatId: chat.id }}
          className={ROW}
        >
          <MessageSquare size={14} className="text-muted" />
          <RowText
            title={chat.title}
            state={chat.needsYou > 0 ? "Chat, waiting for you" : "Chat, running"}
            detail={chat.activity}
          />
          <RowMeta facts={[wsName(chat.workspaceId)]} at={chat.updatedAt} needsYou={chat.needsYou} />
        </Link>
      </ChatMenu>
    );
  }
  const { item } = entry;
  return (
    <ItemMenu item={item}>
      <Link
        to="/w/$workspaceId/implement/$itemId"
        params={{ workspaceId: item.workspaceId, itemId: item.id }}
        className={ROW}
      >
        <LineMark line={itemLine(item)} />
        <RowText
          title={itemTitle(item)}
          state={itemState(item)}
          detail={ITEM_STATUS[item.status].tone === "run" ? item.activity : item.statusReason}
        />
        <RowMeta
          facts={[wsName(item.workspaceId), item.linearKey, item.pr && `PR #${item.pr.number}`]}
          at={item.updatedAt}
          needsYou={item.needsYou}
        />
      </Link>
    </ItemMenu>
  );
}

function RowText({ title, state, detail }: { title: string; state: string; detail?: string | null }) {
  return (
    <span className="min-w-0">
      <span className="block truncate text-sm">{title}</span>
      <span className="flex min-w-0 gap-2 text-2xs">
        <span className="shrink-0 text-muted">{state}</span>
        {detail && <span className="min-w-0 truncate text-faint">{detail}</span>}
      </span>
    </span>
  );
}

function RowMeta({
  facts,
  at,
  needsYou,
}: {
  facts: (string | null | undefined)[];
  at: string;
  needsYou: number;
}) {
  return (
    <span className="flex items-center gap-3 text-2xs text-muted">
      {facts.filter(Boolean).map((f) => (
        <span key={f} className="max-w-28 truncate">
          {f}
        </span>
      ))}
      <span className="min-w-[4.5em] text-right whitespace-nowrap text-faint">{timeAgo(at)}</span>
      <NeedsYou count={needsYou} />
    </span>
  );
}

function HealthColumn() {
  const health = useHealth();
  const refresh = useAction(() => api.refreshHealth());
  const { usage } = health;
  return (
    <aside className="flex flex-col gap-7">
      <section>
        <div className="mb-2 flex items-center gap-2">
          <h2 className="text-sm font-semibold">Plan usage</h2>
          {usage.subscription && <span className="text-xs text-faint">{usage.subscription}</span>}
          <Button
            size="xs"
            variant="ghost"
            className="ml-auto"
            onClick={() => void refresh.run()}
            disabled={refresh.pending}
            title="Refresh usage and sign-in status"
          >
            <RefreshCw size={12} className={cx(refresh.pending && "animate-spin")} />
          </Button>
        </div>
        <div className="flex flex-col gap-3.5 rounded-md bg-panel p-4">
          <RateLimit rateLimit={health.rateLimit} windows={usage.windows} />
          {usage.windows.map((w) => (
            <UsageBar key={w.key} window={w} />
          ))}
          {usage.windows.length === 0 && !usage.error && (
            <span className="text-xs text-faint">No usage data yet.</span>
          )}
          {usage.error && <span className="text-xs text-err">{usage.error}</span>}
          {usage.fetchedAt && <span className="text-2xs text-faint">Updated {timeAgo(usage.fetchedAt)}</span>}
        </div>
      </section>
      <section>
        <h2 className="mb-2 flex min-h-6 items-center text-sm font-semibold">Health</h2>
        <dl className="flex flex-col divide-y divide-line/70 rounded-md bg-panel text-xs">
          <SignIn signIn={health.signIn} />
          <HealthRow
            tone={health.gh.ok ? "ok" : "err"}
            label="GitHub CLI"
            value={health.gh.ok ? `Signed in as ${health.gh.login}` : (health.gh.error ?? "Not signed in")}
          />
          <HealthRow
            tone={health.agents.running > 0 ? "run" : "idle"}
            label="Agents"
            value={`${health.agents.running} of ${health.agents.maxConcurrent} running, ${health.agents.queued} queued, ${health.agents.live} live sessions`}
          />
        </dl>
      </section>
    </aside>
  );
}

function RateLimit({ rateLimit, windows }: { rateLimit: Health["rateLimit"]; windows: UsageWindow[] }) {
  if (rateLimit.status === "allowed") return null;
  const rejected = rateLimit.status === "rejected";
  const window = windows.find((w) => w.key === rateLimit.window)?.label ?? rateLimit.window;
  return (
    <div
      className={cx(
        "rounded border px-2.5 py-1.5 text-xs",
        rejected ? "border-err/30 bg-err-tint text-err" : "border-warn/30 bg-warn-tint text-warn",
      )}
    >
      {rejected ? "Usage limit reached" : "Close to the usage limit"}
      {window && ` (${window})`}
      {rateLimit.resetsAt && `, resets ${timeUntil(rateLimit.resetsAt)}`}
    </div>
  );
}

const DAY = 24 * 60 * 60 * 1000;

function SignIn({ signIn }: { signIn: Health["signIn"] }) {
  if (signIn.error) return <HealthRow tone="err" label="Claude sign-in" value={signIn.error} />;
  const ends = signIn.endsEarliest ?? signIn.endsAt;
  const left = ends ? Date.parse(ends) - Date.now() : null;
  const tone: Tone = left === null ? "idle" : left < 2 * DAY ? "err" : left < 7 * DAY ? "warn" : "ok";
  const value = ends ? `Expires ${timeUntil(ends)} (${formatDateTime(ends)})` : "No expiry reported";
  return <HealthRow tone={tone} label="Claude sign-in" value={value} hint={signIn.method ?? undefined} />;
}

function HealthRow({
  tone,
  label,
  value,
  hint,
}: {
  tone: Tone;
  label: string;
  value: string;
  hint?: string;
}) {
  return (
    <div className="flex items-start gap-2.5 px-4 py-2.5">
      <Lamp tone={tone} className="mt-1.5" />
      <div className="min-w-0">
        <dt className="font-medium">
          {label}
          {hint && <span className="ml-1.5 font-normal text-faint">{hint}</span>}
        </dt>
        <dd className="text-muted">{value}</dd>
      </div>
    </div>
  );
}
