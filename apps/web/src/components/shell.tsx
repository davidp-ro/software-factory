import { useQuery } from "@tanstack/react-query";
import { Link, Outlet, useNavigate } from "@tanstack/react-router";
import { GitPullRequest, Hammer, LayoutGrid, Settings } from "lucide-react";
import { type ReactNode, useEffect } from "react";
import { Toaster } from "sonner";
import { applyAppearance } from "../lib/appearance";
import { cx } from "../lib/format";
import { isTyping } from "../lib/keys";
import { useConnected } from "../lib/live";
import { bootstrapQuery, useHealth, useNeedsYou, useSettings } from "../lib/queries";
import { useStream } from "../lib/stream";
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

const GO_KEYS = { o: "/overview", i: "/implement", r: "/review", s: "/settings" } as const;

function useGlobalKeys() {
  const navigate = useNavigate();
  useEffect(() => {
    let armed = 0;
    const onKey = (e: KeyboardEvent) => {
      if (e.metaKey || e.ctrlKey || e.altKey || isTyping(e)) return;
      if (e.key === "g") {
        armed = Date.now();
        return;
      }
      const to = GO_KEYS[e.key as keyof typeof GO_KEYS];
      if (to && Date.now() - armed < 1200) {
        armed = 0;
        e.preventDefault();
        void navigate({ to });
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [navigate]);
}

function Sidebar() {
  const needs = useNeedsYou();
  return (
    <nav className="flex w-[212px] shrink-0 flex-col border-r border-line bg-panel">
      <div className="flex h-12 items-center gap-2.5 px-4">
        <img src="/icon.svg" alt="" className="size-5" />
        <span className="text-sm font-semibold tracking-tight">Software Factory</span>
      </div>
      <div className="flex flex-col gap-0.5 px-2 py-2">
        <NavItem
          to="/overview"
          icon={<LayoutGrid size={15} />}
          label="Overview"
          keyHint="o"
          count={needs.total}
        />
        <NavItem
          to="/implement"
          icon={<Hammer size={15} />}
          label="Implement"
          keyHint="i"
          count={needs.items}
        />
        <NavItem
          to="/review"
          icon={<GitPullRequest size={15} />}
          label="Review"
          keyHint="r"
          count={needs.reviews}
        />
        <NavItem to="/settings" icon={<Settings size={15} />} label="Settings" keyHint="s" count={0} />
      </div>
      <div className="flex-1" />
      <SidebarHealth />
    </nav>
  );
}

function NavItem({
  to,
  icon,
  label,
  keyHint,
  count,
}: {
  to: "/overview" | "/implement" | "/review" | "/settings";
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
      {count > 0 ? (
        <NeedsYou count={count} />
      ) : (
        <span className="hidden items-center gap-0.5 group-hover:flex">
          <Kbd>g</Kbd>
          <Kbd>{keyHint}</Kbd>
        </span>
      )}
    </Link>
  );
}

function SidebarHealth() {
  const health = useHealth();
  const connected = useConnected();
  const fiveHour = health.usage.windows.find((w) => w.key === "five_hour") ?? health.usage.windows[0];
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
      {fiveHour && <UsageBar window={fiveHour} compact />}
      {health.rateLimit.status === "rejected" && <span className="text-err">Usage limit reached</span>}
    </Link>
  );
}
