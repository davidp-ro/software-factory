import type { InteractionKind } from "@sf/shared";
import { useInteraction } from "../../lib/queries";
import { PlanApprovalCard } from "./plan-approval-card";
import { QuestionCard } from "./question-card";
import { ReviewPostCard } from "./review-post-card";
import { ToolApprovalCard } from "./tool-approval-card";

const KIND_LABEL: Record<InteractionKind, string> = {
  question: "Question",
  tool_approval: "Tool approval",
  plan_approval: "Plan approval",
  review_post: "Review confirmation",
};

export function InteractionCard({ id, kind }: { id: string; kind: InteractionKind }) {
  const interaction = useInteraction(id);
  if (!interaction) {
    return (
      <div className="flex items-center gap-2 text-2xs text-faint">
        <span className="h-px w-3 bg-line-strong" />
        {KIND_LABEL[kind]} (resolved)
      </div>
    );
  }
  switch (interaction.kind) {
    case "question":
      return <QuestionCard interaction={interaction} />;
    case "tool_approval":
      return <ToolApprovalCard interaction={interaction} />;
    case "plan_approval":
      return <PlanApprovalCard interaction={interaction} />;
    case "review_post":
      return <ReviewPostCard interaction={interaction} />;
  }
}
