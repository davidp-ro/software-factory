import type { Interaction, ToolApprovalRequest } from "@sf/shared";
import { ChevronRight, ShieldQuestion } from "lucide-react";
import { useState } from "react";
import { cx } from "../../lib/format";
import { Button } from "../ui/button";
import { Input } from "../ui/field";
import { CardFrame, statusMeta, useRespond } from "./frame";

const DECISION_LABEL = { allow: "Allowed", allow_always: "Always allowed", deny: "Denied" } as const;

export function ToolApprovalCard({ interaction }: { interaction: Interaction }) {
  const req = interaction.request as ToolApprovalRequest;
  const pending = interaction.status === "pending";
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
          Allow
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
        <>
          Allow <span className="font-mono">{req.toolName}</span>?
        </>
      }
      meta={r ? DECISION_LABEL[r.decision] : statusMeta(interaction.status, interaction.answeredAt)}
      footer={footer}
    >
      <div className="flex flex-col gap-2">
        <pre className="overflow-x-auto rounded border border-line bg-sunken px-2.5 py-1.5 font-mono text-xs whitespace-pre-wrap">
          {req.summary}
        </pre>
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
