import type { Interaction, PlanApprovalRequest } from "@sf/shared";
import { ClipboardList } from "lucide-react";
import { useState } from "react";
import { cx } from "../../lib/format";
import { useItems } from "../../lib/queries";
import { Markdown } from "../markdown";
import { Button } from "../ui/button";
import { Textarea } from "../ui/field";
import { CardFrame, statusMeta, useRespond } from "./frame";

const APPROVALS = [
  { decision: "approve", label: "Approve and implement" },
  { decision: "approve_only", label: "Approve only" },
] as const;

const DECIDED = { approve: "Approved", approve_only: "Approved, not started", feedback: "Feedback sent" };

export function PlanApprovalCard({ interaction }: { interaction: Interaction }) {
  const req = interaction.request as PlanApprovalRequest;
  const pending = interaction.status === "pending";
  const respond = useRespond(interaction.id);
  const autoAdvance = useItems().find((i) => i.thread === interaction.thread)?.autoAdvance ?? true;
  const [expanded, setExpanded] = useState(pending);
  const [feedbackOpen, setFeedbackOpen] = useState(false);
  const [feedback, setFeedback] = useState("");
  const r = interaction.response?.kind === "plan_approval" ? interaction.response : null;

  const footer = pending ? (
    feedbackOpen ? (
      <div className="flex w-full flex-col gap-2">
        <Textarea
          autoFocus
          rows={4}
          value={feedback}
          onChange={(e) => setFeedback(e.target.value)}
          placeholder="What should change in the plan?"
        />
        <div className="flex gap-2">
          <Button
            variant="andon"
            disabled={!feedback.trim() || respond.pending}
            onClick={() =>
              void respond.run({ kind: "plan_approval", decision: "feedback", feedback: feedback.trim() })
            }
          >
            Send feedback
          </Button>
          <Button variant="ghost" onClick={() => setFeedbackOpen(false)}>
            Back
          </Button>
        </div>
      </div>
    ) : (
      <>
        {(autoAdvance ? APPROVALS : APPROVALS.toReversed()).map(({ decision, label }, i) => (
          <Button
            key={decision}
            variant={i === 0 ? "andon" : undefined}
            disabled={respond.pending}
            onClick={() => void respond.run({ kind: "plan_approval", decision })}
          >
            {label}
          </Button>
        ))}
        <Button disabled={respond.pending} onClick={() => setFeedbackOpen(true)}>
          Send feedback
        </Button>
      </>
    )
  ) : null;

  return (
    <CardFrame
      pending={pending}
      icon={<ClipboardList size={14} />}
      title="Plan ready for approval"
      meta={r ? DECIDED[r.decision] : statusMeta(interaction.status, interaction.answeredAt)}
      footer={footer}
    >
      {req.planFilePath && (
        <div className="mb-2 truncate font-mono text-2xs text-faint">{req.planFilePath}</div>
      )}
      <div className={cx("relative", !expanded && "max-h-40 overflow-hidden")}>
        <Markdown text={req.plan} className="text-sm" />
        {!expanded && (
          <div className="absolute inset-x-0 bottom-0 h-16 bg-gradient-to-t from-panel to-transparent" />
        )}
      </div>
      <button
        type="button"
        onClick={() => setExpanded(!expanded)}
        className="mt-1 text-2xs text-muted hover:text-fg"
      >
        {expanded ? "Collapse plan" : "Show full plan"}
      </button>
      {r?.feedback && (
        <div className="mt-2 border-l-2 border-line pl-2 text-xs whitespace-pre-wrap text-muted">
          {r.feedback}
        </div>
      )}
    </CardFrame>
  );
}
