import { type Effort, type Item, MODES, type Mode, type PrepContext } from "@sf/shared";
import { useNavigate, useParams } from "@tanstack/react-router";
import { Archive, ClipboardCheck, Copy, FileText, Square } from "lucide-react";
import { Popover } from "radix-ui";
import { type ReactNode, useState } from "react";
import { toast } from "sonner";
import { Composer } from "../components/chat/composer";
import { ThreadView } from "../components/chat/thread-view";
import { Markdown } from "../components/markdown";
import { Chip, EmptyState, ExtLink, Lamp, StatusText } from "../components/ui/bits";
import { Button } from "../components/ui/button";
import { Dialog } from "../components/ui/dialog";
import { Disclosure } from "../components/ui/disclosure";
import { Select } from "../components/ui/select";
import { api } from "../lib/api";
import { cx, formatCost, timeAgo, timeUntil } from "../lib/format";
import { toastError, useAction, useHealth, useItem, useModels, useSettings } from "../lib/queries";
import {
  checksLabel,
  checksTone,
  ITEM_STATUS,
  itemTitle,
  MODE_LABEL,
  RUNNING_ITEM_STATUSES,
  type Tone,
} from "../lib/status";

export function ItemPage() {
  const { itemId } = useParams({ from: "/implement/$itemId" });
  const item = useItem(itemId);
  if (!item) {
    return <EmptyState title="Item not found">It may have been archived or removed.</EmptyState>;
  }
  return <ItemView key={item.id} item={item} />;
}

function ItemView({ item }: { item: Item }) {
  const running = RUNNING_ITEM_STATUSES.includes(item.status);
  const send = (text: string) =>
    api.sendItemMessage(item.id, text).catch((err) => {
      toastError(err);
      throw err;
    });

  return (
    <>
      <ItemHeader item={item} running={running} />
      <StatusBanner item={item} />
      <ThreadView
        thread={item.thread}
        running={running}
        activity={item.activity}
        emptyText="No messages yet. The agent starts once the issue is read and the worktree is ready."
        header={
          (item.prep || item.planMd) && (
            <div className="flex flex-col gap-2">
              {item.prep && <PrepCard prep={item.prep} />}
              {item.planMd && <PlanCard plan={item.planMd} approvedAt={item.planApprovedAt} />}
            </div>
          )
        }
      />
      <Composer onSend={send} />
    </>
  );
}

function ItemHeader({ item, running }: { item: Item; running: boolean }) {
  const status = ITEM_STATUS[item.status];
  const stop = useAction(() => api.stopItem(item.id));
  const [archiving, setArchiving] = useState(false);

  return (
    <header className="shrink-0 border-b border-line px-5 pt-3 pb-2.5">
      <div className="flex items-center gap-3">
        {item.linearUrl ? (
          <ExtLink href={item.linearUrl} className="font-mono text-xs text-muted" title="Open in Linear">
            {item.linearKey}
          </ExtLink>
        ) : (
          <span className="font-mono text-xs text-muted">{item.linearKey}</span>
        )}
        <h1 className="min-w-0 flex-1 truncate text-base font-semibold">{itemTitle(item)}</h1>
        <StatusText tone={status.tone} label={status.label} />
        {running && (
          <Button
            size="sm"
            variant="danger"
            onClick={() => void stop.run()}
            disabled={stop.pending}
            title="Stop the agent"
          >
            <Square size={11} fill="currentColor" /> Stop
          </Button>
        )}
        <Button size="sm" variant="ghost" onClick={() => setArchiving(true)} title="Archive">
          <Archive size={13} />
        </Button>
      </div>
      <div className="mt-2.5 flex flex-wrap items-center gap-x-4 gap-y-2">
        <ModeSwitcher item={item} running={running} />
        <ModelEffort item={item} />
        <div className="flex min-w-0 flex-1 items-center justify-end gap-4 text-2xs text-muted">
          {item.pr && <PrBadge pr={item.pr} />}
          {item.worktreePath && <WorktreePath path={item.worktreePath} branch={item.branch} />}
          <span className="shrink-0 font-mono" title="Total cost so far">
            {formatCost(item.costUsd)}
          </span>
        </div>
      </div>
      <ArchiveDialog item={item} open={archiving} onOpenChange={setArchiving} />
    </header>
  );
}

function ModeSwitcher({ item, running }: { item: Item; running: boolean }) {
  const [asking, setAsking] = useState<Mode | null>(null);
  const action = useAction((mode: Mode, when: "now" | "after_turn") =>
    api.switchMode(item.id, { mode, when }),
  );

  const pick = (mode: Mode) => {
    if (mode === item.mode) return;
    if (running) setAsking(mode);
    else void action.run(mode, "now");
  };

  const confirm = (when: "now" | "after_turn") => {
    if (asking) void action.run(asking, when);
    setAsking(null);
  };

  return (
    <div className="flex items-center gap-2">
      <Popover.Root open={asking !== null} onOpenChange={(o) => !o && setAsking(null)}>
        <Popover.Anchor asChild>
          <fieldset aria-label="Mode" className="flex rounded-md border border-line bg-sunken p-0.5">
            {MODES.map((m) => (
              <button
                key={m}
                type="button"
                aria-pressed={item.mode === m}
                disabled={action.pending}
                onClick={() => pick(m)}
                className={cx(
                  "h-6 rounded px-2.5 text-xs",
                  item.mode === m ? "bg-raised font-medium text-fg shadow-sm" : "text-muted hover:text-fg",
                  item.queuedMode === m && "text-andon",
                )}
              >
                {MODE_LABEL[m]}
              </button>
            ))}
          </fieldset>
        </Popover.Anchor>
        <Popover.Portal>
          <Popover.Content
            sideOffset={6}
            align="start"
            className="z-50 w-72 rounded-md border border-line-strong bg-panel p-3 shadow-xl shadow-black/30"
          >
            <p className="text-xs">
              Switch to <strong>{asking && MODE_LABEL[asking]}</strong> while the agent is working?
            </p>
            <div className="mt-3 flex gap-2">
              <Button variant="primary" onClick={() => confirm("after_turn")}>
                After this turn
              </Button>
              <Button onClick={() => confirm("now")}>Now</Button>
            </div>
            <p className="mt-2 text-2xs text-faint">Now interrupts the current turn.</p>
          </Popover.Content>
        </Popover.Portal>
      </Popover.Root>
      {item.queuedMode && (
        <span className="text-2xs text-andon">Switches to {MODE_LABEL[item.queuedMode]} after this turn</span>
      )}
    </div>
  );
}

function ModelEffort({ item }: { item: Item }) {
  const models = useModels();
  const settings = useSettings();
  const defaults = settings.defaults[item.mode];
  const model = item.model ?? defaults.model;
  const effort = item.effort ?? defaults.effort;
  const option = models.find((m) => m.value === model);
  const update = useAction((body: { model?: string; effort?: Effort }) => api.updateItem(item.id, body));

  const setModel = (value: string) => {
    const next = models.find((m) => m.value === value);
    const efforts = next?.efforts ?? [];
    const body: { model: string; effort?: Effort } = { model: value };
    if (efforts.length > 0 && !efforts.includes(effort)) {
      body.effort = efforts.includes("high") ? "high" : efforts[efforts.length - 1];
    }
    void update.run(body);
  };

  return (
    <div className="flex items-center gap-1.5">
      <Select
        size="xs"
        ariaLabel="Model"
        value={model}
        onChange={setModel}
        options={models.map((m) => ({
          value: m.value,
          label: m.label,
          hint: m.value === defaults.model ? "default" : undefined,
        }))}
        className="w-36"
      />
      {option && option.efforts.length > 0 && (
        <Select
          size="xs"
          ariaLabel="Effort"
          value={effort}
          onChange={(v) => void update.run({ effort: v as Effort })}
          options={option.efforts.map((e) => ({
            value: e,
            label: e,
            hint: e === defaults.effort ? "default" : undefined,
          }))}
          className="w-24"
        />
      )}
    </div>
  );
}

function PrBadge({ pr }: { pr: NonNullable<Item["pr"]> }) {
  const tone = checksTone(pr.checksState);
  const state =
    pr.state === "MERGED" ? "merged" : pr.state === "CLOSED" ? "closed" : pr.isDraft ? "draft" : null;
  return (
    <span className="flex shrink-0 items-center gap-2">
      <ExtLink href={pr.url} className="font-mono text-xs text-fg" title={pr.title}>
        PR #{pr.number}
      </ExtLink>
      {state && <Chip>{state}</Chip>}
      <span className="flex items-center gap-1" title={checksLabel(pr.checksState)}>
        <Lamp tone={tone} />
        {checksLabel(pr.checksState)}
      </span>
    </span>
  );
}

function WorktreePath({ path, branch }: { path: string; branch: string | null }) {
  const copy = () =>
    void navigator.clipboard.writeText(path).then(
      () => toast.success("Copied worktree path"),
      () => toast.error("Couldn't copy to the clipboard"),
    );
  return (
    <button
      type="button"
      onClick={copy}
      title={branch ? `${path}\nBranch ${branch}` : path}
      className="group flex min-w-0 items-center gap-1 font-mono hover:text-fg"
    >
      <span className="truncate [direction:rtl]">
        <bdi>{path}</bdi>
      </span>
      <Copy size={11} className="shrink-0 opacity-50 group-hover:opacity-100" />
    </button>
  );
}

interface BannerSpec {
  tone: Tone;
  title: string;
  body?: string | null;
  action?: "retry" | "resume" | "archive";
}

function bannerFor(item: Item, rateResetsAt: string | null): BannerSpec | null {
  const reason = item.statusReason;
  switch (item.status) {
    case "intake_failed":
      return { tone: "err", title: "Couldn't read the Linear issue", body: reason, action: "retry" };
    case "setup_failed":
      return { tone: "err", title: "Worktree setup failed", body: reason, action: "retry" };
    case "error":
      return { tone: "err", title: "The agent stopped with an error", body: reason, action: "retry" };
    case "interrupted":
      return { tone: "warn", title: "The last turn was interrupted", body: reason, action: "resume" };
    case "paused":
      return {
        tone: "warn",
        title: "Paused",
        body: reason ?? "Background work pauses while plan usage is high.",
        action: "resume",
      };
    case "rate_limited":
      return {
        tone: "warn",
        title: "Rate limited",
        body:
          reason ??
          (rateResetsAt
            ? `Resumes on its own ${timeUntil(rateResetsAt)}.`
            : "Resumes on its own when the limit resets."),
        action: "retry",
      };
    case "queued":
      return { tone: "idle", title: "Queued", body: reason ?? "Waiting for a free agent slot." };
    case "done_merged":
      return {
        tone: "ok",
        title: "PR merged",
        body: "This item is done. Archive it to remove the worktree.",
        action: "archive",
      };
    case "closed_unmerged":
      return { tone: "off", title: "PR closed without merging", body: reason, action: "archive" };
    default:
      return null;
  }
}

const BANNER_STYLE: Record<Tone, string> = {
  err: "border-err/30 bg-err-tint",
  warn: "border-warn/30 bg-warn-tint",
  ok: "border-ok/30 bg-ok/5",
  run: "border-line bg-raised/50",
  andon: "border-andon/40 bg-andon-tint",
  idle: "border-line bg-raised/50",
  off: "border-line bg-raised/50",
};

function StatusBanner({ item }: { item: Item }) {
  const health = useHealth();
  const retry = useAction(() => api.retryItem(item.id));
  const [archiving, setArchiving] = useState(false);
  const spec = bannerFor(item, health.rateLimit.resetsAt);
  if (!spec) return null;
  return (
    <div
      className={cx(
        "mx-5 mt-3 flex shrink-0 items-start gap-3 rounded-md border px-3 py-2",
        BANNER_STYLE[spec.tone],
      )}
    >
      <Lamp tone={spec.tone} className="mt-1.5" />
      <div className="min-w-0 flex-1">
        <div className="text-xs font-semibold">{spec.title}</div>
        {spec.body && (
          <div className="mt-0.5 font-mono text-2xs break-words whitespace-pre-wrap text-muted">
            {spec.body}
          </div>
        )}
      </div>
      {(spec.action === "retry" || spec.action === "resume") && (
        <Button size="sm" variant="primary" onClick={() => void retry.run()} disabled={retry.pending}>
          {spec.action === "resume" ? "Resume" : "Retry"}
        </Button>
      )}
      {spec.action === "archive" && (
        <Button size="sm" onClick={() => setArchiving(true)}>
          <Archive size={12} /> Archive
        </Button>
      )}
      <ArchiveDialog item={item} open={archiving} onOpenChange={setArchiving} />
    </div>
  );
}

function ArchiveDialog({
  item,
  open,
  onOpenChange,
}: {
  item: Item;
  open: boolean;
  onOpenChange: (o: boolean) => void;
}) {
  const navigate = useNavigate();
  const archive = useAction(() => api.archiveItem(item.id), `Archived ${item.linearKey}`);
  const submit = async () => {
    if (!(await archive.run())) return;
    onOpenChange(false);
    void navigate({ to: "/implement" });
  };
  return (
    <Dialog
      open={open}
      onOpenChange={onOpenChange}
      title={`Archive ${item.linearKey}?`}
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

function PrepCard({ prep }: { prep: PrepContext }) {
  const counts = [
    prep.documents.length && `${prep.documents.length} docs`,
    prep.attachments.length && `${prep.attachments.length} attachments`,
    prep.openQuestions.length && `${prep.openQuestions.length} open questions`,
  ].filter(Boolean);
  return (
    <Disclosure icon={<FileText size={13} />} title="Linear context" meta={counts.join(", ")}>
      <div className="flex flex-col gap-3 text-xs">
        <Markdown text={prep.summary} className="text-xs" />
        {(prep.project || prep.milestone) && (
          <div className="flex flex-wrap gap-x-4 gap-y-1 text-2xs text-muted">
            {prep.project && (
              <span>
                Project{" "}
                {prep.project.url ? (
                  <ExtLink href={prep.project.url} className="text-fg">
                    {prep.project.name}
                  </ExtLink>
                ) : (
                  <span className="text-fg">{prep.project.name}</span>
                )}
              </span>
            )}
            {prep.milestone && (
              <span>
                Milestone <span className="text-fg">{prep.milestone.name}</span>
              </span>
            )}
          </div>
        )}
        {prep.openQuestions.length > 0 && (
          <PrepSection title="Open questions">
            <ul className="flex flex-col gap-1">
              {prep.openQuestions.map((q) => (
                <li key={q} className="border-l-2 border-andon/60 pl-2">
                  {q}
                </li>
              ))}
            </ul>
          </PrepSection>
        )}
        {prep.documents.length > 0 && (
          <PrepSection title="Documents">
            <DocList docs={prep.documents} />
          </PrepSection>
        )}
        {prep.attachments.length > 0 && (
          <PrepSection title="Attachments">
            <DocList docs={prep.attachments} />
          </PrepSection>
        )}
      </div>
    </Disclosure>
  );
}

function PrepSection({ title, children }: { title: string; children: ReactNode }) {
  return (
    <div>
      <div className="mb-1 text-2xs font-medium text-faint">{title}</div>
      {children}
    </div>
  );
}

function DocList({ docs }: { docs: PrepContext["documents"] }) {
  return (
    <ul className="flex flex-col gap-1.5">
      {docs.map((d) => (
        <li key={`${d.title}${d.url}`}>
          <div className="flex items-center gap-2">
            {d.url ? (
              <ExtLink href={d.url} className="font-medium text-fg">
                {d.title}
              </ExtLink>
            ) : (
              <span className="font-medium">{d.title}</span>
            )}
            <Chip>{d.source}</Chip>
          </div>
          {d.summary && <div className="mt-0.5 text-2xs text-muted">{d.summary}</div>}
        </li>
      ))}
    </ul>
  );
}

function PlanCard({ plan, approvedAt }: { plan: string; approvedAt: string | null }) {
  return (
    <Disclosure
      icon={<ClipboardCheck size={13} />}
      title={approvedAt ? "Approved plan" : "Draft plan"}
      meta={approvedAt ? `approved ${timeAgo(approvedAt)}` : undefined}
    >
      <Markdown text={plan} className="text-sm" />
    </Disclosure>
  );
}
