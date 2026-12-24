import type { Interaction, StartMode, ToolApprovalRequest } from "@sf/shared";
import { ChevronRight, ShieldQuestion } from "lucide-react";
import { useState } from "react";
import { cx } from "../../lib/format";
import { MODE_LABEL } from "../../lib/status";
import { Markdown } from "../markdown";
import { Button } from "../ui/button";
import { Input } from "../ui/field";
import { CardFrame, statusMeta, useRespond } from "./frame";

const DECISION_LABEL = { allow: "Allowed", allow_always: "Always allowed", deny: "Denied" } as const;

interface FactoryAsk {
  title: string;
  allow: string;
  subject?: string;
  body?: string;
  note?: string;
}

/** The factory's own tools, asked about by what they do instead of by their name and input. */
function factoryAsk(req: ToolApprovalRequest): FactoryAsk | null {
  if (req.toolName === "mcp__factory__request_review") {
    const reviewers = [(req.input as { reviewers?: string | string[] }).reviewers ?? []].flat();
    return {
      title: "Request a review?",
      allow: "Request review",
      subject: reviewers.map((r) => `@${r}`).join(", "),
    };
  }
  const input = req.input as Record<string, string | undefined>;
  if (req.toolName === "mcp__factory__open_pr")
    return { title: "Open this PR?", allow: "Open PR", subject: input.title, body: input.body };
  if (req.toolName === "mcp__factory__update_pr_description")
    return {
      title: "Change the PR description?",
      allow: "Change it",
      subject: input.title ?? undefined,
      body: input.body,
    };
  if (req.toolName === "mcp__factory__start_implementation") {
    const startIn = (input.startIn as StartMode) ?? (input.linear ? "planning" : "discuss");
    return {
      title: "Start this work?",
      allow: "Start",
      subject: input.linear,
      body: input.description,
      note: `Starts in ${MODE_LABEL[startIn]}${input.baseBranch ? `, from ${input.baseBranch}` : ""}`,
    };
  }
  return null;
}

export function ToolApprovalCard({ interaction }: { interaction: Interaction }) {
  const req = interaction.request as ToolApprovalRequest;
  const pending = interaction.status === "pending";
  const ask = factoryAsk(req);
  const respond = useRespond(interaction.id);
  const [showInput, setShowInput] = useState(false);
  const [denying, setDenying] = useState(false);
  const [message, setMessage] = useState("");
  const r = interaction.response?.kind === "tool_approval" ? interaction.response : null;

  const footer = pending ? (
    denying ? (
      <form
        className="flex w-full items-center gap-2"
        onSubmit={(e) => {
          e.preventDefault();
          void respond.run({ kind: "tool_approval", decision: "deny", message: message.trim() || undefined });
        }}
      >
        <Input
          autoFocus
          value={message}
          onChange={(e) => setMessage(e.target.value)}
          placeholder="Tell the agent why, or what to do instead (optional)"
        />
        <Button type="submit" variant="danger" disabled={respond.pending}>
          Deny
        </Button>
        <Button variant="ghost" onClick={() => setDenying(false)}>
          Back
        </Button>
      </form>
    ) : (
      <>
        <Button
          variant="andon"
          disabled={respond.pending}
          onClick={() => void respond.run({ kind: "tool_approval", decision: "allow" })}
        >
          {ask?.allow ?? "Allow"}
        </Button>
        {req.canAlwaysAllow && (
          <Button
            disabled={respond.pending}
            onClick={() => void respond.run({ kind: "tool_approval", decision: "allow_always" })}
          >
            Always allow
          </Button>
        )}
        <Button variant="danger" disabled={respond.pending} onClick={() => setDenying(true)}>
          Deny
        </Button>
      </>
    )
  ) : null;

  return (
    <CardFrame
      pending={pending}
      icon={<ShieldQuestion size={14} />}
      title={
        ask?.title ?? (
          <>
            Allow <span className="font-mono">{req.toolName}</span>?
          </>
        )
      }
      meta={r ? DECISION_LABEL[r.decision] : statusMeta(interaction.status, interaction.answeredAt)}
      footer={footer}
    >
      <div className="flex flex-col gap-2">
        {ask ? (
          <div className="flex flex-col gap-1">
            {ask.subject && <p className="text-sm font-medium">{ask.subject}</p>}
            {ask.body && <Markdown text={ask.body} className="text-sm" />}
            {ask.note && <p className="text-xs text-muted">{ask.note}</p>}
          </div>
        ) : (
          <pre className="overflow-x-auto rounded border border-line bg-sunken px-2.5 py-1.5 font-mono text-xs whitespace-pre-wrap">
            {req.summary}
          </pre>
        )}
        {req.reason && <p className="text-xs text-muted">{req.reason}</p>}
        {r?.message && <p className="text-xs text-muted">Your note: {r.message}</p>}
        <button
          type="button"
          onClick={() => setShowInput(!showInput)}
          className="flex items-center gap-1 self-start text-2xs text-faint hover:text-muted"
        >
          <ChevronRight size={11} className={cx("transition-transform", showInput && "rotate-90")} />
          Full input
        </button>
        {showInput && (
          <pre className="max-h-64 overflow-auto rounded border border-line bg-sunken px-2.5 py-1.5 font-mono text-2xs text-muted">
            {JSON.stringify(req.input, null, 2)}
          </pre>
        )}
      </div>
    </CardFrame>
  );
}
