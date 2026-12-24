import { ArrowUp } from "lucide-react";
import { type KeyboardEvent, useEffect, useLayoutEffect, useRef, useState } from "react";
import { cx } from "../../lib/format";
import { Kbd } from "../ui/bits";

export function Composer({
  onSend,
  disabled,
  placeholder = "Message the agent",
  hint,
  insert,
}: {
  onSend: (text: string) => Promise<unknown>;
  disabled?: boolean;
  placeholder?: string;
  hint?: string;
  /** Text put in the box from elsewhere on the page; a new one takes the place of the last. */
  insert?: { text: string } | null;
}) {
  const [text, setText] = useState("");
  const [sending, setSending] = useState(false);
  const ref = useRef<HTMLTextAreaElement>(null);

  // biome-ignore lint/correctness/useExhaustiveDependencies: resize whenever the text changes
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    el.style.height = "auto";
    el.style.height = `${Math.min(el.scrollHeight, 240)}px`;
  }, [text]);

  const inserted = useRef("");
  useEffect(() => {
    if (!insert) return;
    const last = inserted.current;
    inserted.current = insert.text;
    setText((t) => {
      if (last && t.includes(last)) return t.replace(last, () => insert.text);
      return t.trim() ? `${t.trimEnd()}\n\n${insert.text}` : insert.text;
    });
    ref.current?.focus();
  }, [insert]);

  const send = async () => {
    const value = text.trim();
    if (!value || sending || disabled) return;
    setSending(true);
    try {
      await onSend(value);
      setText("");
    } catch {
      // the caller reports the error; keep the draft
    } finally {
      setSending(false);
      ref.current?.focus();
    }
  };

  const onKeyDown = (e: KeyboardEvent<HTMLTextAreaElement>) => {
    if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing) {
      e.preventDefault();
      void send();
    }
  };

  return (
    <div className="mx-auto w-full max-w-[820px] px-5 pt-1 pb-3">
      <div
        className={cx(
          "flex items-end gap-2 rounded-md border border-line-strong bg-sunken px-3 py-2 focus-within:border-focus",
          disabled && "opacity-60",
        )}
      >
        <textarea
          ref={ref}
          data-composer
          rows={1}
          value={text}
          disabled={disabled}
          onChange={(e) => setText(e.target.value)}
          onKeyDown={onKeyDown}
          placeholder={placeholder}
          aria-label={placeholder}
          className="max-h-60 min-h-[22px] flex-1 resize-none bg-transparent text-sm leading-[22px] text-fg placeholder:text-faint focus:outline-none"
        />
        <button
          type="button"
          onClick={() => void send()}
          disabled={!text.trim() || sending || disabled}
          aria-label="Send"
          className="flex size-7 shrink-0 items-center justify-center rounded-md bg-fg text-ground disabled:opacity-30"
        >
          <ArrowUp size={15} />
        </button>
      </div>
      <div className="mt-1.5 flex items-center gap-3 text-2xs text-faint">
        <span className="flex items-center gap-1">
          <Kbd>Enter</Kbd> send
        </span>
        <span className="flex items-center gap-1">
          <Kbd>Shift</Kbd>
          <Kbd>Enter</Kbd> new line
        </span>
        {hint && <span className="ml-auto truncate">{hint}</span>}
      </div>
    </div>
  );
}
