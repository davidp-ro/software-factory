import type { Finding, ReviewDetail, ReviewPr, ReviewRound } from "@sf/shared";
import { useParams } from "@tanstack/react-router";
import { History, Play, RotateCcw, Square, Trash2 } from "lucide-react";
import { useCallback, useMemo, useState } from "react";
import { Composer } from "../components/chat/composer";
import { ThreadView } from "../components/chat/thread-view";
import { findingsPlaces } from "../components/chat/timeline";
import { DraftContext, FindingsCard } from "../components/findings";
import { LineTrack, reviewLine } from "../components/line";
import { DismissReviewDialog, ReviewMenu } from "../components/menus";
import { SuperpowersSwitch, useSuperpowers } from "../components/review-method";
import { Chip, EmptyState, ExtLink, Lamp, Spinner, StatusText } from "../components/ui/bits";
import { Button } from "../components/ui/button";
import { Disclosure } from "../components/ui/disclosure";
import { api } from "../lib/api";
import { cx, formatDateTime, shortSha } from "../lib/format";
import { toastError, useAction, useReview, useReviewDetail, useThread, useWorkspaces } from "../lib/queries";
import { REVIEW_STATUS, VERDICT_LABEL, VERDICT_TONE } from "../lib/status";

export function ReviewPage() {
  const { prId } = useParams({ from: "/w/$workspaceId/review/$prId" });
  const pr = useReview(prId);
  if (!pr) return <EmptyState title="Pull request not found">It may have been dismissed.</EmptyState>;
  return <ReviewView key={pr.id} pr={pr} />;
}

function ReviewView({ pr }: { pr: ReviewPr }) {
  const detail = useReviewDetail(pr.id);
  const round = pr.latestRound;
  const [insert, setInsert] = useState<{ text: string } | null>(null);
  const draft = useCallback((text: string) => setInsert({ text }), []);
  const send = (text: string) =>
    api.sendReviewMessage(pr.id, text).catch((err) => {
      toastError(err);
      throw err;
    });

  return (
    <>
      <ReviewHeader pr={pr} />
      {round ? (
        <DraftContext value={draft}>
          <RoundBanner pr={pr} round={round} />
          <ThreadView
            thread={pr.thread}
            running={pr.agentRunning}
            header={detail.data && <ReviewCards detail={detail.data} round={round} />}
            repin={detail.data}
          />
          <Composer
            onSend={send}
            placeholder="Tell the agent what to post, drop, or reword"
            hint={round.status === "posted" ? "Start a new round to review new commits" : undefined}
            insert={insert}
          />
        </DraftContext>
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
      <header className="shrink-0 pt-3">
        <div className="flex items-center gap-3 px-5">
          <ExtLink href={pr.url} className="font-mono text-xs text-muted" title="Open on GitHub">
            #{pr.number}
          </ExtLink>
          <h1 className="min-w-0 flex-1 truncate text-lg font-semibold">{pr.title}</h1>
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
        <div className="mt-1.5 mb-3 flex flex-wrap items-center gap-x-4 gap-y-1 px-5 text-2xs text-muted">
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
        <LineTrack line={reviewLine(pr)} label="Review progress" />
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
        "flex shrink-0 flex-wrap items-center gap-3 border-b px-5 py-2",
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
              <ExtLink href={round.postedUrl} className="ml-2 whitespace-nowrap text-focus">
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
  const findings = detail.findings.filter((f) => f.roundId === round.id);
  const events = useThread(detail.pr.thread).data?.events;
  // Rounds from before the result named its round have no place in the thread.
  const inThread = useMemo(() => findingsPlaces(events ?? []).has(round.id), [events, round.id]);
  const older = detail.rounds.filter((r) => r.id !== round.id).sort((a, b) => b.roundNo - a.roundNo);
  return (
    <div className="flex flex-col gap-2">
      {older.length > 0 && <RoundHistory rounds={older} findings={detail.findings} />}
      {!inThread && (findings.length > 0 || round.summary) && (
        <FindingsCard round={round} findings={findings} />
      )}
    </div>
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
                <ExtLink href={r.postedUrl} className="text-2xs text-focus">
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
