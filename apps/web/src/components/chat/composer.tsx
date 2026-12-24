import { ArrowUp } from "lucide-react";
import { type KeyboardEvent, useLayoutEffect, useRef, useState } from "react";
import { cx } from "../../lib/format";
import { Kbd } from "../ui/bits";

export function Composer({
  onSend,
  disabled,
  placeholder = "Message the agent",
  hint,
}: {
  onSend: (text: string) => Promise<unknown>;
  disabled?: boolean;
  placeholder?: string;
  hint?: string;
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
    <div className="group/composer border-t border-line bg-panel px-4 pt-3 pb-3 la:border-t-0 la:pt-1 lb:border-t-0 lb:pt-1">
      <div
        className={cx(
          "mx-auto flex max-w-[820px] items-end gap-2 rounded-lg border border-line bg-sunken px-3 py-2 focus-within:border-focus la:rounded-[3px] la:border-line-strong lb:border-transparent lb:bg-raised",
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
      <div className="mx-auto mt-1.5 flex max-w-[820px] items-center gap-3 text-2xs text-faint">
        <span className="flex items-center gap-1 transition-opacity lb:opacity-0 lb:group-focus-within/composer:opacity-100">
          <Kbd>Enter</Kbd> send
        </span>
        <span className="flex items-center gap-1 transition-opacity lb:opacity-0 lb:group-focus-within/composer:opacity-100">
          <Kbd>Shift</Kbd>
          <Kbd>Enter</Kbd> new line
        </span>
        {hint && <span className="ml-auto truncate">{hint}</span>}
      </div>
    </div>
  );
}
