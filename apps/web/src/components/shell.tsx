import type { UsageWindow, Workspace } from "@sf/shared";
import { useQuery } from "@tanstack/react-query";
import { Link, Outlet, useNavigate, useParams } from "@tanstack/react-router";
import { ChevronRight, GitPullRequest, Hammer, LayoutGrid, MessageSquare, Settings } from "lucide-react";
import { Collapsible } from "radix-ui";
import { type ReactNode, useEffect, useState } from "react";
import { Toaster } from "sonner";
import { applyAppearance } from "../lib/appearance";
import { cx } from "../lib/format";
import { isTyping } from "../lib/keys";
import { useConnected } from "../lib/live";
import {
  bootstrapQuery,
  type NeedsYouCounts,
  NO_NEEDS,
  useHealth,
  useNeedsYou,
  useSettings,
  useWorkspaces,
} from "../lib/queries";
import { useStream } from "../lib/stream";
import { WorkspaceMenu } from "./menus";
import { Kbd, Lamp, NeedsYou, Spinner } from "./ui/bits";
import { Button } from "./ui/button";
import { UsageBar } from "./usage";

export function Shell() {
  const { data, error, refetch, isFetching } = useQuery(bootstrapQuery());
  const theme = data?.settings.appearance.theme ?? "system";
  return (
    <>
      {data ? (
        <Live />
      ) : error ? (
        <div className="flex h-full flex-col items-center justify-center gap-3 text-center">
          <div className="text-sm font-medium">Can't reach the factory daemon</div>
          <div className="max-w-sm text-xs text-muted">
            {error.message}. Check that the server is running on this machine, then try again.
          </div>
          <Button onClick={() => void refetch()} disabled={isFetching}>
            {isFetching && <Spinner />}
            Try again
          </Button>
        </div>
      ) : (
        <div className="flex h-full items-center justify-center gap-2 text-xs text-muted">
          <Spinner /> Connecting to the factory
        </div>
      )}
      <Toaster
        theme={theme}
        position="bottom-right"
        toastOptions={{
          style: {
            background: "var(--panel)",
            border: "1px solid var(--line-strong)",
            color: "var(--fg)",
            fontFamily: "var(--font-sans)",
            fontSize: "var(--text-xs)",
          },
        }}
      />
    </>
  );
}

function Live() {
  useStream();
  useAppearance();
  useBadge();
  useGlobalKeys();
  return (
    <div className="flex h-full">
      <Sidebar />
      <main className="flex min-w-0 flex-1 flex-col">
        <Outlet />
      </main>
    </div>
  );
}

function useAppearance() {
  const appearance = useSettings().appearance;
  useEffect(() => applyAppearance(appearance), [appearance]);
}

function useBadge() {
  const { total } = useNeedsYou();
  useEffect(() => {
    document.title = total > 0 ? `(${total}) Software Factory` : "Software Factory";
    const nav = navigator as Navigator & {
      setAppBadge?: (n?: number) => Promise<void>;
      clearAppBadge?: () => Promise<void>;
    };
    if (total > 0) void nav.setAppBadge?.(total).catch(() => undefined);
    else void nav.clearAppBadge?.().catch(() => undefined);
  }, [total]);
}

const SECTIONS = ["implement", "review", "chat"] as const;
type Section = (typeof SECTIONS)[number];
const SECTION_KEYS: Record<string, Section> = { i: "implement", r: "review", c: "chat" };

/** g then a key: o/s go to Overview/Settings, i/r/c to a section of the current (or first) workspace. */
function useGlobalKeys() {
  const navigate = useNavigate();
  const workspaces = useWorkspaces();
  const { workspaceId } = useParams({ strict: false });
  const target = workspaces.some((w) => w.id === workspaceId) ? workspaceId : workspaces[0]?.id;

  useEffect(() => {
    let armed = 0;
    const onKey = (e: KeyboardEvent) => {
      if (e.metaKey || e.ctrlKey || e.altKey || isTyping(e)) return;
      if (e.key === "g") {
        armed = Date.now();
        return;
      }
      if (Date.now() - armed >= 1200) return;
      const section = SECTION_KEYS[e.key];
      if (e.key === "o" || e.key === "s") {
        armed = 0;
        e.preventDefault();
        void navigate({ to: e.key === "o" ? "/overview" : "/settings" });
      } else if (section && target) {
        armed = 0;
        e.preventDefault();
        void navigate({ to: SECTION_PATH[section], params: { workspaceId: target } });
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [navigate, target]);
}

const SECTION_PATH = {
  implement: "/w/$workspaceId/implement",
  review: "/w/$workspaceId/review",
  chat: "/w/$workspaceId/chat",
} as const;

const SECTION_NAV: Record<
  Section,
  { label: string; icon: ReactNode; key: string; count: keyof NeedsYouCounts }
> = {
  implement: { label: "Implement", icon: <Hammer size={15} />, key: "i", count: "items" },
  review: { label: "Review", icon: <GitPullRequest size={15} />, key: "r", count: "reviews" },
  chat: { label: "Chat", icon: <MessageSquare size={15} />, key: "c", count: "chats" },
};

const COLLAPSED_KEY = "sf.sidebar.collapsed";

function useCollapsed() {
  const [collapsed, setCollapsed] = useState<string[]>(() => {
    try {
      const v = JSON.parse(localStorage.getItem(COLLAPSED_KEY) ?? "[]");
      return Array.isArray(v) ? v.filter((x): x is string => typeof x === "string") : [];
    } catch {
      return [];
    }
  });
  const toggle = (id: string) =>
    setCollapsed((prev) => {
      const next = prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id];
      try {
        localStorage.setItem(COLLAPSED_KEY, JSON.stringify(next));
      } catch {}
      return next;
    });
  return { collapsed, toggle };
}

function Sidebar() {
  const needs = useNeedsYou();
  const workspaces = useWorkspaces();
  const { workspaceId: current } = useParams({ strict: false });
  const { collapsed, toggle } = useCollapsed();

  return (
    <nav className="flex w-[212px] shrink-0 flex-col border-r border-line bg-panel">
      <div className="flex h-12 shrink-0 items-center gap-2.5 px-4">
        <img src="/icon.svg" alt="" className="size-5" />
        <span className="text-sm font-semibold tracking-tight">Software Factory</span>
      </div>
      <div className="flex min-h-0 flex-1 flex-col gap-0.5 overflow-y-auto px-2 py-2">
        <NavLink
          to="/overview"
          icon={<LayoutGrid size={15} />}
          label="Overview"
          keyHint="o"
          count={needs.total}
        />
        {workspaces.length === 0 ? (
          <Link
            to="/settings"
            className="mt-2 rounded-md border border-dashed border-line px-2 py-2 text-xs text-muted hover:border-line-strong hover:text-fg"
          >
            Add a workspace in Settings to get started.
          </Link>
        ) : (
          workspaces.map((ws) => (
            <WorkspaceGroup
              key={ws.id}
              ws={ws}
              needs={needs.byWorkspace[ws.id] ?? NO_NEEDS}
              open={ws.id === current || !collapsed.includes(ws.id)}
              current={ws.id === current}
              onToggle={() => toggle(ws.id)}
            />
          ))
        )}
        <div className="mt-2">
          <NavLink to="/settings" icon={<Settings size={15} />} label="Settings" keyHint="s" count={0} />
        </div>
      </div>
      <SidebarHealth />
    </nav>
  );
}

function WorkspaceGroup({
  ws,
  needs,
  open,
  current,
  onToggle,
}: {
  ws: Workspace;
  needs: NeedsYouCounts;
  open: boolean;
  current: boolean;
  onToggle: () => void;
}) {
  const repo = `${ws.ghOwner}/${ws.ghRepo}`;
  return (
    <Collapsible.Root open={open} onOpenChange={() => !current && onToggle()} className="mt-2">
      <WorkspaceMenu ws={ws}>
        <Collapsible.Trigger
          title={current ? repo : `${repo} (click to ${open ? "collapse" : "expand"})`}
          className="group flex h-7 w-full items-center gap-1.5 rounded-md px-2 text-left text-2xs font-semibold tracking-wide text-faint uppercase hover:text-muted"
        >
          <ChevronRight
            size={12}
            className={cx("shrink-0 transition-transform", open && "rotate-90", current && "opacity-40")}
          />
          <span className="min-w-0 flex-1 truncate">{ws.name}</span>
          {!open && <NeedsYou count={needs.total} />}
        </Collapsible.Trigger>
      </WorkspaceMenu>
      <Collapsible.Content className="flex flex-col gap-0.5">
        {SECTIONS.map((section) => {
          const nav = SECTION_NAV[section];
          return (
            <Link
              key={section}
              to={SECTION_PATH[section]}
              params={{ workspaceId: ws.id }}
              className="group flex h-8 items-center gap-2.5 rounded-md pr-2 pl-5 text-sm text-muted hover:bg-raised hover:text-fg"
              activeProps={{ className: "bg-raised !text-fg" }}
            >
              {nav.icon}
              <span className="flex-1">{nav.label}</span>
              <NavEnd count={needs[nav.count]} keyHint={current ? nav.key : undefined} />
            </Link>
          );
        })}
      </Collapsible.Content>
    </Collapsible.Root>
  );
}

function NavEnd({ count, keyHint }: { count: number; keyHint?: string }) {
  if (count > 0) return <NeedsYou count={count} />;
  if (!keyHint) return null;
  return (
    <span className="hidden items-center gap-0.5 group-hover:flex">
      <Kbd>g</Kbd>
      <Kbd>{keyHint}</Kbd>
    </span>
  );
}

function NavLink({
  to,
  icon,
  label,
  keyHint,
  count,
}: {
  to: "/overview" | "/settings";
  icon: ReactNode;
  label: string;
  keyHint: string;
  count: number;
}) {
  return (
    <Link
      to={to}
      className="group flex h-8 items-center gap-2.5 rounded-md px-2 text-sm text-muted hover:bg-raised hover:text-fg"
      activeProps={{ className: "bg-raised !text-fg" }}
    >
      {icon}
      <span className="flex-1">{label}</span>
      <NavEnd count={count} keyHint={keyHint} />
    </Link>
  );
}

function SidebarHealth() {
  const health = useHealth();
  const connected = useConnected();
  const tightest = health.usage.windows.reduce<UsageWindow | undefined>(
    (a, w) => (!a || (w.utilization ?? 0) > (a.utilization ?? 0) ? w : a),
    undefined,
  );
  const { agents } = health;
  return (
    <Link
      to="/overview"
      className="flex flex-col gap-2.5 border-t border-line px-4 py-3 text-2xs text-muted hover:bg-raised/50"
    >
      <div className="flex items-center gap-2">
        <Lamp tone={connected ? "ok" : "warn"} />
        <span className={cx(!connected && "text-warn")}>{connected ? "Connected" : "Reconnecting"}</span>
        <span className="ml-auto flex items-center gap-1.5">
          <Lamp tone={health.gh.ok ? "ok" : "err"} />
          gh
        </span>
      </div>
      <div className="flex items-baseline justify-between">
        <span>
          <span className="font-mono text-fg">{agents.running}</span>/{agents.maxConcurrent} running
        </span>
        <span>
          <span className="font-mono text-fg">{agents.queued}</span> queued
        </span>
      </div>
      {tightest && <UsageBar window={tightest} compact />}
      {health.rateLimit.status === "rejected" && <span className="text-err">Usage limit reached</span>}
    </Link>
  );
}
