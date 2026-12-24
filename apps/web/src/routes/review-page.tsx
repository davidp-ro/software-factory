import type { Finding, ReviewDetail, ReviewPr, ReviewRound } from "@sf/shared";
import { useParams } from "@tanstack/react-router";
import { ChevronRight, History, ListChecks, Play, RotateCcw, Square, Trash2 } from "lucide-react";
import { useState } from "react";
import { Composer } from "../components/chat/composer";
import { ThreadView } from "../components/chat/thread-view";
import { LineTrack, reviewLine } from "../components/line";
import { InlineCode, Markdown } from "../components/markdown";
import { copy, DismissReviewDialog, fileEntries, ReviewMenu } from "../components/menus";
import { SuperpowersSwitch, useSuperpowers } from "../components/review-method";
import { Chip, EmptyState, ExtLink, Lamp, Spinner, StatusText } from "../components/ui/bits";
import { Button } from "../components/ui/button";
import { ContextMenu, type MenuEntry } from "../components/ui/context-menu";
import { Disclosure } from "../components/ui/disclosure";
import { api } from "../lib/api";
import { cx, formatDateTime, lineRange, shortSha } from "../lib/format";
import { LOOK } from "../lib/look";
import { toastError, useAction, useReview, useReviewDetail, useWorkspaces } from "../lib/queries";
import { REVIEW_STATUS, SEVERITY_TONE, VERDICT_LABEL, VERDICT_TONE } from "../lib/status";

export function ReviewPage() {
  const { prId } = useParams({ from: "/w/$workspaceId/review/$prId" });
  const pr = useReview(prId);
  if (!pr) return <EmptyState title="Pull request not found">It may have been dismissed.</EmptyState>;
  return <ReviewView key={pr.id} pr={pr} />;
}

function ReviewView({ pr }: { pr: ReviewPr }) {
  const detail = useReviewDetail(pr.id);
  const round = pr.latestRound;
  const send = (text: string) =>
    api.sendReviewMessage(pr.id, text).catch((err) => {
      toastError(err);
      throw err;
    });

  return (
    <>
      <ReviewHeader pr={pr} />
      {round ? (
        <>
          <RoundBanner pr={pr} round={round} />
          <ThreadView
            thread={pr.thread}
            running={pr.agentRunning}
            header={detail.data && <ReviewCards detail={detail.data} round={round} />}
          />
          <Composer
            onSend={send}
            placeholder="Tell the agent what to post, drop, or reword"
            hint={round.status === "posted" ? "Start a new round to review new commits" : undefined}
          />
        </>
      ) : (
        <StartReview pr={pr} />
      )}
    </>
  );
}

function ReviewHeader({ pr }: { pr: ReviewPr }) {
  const workspaces = useWorkspaces();
  const ws = workspaces.find((w) => w.id === pr.workspaceId);
  const stop = useAction(() => api.stopReview(pr.id));
  const [dismissing, setDismissing] = useState(false);
  const status = pr.latestRound ? REVIEW_STATUS[pr.latestRound.status] : null;

  return (
    <ReviewMenu pr={pr}>
      <header className="shrink-0 border-b border-line px-5 pt-3 pb-2.5 la:border-b-0 la:px-0 la:pb-0 lb:border-transparent">
        <div className="flex items-center gap-3 la:px-5">
          <ExtLink href={pr.url} className="font-mono text-xs text-muted" title="Open on GitHub">
            #{pr.number}
          </ExtLink>
          <h1 className="min-w-0 flex-1 truncate text-base font-semibold la:text-lg lb:text-lg">
            {pr.title}
          </h1>
          {pr.agentRunning ? (
            <StatusText tone="run" label="Agent working" />
          ) : (
            status && <StatusText tone={status.tone} label={status.label} />
          )}
          {pr.agentRunning && (
            <Button size="sm" variant="danger" onClick={() => void stop.run()} disabled={stop.pending}>
              <Square size={11} fill="currentColor" /> Stop
            </Button>
          )}
          <Button size="sm" variant="ghost" onClick={() => setDismissing(true)} title="Remove from the list">
            <Trash2 size={13} />
          </Button>
        </div>
        <div className="mt-1.5 flex flex-wrap items-center gap-x-4 gap-y-1 text-2xs text-muted la:mb-3 la:px-5">
          {ws && (
            <span>
              {ws.ghOwner}/{ws.ghRepo}
            </span>
          )}
          {pr.author && <span>by {pr.author}</span>}
          {pr.headRef && (
            <span className="font-mono">
              {pr.headRef} <span className="text-faint">into</span> {pr.baseRef}
            </span>
          )}
          {pr.headSha && <span className="font-mono text-faint">{shortSha(pr.headSha)}</span>}
          {pr.isDraft && <Chip>draft</Chip>}
          {pr.state !== "OPEN" && <Chip>{pr.state.toLowerCase()}</Chip>}
        </div>
        {LOOK === "line" && <LineTrack line={reviewLine(pr)} label="Review progress" />}
        <DismissReviewDialog pr={pr} open={dismissing} onOpenChange={setDismissing} />
      </header>
    </ReviewMenu>
  );
}

function StartReview({ pr }: { pr: ReviewPr }) {
  const superpowers = useSuperpowers();
  const start = useAction(() => api.startReview(pr.id, { superpowers: superpowers.on }));
  return (
    <div className="flex flex-1 flex-col items-center justify-center gap-4 p-8 text-center">
      <div className="max-w-md">
        <div className="text-sm font-medium">No review yet</div>
        <p className="mt-1 text-xs text-muted">
          The agent reads the diff in a fresh checkout and drafts findings. Nothing is posted to GitHub until
          you confirm it.
        </p>
      </div>
      <Button size="lg" variant="primary" onClick={() => void start.run()} disabled={start.pending}>
        {start.pending ? <Spinner /> : <Play size={14} fill="currentColor" />}
        Start review
      </Button>
      <SuperpowersSwitch state={superpowers} />
    </div>
  );
}

const ENDED: ReviewRound["status"][] = ["posted", "failed", "interrupted", "cancelled"];

function RoundBanner({ pr, round }: { pr: ReviewPr; round: ReviewRound }) {
  const superpowers = useSuperpowers();
  const newRound = useAction((fresh: boolean) => api.newRound(pr.id, { fresh, superpowers: superpowers.on }));
  if (!ENDED.includes(round.status) || pr.agentRunning) return null;
  const posted = round.status === "posted";
  return (
    <div
      className={cx(
        "mx-5 mt-3 flex shrink-0 flex-wrap items-center gap-3 rounded-md border px-3 py-2 la:mx-0 la:mt-0 la:rounded-none la:border-x-0 la:border-t-0 la:px-5 lb:border-transparent lb:bg-raised",
        posted
          ? "border-line bg-raised/50"
          : round.status === "failed"
            ? "border-err/30 bg-err-tint"
            : "border-warn/30 bg-warn-tint",
      )}
    >
      <Lamp tone={posted ? "ok" : round.status === "failed" ? "err" : "warn"} />
      <div className="min-w-0 flex-1 text-xs">
        {posted ? (
          <>
            <span className="font-semibold">Posted</span>{" "}
            {round.postedVerdict && (
              <span className="text-muted">as {VERDICT_LABEL[round.postedVerdict]} </span>
            )}
            <span className="text-muted">{formatDateTime(round.postedAt)}</span>
            {round.postedUrl && (
              <ExtLink href={round.postedUrl} className="ml-2 whitespace-nowrap text-impl">
                View on GitHub
              </ExtLink>
            )}
          </>
        ) : (
          <>
            <span className="font-semibold">
              Round {round.roundNo} {REVIEW_STATUS[round.status].label.toLowerCase()}
            </span>
            {round.error && <div className="mt-0.5 font-mono text-2xs text-muted">{round.error}</div>}
          </>
        )}
      </div>
      <SuperpowersSwitch state={superpowers} />
      <Button
        size="sm"
        variant="primary"
        disabled={newRound.pending}
        onClick={() => void newRound.run(false)}
      >
        New round
      </Button>
      <Button
        size="sm"
        disabled={newRound.pending}
        onClick={() => void newRound.run(true)}
        title="Review the whole PR again without the previous round's context"
      >
        <RotateCcw size={12} /> Start fresh
      </Button>
    </div>
  );
}

function ReviewCards({ detail, round }: { detail: ReviewDetail; round: ReviewRound }) {
  const findings = detail.findings
    .filter((f) => f.roundId === round.id)
    .sort((a, b) => a.ordinal - b.ordinal);
  const older = detail.rounds.filter((r) => r.id !== round.id).sort((a, b) => b.roundNo - a.roundNo);
  return (
    <div className="flex flex-col gap-2">
      {older.length > 0 && <RoundHistory rounds={older} findings={detail.findings} />}
      {(findings.length > 0 || round.summary) && <FindingsCard round={round} findings={findings} />}
    </div>
  );
}

function FindingsCard({ round, findings }: { round: ReviewRound; findings: Finding[] }) {
  return (
    <Disclosure
      defaultOpen
      icon={<ListChecks size={13} />}
      title={`Round ${round.roundNo} findings`}
      meta={
        <span className="flex items-center gap-2">
          {round.method === "superpowers" && <span>with superpowers</span>}
          {round.suggestedVerdict && (
            <span>
              suggests <span className="text-fg">{VERDICT_LABEL[round.suggestedVerdict]}</span>
            </span>
          )}
          <span>{findings.length}</span>
        </span>
      }
    >
      {round.summary && <Markdown text={round.summary} className="mb-3 text-xs text-muted" />}
      <ol className="flex flex-col divide-y divide-line">
        {findings.map((f) => (
          <FindingRow key={f.id} prId={round.prId} finding={f} />
        ))}
      </ol>
    </Disclosure>
  );
}

function FindingRow({ prId, finding: f }: { prId: string; finding: Finding }) {
  const [open, setOpen] = useState(true);
  const lines = lineRange(f.startLine, f.line);
  // Line numbers on the old side don't exist in the PR's checkout.
  const line = f.side === "LEFT" ? null : (f.startLine ?? f.line);
  const menu: MenuEntry[] = [
    ...fileEntries({ kind: "review", id: prId }, f.path, line),
    "-",
    copy("Copy finding", `${f.title}\n\n${f.body}`, "finding"),
    copy("Copy suggested change", f.suggestion, "suggested change"),
  ];
  return (
    <ContextMenu items={menu}>
      <li className="py-2 first:pt-0 last:pb-0">
        <button
          type="button"
          onClick={() => setOpen(!open)}
          className="flex w-full items-start gap-2 text-left"
        >
          <span className="w-5 shrink-0 pt-px text-right font-mono text-xs text-faint">{f.ordinal}</span>
          <Chip tone={SEVERITY_TONE[f.severity]} className="mt-px w-16 justify-center la:justify-start">
            {f.severity}
          </Chip>
          <span className="min-w-0 flex-1">
            <span className="text-sm font-medium">
              <InlineCode text={f.title} />
            </span>
            {f.path && (
              <span className="mt-0.5 block truncate font-mono text-2xs text-muted">
                {f.path}
                {lines && `:${lines}`}
                {f.side === "LEFT" && <span className="text-faint"> (old)</span>}
              </span>
            )}
          </span>
          <ChevronRight
            size={13}
            className={cx("mt-1 shrink-0 text-faint transition-transform", open && "rotate-90")}
          />
        </button>
        {open && (
          <div className="mt-1.5 ml-7 flex flex-col gap-2">
            {f.quotedCode && (
              <pre className="overflow-x-auto rounded border border-line bg-sunken px-2.5 py-1.5 font-mono text-2xs text-muted">
                {f.quotedCode}
              </pre>
            )}
            <Markdown text={f.body} className="text-xs" />
            {f.suggestion && (
              <div>
                <div className="mb-0.5 text-2xs text-ok">Suggested change</div>
                <pre className="overflow-x-auto rounded border border-ok/30 bg-sunken px-2.5 py-1.5 font-mono text-2xs">
                  {f.suggestion}
                </pre>
              </div>
            )}
          </div>
        )}
      </li>
    </ContextMenu>
  );
}

function RoundHistory({ rounds, findings }: { rounds: ReviewRound[]; findings: Finding[] }) {
  return (
    <Disclosure icon={<History size={13} />} title="Earlier rounds" meta={rounds.length}>
      <ul className="flex flex-col gap-2">
        {rounds.map((r) => {
          const status = REVIEW_STATUS[r.status];
          const count = findings.filter((f) => f.roundId === r.id).length;
          return (
            <li key={r.id} className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs">
              <span className="font-medium">Round {r.roundNo}</span>
              <span className="text-2xs text-faint">
                {r.kind}
                {r.method === "superpowers" && ", with superpowers"}
              </span>
              <StatusText tone={status.tone} label={status.label} />
              {r.postedVerdict && (
                <Chip tone={VERDICT_TONE[r.postedVerdict]}>{VERDICT_LABEL[r.postedVerdict]}</Chip>
              )}
              <span className="text-2xs text-muted">{count} findings</span>
              <span className="font-mono text-2xs text-faint">
                {shortSha(r.baseSha)}..{shortSha(r.headSha)}
              </span>
              <span className="ml-auto text-2xs text-faint">{formatDateTime(r.postedAt ?? r.createdAt)}</span>
              {r.postedUrl && (
                <ExtLink href={r.postedUrl} className="text-2xs text-impl">
                  View
                </ExtLink>
              )}
            </li>
          );
        })}
      </ul>
    </Disclosure>
  );
}
