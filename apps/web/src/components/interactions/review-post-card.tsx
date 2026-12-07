import type { AnchorStatus, DraftComment, Interaction, ReviewPostRequest } from "@sf/shared";
import { Send, TriangleAlert } from "lucide-react";
import { lineRange, shortSha } from "../../lib/format";
import { VERDICT_LABEL, VERDICT_TONE } from "../../lib/status";
import { Markdown } from "../markdown";
import { copy, fileEntries, type OpenTarget, threadTarget } from "../menus";
import { Chip, ExtLink } from "../ui/bits";
import { Button } from "../ui/button";
import { ContextMenu } from "../ui/context-menu";
import { CardFrame, statusMeta, useRespond } from "./frame";

const ANCHOR: Record<AnchorStatus, { label: string; tone: "ok" | "warn" | "err"; title: string }> = {
  exact: { label: "exact", tone: "ok", title: "Anchored on the line the finding refers to" },
  reanchored: { label: "reanchored", tone: "warn", title: "Moved to a nearby line that exists in the diff" },
  body_only: {
    label: "body only",
    tone: "err",
    title: "Can't be placed on the diff; goes into the review body",
  },
};

export function ReviewPostCard({ interaction }: { interaction: Interaction }) {
  const req = interaction.request as ReviewPostRequest;
  const pending = interaction.status === "pending";
  const respond = useRespond(interaction.id);
  const r = interaction.response?.kind === "review_post" ? interaction.response : null;

  return (
    <CardFrame
      pending={pending}
      icon={<Send size={14} />}
      title="Confirm what gets posted to GitHub"
      meta={
        r
          ? r.decision === "post"
            ? "Posted"
            : "Cancelled"
          : statusMeta(interaction.status, interaction.answeredAt)
      }
      footer={
        pending ? (
          <>
            <Button
              variant="andon"
              disabled={respond.pending}
              onClick={() => void respond.run({ kind: "review_post", decision: "post" })}
            >
              Post review
            </Button>
            <Button
              variant="ghost"
              disabled={respond.pending}
              onClick={() => void respond.run({ kind: "review_post", decision: "cancel" })}
            >
              Cancel
            </Button>
            <span className="ml-auto text-2xs text-faint">
              {req.comments.length} inline {req.comments.length === 1 ? "comment" : "comments"}
            </span>
          </>
        ) : null
      }
    >
      <div className="flex flex-col gap-3">
        <div className="flex flex-wrap items-center gap-2 text-xs">
          <Chip tone={VERDICT_TONE[req.event]} className="h-5 text-xs">
            {VERDICT_LABEL[req.event]}
          </Chip>
          <span className="text-muted">
            on commit <span className="font-mono">{shortSha(req.commitSha)}</span>
          </span>
          <ExtLink href={req.prUrl} className="ml-auto truncate font-mono text-2xs text-muted">
            {req.prUrl.replace(/^https:\/\/github\.com\//, "")}
          </ExtLink>
        </div>

        {req.warnings.length > 0 && (
          <ul className="flex flex-col gap-1 rounded border border-warn/30 bg-warn-tint px-2.5 py-1.5 text-xs text-warn">
            {req.warnings.map((w) => (
              <li key={w} className="flex gap-1.5">
                <TriangleAlert size={12} className="mt-0.5 shrink-0" />
                {w}
              </li>
            ))}
          </ul>
        )}

        <div>
          <div className="mb-1 text-2xs text-faint">Review body</div>
          <div className="rounded border border-line bg-sunken px-3 py-2">
            {req.body.trim() ? (
              <Markdown text={req.body} className="text-xs" />
            ) : (
              <span className="text-xs text-faint">No body</span>
            )}
          </div>
        </div>

        {req.comments.length > 0 && (
          <div>
            <div className="mb-1 text-2xs text-faint">Inline comments</div>
            <ol className="flex flex-col gap-2">
              {req.comments.map((c) => (
                <DraftCommentRow
                  key={`${c.path}:${c.side}:${c.line}:${c.body.slice(0, 48)}`}
                  comment={c}
                  target={threadTarget(interaction.thread)}
                />
              ))}
            </ol>
          </div>
        )}
      </div>
    </CardFrame>
  );
}

function DraftCommentRow({ comment: c, target }: { comment: DraftComment; target: OpenTarget }) {
  const anchor = ANCHOR[c.anchorStatus];
  const lines = lineRange(c.startLine, c.line);
  const menu = [
    ...fileEntries(target, c.path, c.side === "LEFT" ? null : (c.startLine ?? c.line)),
    "-" as const,
    copy("Copy comment", c.body, "comment"),
  ];
  return (
    <ContextMenu items={menu}>
      <li className="rounded border border-line">
        <div className="flex min-w-0 items-center gap-2 border-b border-line bg-raised/50 px-2.5 py-1 text-2xs">
          {c.findingOrdinal !== null && <span className="font-mono text-faint">#{c.findingOrdinal}</span>}
          <span className="min-w-0 truncate font-mono text-fg">
            {c.path}
            {lines && <span className="text-muted">:{lines}</span>}
          </span>
          <span
            className="shrink-0 font-mono text-faint"
            title={c.side === "LEFT" ? "Old side of the diff" : "New side of the diff"}
          >
            {c.side === "LEFT" ? "old" : "new"}
          </span>
          <Chip tone={anchor.tone} title={anchor.title} className="ml-auto">
            {anchor.label}
          </Chip>
        </div>
        {c.note && <div className="border-b border-line px-2.5 py-1 text-2xs text-warn">{c.note}</div>}
        <div className="px-2.5 py-2">
          <Markdown text={c.body} className="text-xs" />
        </div>
      </li>
    </ContextMenu>
  );
}
