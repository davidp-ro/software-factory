import { X } from "lucide-react";
import { type KeyboardEvent, useState } from "react";

/** Free-form list editor: Enter or comma adds, Backspace on an empty field removes the last entry. */
export function TagInput({
  value,
  onChange,
  placeholder,
  ariaLabel,
}: {
  value: string[];
  onChange: (value: string[]) => void;
  placeholder?: string;
  ariaLabel?: string;
}) {
  const [text, setText] = useState("");

  const commit = () => {
    const parts = text
      .split(",")
      .map((s) => s.trim())
      .filter((s) => s && !value.includes(s));
    if (parts.length) onChange([...value, ...parts]);
    setText("");
  };

  const onKeyDown = (e: KeyboardEvent<HTMLInputElement>) => {
    if (e.key === "Enter" || e.key === ",") {
      e.preventDefault();
      commit();
    } else if (e.key === "Backspace" && !text && value.length) {
      onChange(value.slice(0, -1));
    }
  };

  return (
    <div className="flex min-h-7 flex-wrap items-center gap-1 rounded border border-line bg-sunken px-1 py-1 focus-within:border-focus hover:border-line-strong">
      {value.map((v) => (
        <span
          key={v}
          className="inline-flex h-5 items-center gap-1 rounded-[3px] bg-raised pr-0.5 pl-1.5 font-mono text-2xs"
        >
          {v}
          <button
            type="button"
            aria-label={`Remove ${v}`}
            onClick={() => onChange(value.filter((x) => x !== v))}
            className="rounded p-0.5 text-faint hover:text-fg"
          >
            <X size={10} />
          </button>
        </span>
      ))}
      <input
        value={text}
        aria-label={ariaLabel}
        onChange={(e) => setText(e.target.value)}
        onKeyDown={onKeyDown}
        onBlur={commit}
        placeholder={value.length ? undefined : placeholder}
        className="h-5 min-w-24 flex-1 bg-transparent px-1 font-mono text-2xs placeholder:font-sans placeholder:text-faint focus:outline-none"
      />
    </div>
  );
}
