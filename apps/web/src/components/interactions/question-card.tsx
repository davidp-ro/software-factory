import type { Interaction, QuestionRequest } from "@sf/shared";
import { MessageCircleQuestion } from "lucide-react";
import { useState } from "react";
import { cx } from "../../lib/format";
import { Preview } from "../markdown";
import { Chip } from "../ui/bits";
import { Button } from "../ui/button";
import { Textarea } from "../ui/field";
import { CardFrame, statusMeta, useRespond } from "./frame";

type Question = QuestionRequest["questions"][number];

interface Answer {
  selected: string[];
  other: string;
  otherOn: boolean;
}

const OTHER = "\u0000other";

export function QuestionCard({ interaction }: { interaction: Interaction }) {
  const req = interaction.request as QuestionRequest;
  const pending = interaction.status === "pending";
  const title =
    req.questions.length === 1
      ? "The agent has a question"
      : `The agent has ${req.questions.length} questions`;

  return (
    <CardFrame
      pending={pending}
      icon={<MessageCircleQuestion size={14} />}
      title={title}
      meta={statusMeta(interaction.status, interaction.answeredAt)}
    >
      {pending ? (
        <QuestionForm interaction={interaction} req={req} />
      ) : (
        <QuestionSummary interaction={interaction} req={req} />
      )}
    </CardFrame>
  );
}

function QuestionForm({ interaction, req }: { interaction: Interaction; req: QuestionRequest }) {
  const [answers, setAnswers] = useState<Answer[]>(() =>
    req.questions.map(() => ({ selected: [], other: "", otherOn: false })),
  );
  const [replyOpen, setReplyOpen] = useState(false);
  const [reply, setReply] = useState("");
  const respond = useRespond(interaction.id);

  const update = (i: number, fn: (a: Answer) => Answer) =>
    setAnswers((prev) => prev.map((a, j) => (j === i ? fn(a) : a)));

  const toggle = (i: number, q: Question, label: string) =>
    update(i, (a) => {
      if (label === OTHER) {
        return q.multiSelect ? { ...a, otherOn: !a.otherOn } : { ...a, selected: [], otherOn: true };
      }
      if (q.multiSelect) {
        const has = a.selected.includes(label);
        return { ...a, selected: has ? a.selected.filter((s) => s !== label) : [...a.selected, label] };
      }
      return { ...a, selected: [label], otherOn: false };
    });

  const answerFor = (q: Question, a: Answer): string | string[] | null => {
    const other = a.otherOn ? a.other.trim() : "";
    if (q.multiSelect) {
      const all = other ? [...a.selected, other] : a.selected;
      return all.length ? all : null;
    }
    return other || a.selected[0] || null;
  };

  const complete = req.questions.every((q, i) => answerFor(q, answers[i]!) !== null);

  const submit = () => {
    const out: Record<string, string | string[]> = {};
    req.questions.forEach((q, i) => {
      const v = answerFor(q, answers[i]!);
      if (v !== null) out[q.question] = v;
    });
    void respond.run({ kind: "question", answers: out });
  };

  return (
    <div className="flex flex-col gap-4">
      {req.questions.map((q, i) => (
        <QuestionBlock
          key={q.question}
          q={q}
          answer={answers[i]!}
          onToggle={(l) => toggle(i, q, l)}
          onOther={(t) => update(i, (a) => ({ ...a, other: t }))}
        />
      ))}
      {replyOpen && (
        <Textarea
          autoFocus
          rows={3}
          value={reply}
          onChange={(e) => setReply(e.target.value)}
          placeholder="Write a reply instead of picking options"
        />
      )}
      <div className="flex items-center gap-2">
        {replyOpen ? (
          <>
            <Button
              variant="andon"
              disabled={!reply.trim() || respond.pending}
              onClick={() => void respond.run({ kind: "question", response: reply.trim() })}
            >
              Send reply
            </Button>
            <Button variant="ghost" onClick={() => setReplyOpen(false)}>
              Back to options
            </Button>
          </>
        ) : (
          <>
            <Button variant="andon" disabled={!complete || respond.pending} onClick={submit}>
              Submit answers
            </Button>
            <Button variant="ghost" onClick={() => setReplyOpen(true)}>
              Reply instead
            </Button>
          </>
        )}
      </div>
    </div>
  );
}

function QuestionBlock({
  q,
  answer,
  onToggle,
  onOther,
}: {
  q: Question;
  answer: Answer;
  onToggle: (label: string) => void;
  onOther: (text: string) => void;
}) {
  const [previewOf, setPreviewOf] = useState<string | null>(null);
  const focused = q.options.find((o) => o.label === (previewOf ?? answer.selected.at(-1)));
  const preview = focused?.preview;

  return (
    <fieldset className="flex flex-col gap-2">
      <legend className="mb-2 flex items-start gap-2">
        <Chip>{q.header}</Chip>
        <span className="text-sm leading-5">{q.question}</span>
      </legend>
      <div className="flex flex-col gap-1">
        {q.options.map((o) => {
          const on = answer.selected.includes(o.label);
          return (
            <button
              key={o.label}
              type="button"
              aria-pressed={on}
              onClick={() => onToggle(o.label)}
              onMouseEnter={() => o.preview && setPreviewOf(o.label)}
              onMouseLeave={() => setPreviewOf(null)}
              onFocus={() => o.preview && setPreviewOf(o.label)}
              className={cx(
                "flex items-start gap-2.5 rounded border px-2.5 py-1.5 text-left",
                on ? "border-andon/60 bg-andon-tint" : "border-line hover:border-line-strong",
              )}
            >
              <Marker on={on} multi={q.multiSelect} />
              <span className="min-w-0">
                <span className="block text-xs font-medium">{o.label}</span>
                {o.description && <span className="block text-2xs text-muted">{o.description}</span>}
              </span>
            </button>
          );
        })}
        <div
          className={cx(
            "flex items-center gap-2.5 rounded border px-2.5 py-1.5",
            answer.otherOn ? "border-andon/60 bg-andon-tint" : "border-line",
          )}
        >
          <button
            type="button"
            aria-pressed={answer.otherOn}
            onClick={() => onToggle(OTHER)}
            className="flex items-center gap-2.5 text-xs font-medium"
          >
            <Marker on={answer.otherOn} multi={q.multiSelect} />
            Other
          </button>
          <input
            value={answer.other}
            onChange={(e) => onOther(e.target.value)}
            onFocus={() => !answer.otherOn && onToggle(OTHER)}
            placeholder="Type your own answer"
            className="h-6 min-w-0 flex-1 bg-transparent text-xs placeholder:text-faint focus:outline-none"
          />
        </div>
      </div>
      {preview && (
        <div className="rounded border border-line bg-sunken p-2">
          <Preview content={preview} />
        </div>
      )}
    </fieldset>
  );
}

function Marker({ on, multi }: { on: boolean; multi: boolean }) {
  return (
    <span
      aria-hidden
      className={cx(
        "mt-0.5 flex size-3.5 shrink-0 items-center justify-center border",
        multi ? "rounded-[3px]" : "rounded-full",
        on ? "border-andon bg-andon" : "border-line-strong",
      )}
    >
      {on && (
        <span className={cx("bg-andon-fg", multi ? "size-1.5 rounded-[1px]" : "size-1.5 rounded-full")} />
      )}
    </span>
  );
}

function QuestionSummary({ interaction, req }: { interaction: Interaction; req: QuestionRequest }) {
  const r = interaction.response?.kind === "question" ? interaction.response : null;
  return (
    <div className="flex flex-col gap-1.5 text-xs">
      {req.questions.map((q) => {
        const a = r?.answers?.[q.question];
        return (
          <div key={q.question} className="flex items-baseline gap-2">
            <Chip>{q.header}</Chip>
            <span className="min-w-0 text-muted">{q.question}</span>
            {a !== undefined && (
              <span className="ml-auto shrink-0 font-medium">{Array.isArray(a) ? a.join(", ") : a}</span>
            )}
          </div>
        );
      })}
      {r?.response && (
        <div className="mt-1 border-l-2 border-line pl-2 whitespace-pre-wrap text-muted">{r.response}</div>
      )}
    </div>
  );
}
