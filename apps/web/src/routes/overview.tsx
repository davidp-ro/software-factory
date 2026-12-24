import { type Health, type Item, MODES, type Mode, type ReviewPr, type UsageWindow } from "@sf/shared";
import { Link } from "@tanstack/react-router";
import { RefreshCw } from "lucide-react";
import type { ReactNode } from "react";
import { ItemMenu, ReviewMenu } from "../components/menus";
import { PageHeader } from "../components/pane";
import { Lamp, NeedsYou } from "../components/ui/bits";
import { Button } from "../components/ui/button";
import { UsageBar } from "../components/usage";
import { api } from "../lib/api";
import { cx, formatDateTime, timeAgo, timeUntil } from "../lib/format";
import { useAction, useHealth, useItems, useReviews, useWorkspaces } from "../lib/queries";
import { ITEM_STATUS, itemTitle, MODE_LABEL, REVIEW_STATUS, type Tone } from "../lib/status";

const FINISHED: Item["status"][] = ["done_merged", "closed_unmerged"];

/** Reviews you have started that are still going: open and not yet approved by anyone. */
function inProgress(r: ReviewPr) {
  return r.latestRound !== null && r.state === "OPEN" && r.reviewDecision !== "APPROVED";
}

export function OverviewPage() {
  const items = useItems();
  const reviews = useReviews();
  const workspaces = useWorkspaces();
  const poll = useAction(() => api.pollNow(), "Checking GitHub and Linear now");
  // Rows name their workspace only when there is more than one
  const wsName = (id: string) =>
    workspaces.length > 1 ? workspaces.find((w) => w.id === id)?.name : undefined;
  const active = items.filter((i) => !i.archivedAt && !FINISHED.includes(i.status));
  const started = reviews
    .filter(inProgress)
    .sort(
      (a, b) =>
        b.needsYou - a.needsYou ||
        Number(b.agentRunning) - Number(a.agentRunning) ||
        (b.updatedAtGh ?? b.createdAt).localeCompare(a.updatedAtGh ?? a.createdAt),
    );

  return (
    <>
      <PageHeader title="Overview">
        <Button size="xs" variant="ghost" onClick={() => void poll.run()} disabled={poll.pending}>
          <RefreshCw size={12} /> Check now
        </Button>
      </PageHeader>
      <div className="min-h-0 flex-1 overflow-y-auto">
        <div className="mx-auto grid max-w-[1280px] grid-cols-1 gap-6 p-5 lg:grid-cols-[minmax(0,1fr)_320px]">
          <div className="flex min-w-0 flex-col gap-6">
            {MODES.map((mode) => (
              <ModeLane
                key={mode}
                mode={mode}
                items={active.filter((i) => i.mode === mode)}
                wsName={wsName}
              />
            ))}
            <Section title="Reviews in progress" count={started.length}>
              {started.length === 0 ? (
                <Empty>No reviews in progress. Start one from a workspace's Review list.</Empty>
              ) : (
                started.map((r) => <ReviewLine key={r.id} pr={r} workspace={wsName(r.workspaceId)} />)
              )}
            </Section>
          </div>
          <HealthColumn />
        </div>
      </div>
    </>
  );
}

function Section({ title, count, children }: { title: string; count?: number; children: ReactNode }) {
  return (
    <section>
      <div className="mb-2 flex items-baseline gap-2">
        <h2 className="text-sm font-semibold">{title}</h2>
        {count !== undefined && <span className="font-mono text-xs text-faint">{count}</span>}
      </div>
      <div className="overflow-hidden rounded-md border border-line bg-panel">{children}</div>
    </section>
  );
}

function Empty({ children }: { children: ReactNode }) {
  return <div className="px-3 py-3 text-xs text-faint">{children}</div>;
}

const LANE_EMPTY: Record<Mode, string> = {
  discuss: "Nothing being discussed.",
  planning: "Nothing being planned.",
  implement: "Nothing being implemented.",
  refinement: "No PRs being refined.",
};

function ModeLane({
  mode,
  items,
  wsName,
}: {
  mode: Mode;
  items: Item[];
  wsName: (id: string) => string | undefined;
}) {
  const sorted = items
    .slice()
    .sort((a, b) => b.needsYou - a.needsYou || b.updatedAt.localeCompare(a.updatedAt));
  return (
    <Section title={MODE_LABEL[mode]} count={items.length}>
      {sorted.length === 0 ? (
        <Empty>{LANE_EMPTY[mode]}</Empty>
      ) : (
        sorted.map((i) => <ItemLine key={i.id} item={i} workspace={wsName(i.workspaceId)} />)
      )}
    </Section>
  );
}

function Rail({ on }: { on: boolean }) {
  return on ? <span className="absolute inset-y-0 left-0 w-[3px] bg-andon" /> : null;
}

function WorkspaceTag({ name }: { name: string | undefined }) {
  return name ? <span className="max-w-28 shrink-0 truncate text-faint">{name}</span> : null;
}

function ItemLine({ item, workspace }: { item: Item; workspace?: string }) {
  const status = ITEM_STATUS[item.status];
  const detail = status.tone === "run" ? item.activity : item.statusReason;
  return (
    <ItemMenu item={item}>
      <Link
        to="/w/$workspaceId/implement/$itemId"
        params={{ workspaceId: item.workspaceId, itemId: item.id }}
        className="relative grid grid-cols-[72px_minmax(0,1fr)_auto] items-center gap-x-3 border-b border-line/60 px-3 py-2 last:border-b-0 hover:bg-raised/60"
      >
        <Rail on={item.needsYou > 0} />
        {item.linearKey ? (
          <span className="font-mono text-xs text-muted">{item.linearKey}</span>
        ) : (
          <span className="text-2xs text-faint">No ticket</span>
        )}
        <span className="min-w-0">
          <span className="block truncate text-sm">{itemTitle(item)}</span>
          <span className="flex min-w-0 items-center gap-1.5 text-2xs">
            <Lamp tone={status.tone} />
            <span className={cx("shrink-0", toneText(status.tone))}>{status.label}</span>
            {detail && <span className="min-w-0 truncate font-mono text-faint">{detail}</span>}
          </span>
        </span>
        <span className="flex items-center gap-2 text-2xs text-faint">
          <WorkspaceTag name={workspace} />
          {item.pr && <span className="font-mono">#{item.pr.number}</span>}
          <span className="w-16 text-right whitespace-nowrap">{timeAgo(item.updatedAt)}</span>
          <span className="flex w-5 justify-end">
            <NeedsYou count={item.needsYou} />
          </span>
        </span>
      </Link>
    </ItemMenu>
  );
}

function toneText(tone: Tone): string {
  return tone === "err"
    ? "text-err"
    : tone === "warn"
      ? "text-warn"
      : tone === "andon"
        ? "text-andon"
        : "text-muted";
}

function ReviewLine({ pr, workspace }: { pr: ReviewPr; workspace?: string }) {
  const round = pr.latestRound;
  const status = round ? REVIEW_STATUS[round.status] : null;
  const tone: Tone = pr.agentRunning ? "run" : (status?.tone ?? "idle");
  return (
    <ReviewMenu pr={pr}>
      <Link
        to="/w/$workspaceId/review/$prId"
        params={{ workspaceId: pr.workspaceId, prId: pr.id }}
        className="relative grid grid-cols-[72px_minmax(0,1fr)_auto] items-center gap-x-3 border-b border-line/60 px-3 py-2 last:border-b-0 hover:bg-raised/60"
      >
        <Rail on={pr.needsYou > 0} />
        <span className="font-mono text-xs text-muted">#{pr.number}</span>
        <span className="min-w-0">
          <span className="block truncate text-sm">{pr.title}</span>
          <span className="flex items-center gap-1.5 text-2xs">
            <Lamp tone={tone} />
            <span className={toneText(tone)}>
              {pr.agentRunning ? "Agent working" : status ? status.label : "Not reviewed yet"}
            </span>
            {pr.author && <span className="text-faint">by {pr.author}</span>}
          </span>
        </span>
        <span className="flex items-center gap-2 text-2xs text-faint">
          <WorkspaceTag name={workspace} />
          {pr.reviewDecision === "CHANGES_REQUESTED" && <span className="text-warn">changes requested</span>}
          <span className="flex w-5 justify-end">
            <NeedsYou count={pr.needsYou} />
          </span>
        </span>
      </Link>
    </ReviewMenu>
  );
}

function HealthColumn() {
  const health = useHealth();
  const refresh = useAction(() => api.refreshHealth());
  const { usage } = health;
  return (
    <aside className="flex flex-col gap-6">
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
        <div className="flex flex-col gap-3.5 rounded-md border border-line bg-panel p-3">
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
        <h2 className="mb-2 text-sm font-semibold">Health</h2>
        <dl className="flex flex-col divide-y divide-line rounded-md border border-line bg-panel text-xs">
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
      {window && <span className="opacity-80"> ({window})</span>}
      {rateLimit.resetsAt && <span className="opacity-80">, resets {timeUntil(rateLimit.resetsAt)}</span>}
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
    <div className="flex items-start gap-2.5 px-3 py-2">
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
