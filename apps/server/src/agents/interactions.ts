import type { InteractionResponse, PlanApprovalRequest, QuestionRequest, ThreadId } from "@sf/shared";
import { BadRequest, getInteraction, type InteractionRecord, notice, setInteractionStatus } from "../store";
import { supervisor } from "./supervisor";

type Handler = (rec: InteractionRecord, response: InteractionResponse) => Promise<void>;

const handlers: Partial<Record<InteractionRecord["kind"], Handler>> = {};

/** Plan approvals and review posts need owner-specific side effects, so their modules register handlers. */
export function registerInteractionHandler(kind: InteractionRecord["kind"], handler: Handler) {
  handlers[kind] = handler;
}

export async function respond(id: string, response: InteractionResponse) {
  const rec = getInteraction(id);
  if (rec.status !== "pending")
    throw new BadRequest(`This ${rec.kind.replace("_", " ")} is already ${rec.status}.`);
  if (rec.kind !== response.kind) throw new BadRequest(`Expected a ${rec.kind} response.`);
  const handler = handlers[rec.kind];
  if (handler) return handler(rec, response);
  if (response.kind === "question") return answerQuestion(rec, response);
  if (response.kind === "tool_approval") return answerToolApproval(rec, response);
  throw new BadRequest(`No handler for ${rec.kind}`);
}

function formatAnswers(
  req: QuestionRequest,
  response: Extract<InteractionResponse, { kind: "question" }>,
): string {
  if (response.response) return response.response;
  return req.questions
    .map((q) => {
      const a = response.answers?.[q.question];
      return `- "${q.question}" -> ${Array.isArray(a) ? a.join(", ") : (a ?? "(no answer)")}`;
    })
    .join("\n");
}

async function answerQuestion(
  rec: InteractionRecord,
  response: Extract<InteractionResponse, { kind: "question" }>,
) {
  const req = rec.request as QuestionRequest;
  const delivered =
    rec.sessionId &&
    supervisor.resolvePending(rec.sessionId, rec.id, (p) => ({
      behavior: "allow",
      updatedInput: {
        ...p.input,
        questions: req.questions,
        answers: response.answers ?? {},
        ...(response.response ? { response: response.response } : {}),
      },
    }));
  if (delivered) {
    setInteractionStatus(rec.id, "delivered", response);
    return;
  }
  // The process that asked is gone: answer by resuming the session.
  setInteractionStatus(rec.id, "answered", response);
  if (rec.sessionId) {
    supervisor.send(
      rec.sessionId,
      `(Your session was restarted while your question was pending.)\nYou asked me:\n${req.questions
        .map((q) => `- ${q.question}`)
        .join("\n")}\n\nMy answer:\n${formatAnswers(req, response)}\n\nContinue.`,
      { source: "factory" },
    );
  }
  setInteractionStatus(rec.id, "delivered");
}

async function answerToolApproval(
  rec: InteractionRecord,
  response: Extract<InteractionResponse, { kind: "tool_approval" }>,
) {
  const delivered =
    rec.sessionId &&
    supervisor.resolvePending(rec.sessionId, rec.id, (p) =>
      response.decision === "deny"
        ? { behavior: "deny", message: response.message || "The user denied this action." }
        : {
            behavior: "allow",
            updatedInput: p.input,
            ...(response.decision === "allow_always" ? { updatedPermissions: p.suggestions } : {}),
          },
    );
  if (delivered) {
    setInteractionStatus(rec.id, "delivered", response);
    return;
  }
  setInteractionStatus(rec.id, "expired", response);
  notice(
    rec.thread,
    "warn",
    "That approval request expired because the agent process restarted. Send a message to continue.",
  );
}

/** Resolves a plan approval on the live process, or reports false when it must be delivered by resume. */
export function resolvePlan(rec: InteractionRecord, approve: boolean, feedback: string | undefined): boolean {
  if (!rec.sessionId) return false;
  return supervisor.resolvePending(rec.sessionId, rec.id, (p) =>
    approve
      ? { behavior: "allow", updatedInput: p.input }
      : {
          behavior: "deny",
          message: `The user wants changes to the plan before approving it:\n\n${feedback ?? ""}`,
        },
  );
}

export function planText(rec: InteractionRecord): string {
  return (rec.request as PlanApprovalRequest).plan;
}

export function threadOf(rec: InteractionRecord): ThreadId {
  return rec.thread;
}
