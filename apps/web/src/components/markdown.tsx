import { memo } from "react";
import ReactMarkdown, { type Components } from "react-markdown";
import remarkGfm from "remark-gfm";
import { cx } from "../lib/format";

const components: Components = {
  a: ({ node: _node, ...props }) => <a {...props} target="_blank" rel="noreferrer" />,
};

export const Markdown = memo(function Markdown({ text, className }: { text: string; className?: string }) {
  return (
    <div className={cx("md", className)}>
      <ReactMarkdown remarkPlugins={[remarkGfm]} components={components}>
        {text}
      </ReactMarkdown>
    </div>
  );
});

const HTML_START = /^\s*(<!doctype html|<html|<[a-z][a-z0-9-]*[\s>])/i;

/** Renders an agent-provided preview: HTML goes into a script-less sandboxed frame, anything else is markdown. */
export function Preview({ content }: { content: string }) {
  if (HTML_START.test(content)) {
    return (
      <iframe
        title="Preview"
        sandbox=""
        srcDoc={content}
        className="block h-40 w-full resize-y rounded border border-line bg-white"
      />
    );
  }
  return <Markdown text={content} className="text-xs" />;
}

/** Renders `backtick` spans in short single-line text such as titles. */
export function InlineCode({ text }: { text: string }) {
  const parts = text.split(/(`[^`]+`)/g);
  return parts.map((p, i) =>
    p.startsWith("`") && p.endsWith("`") && p.length > 2 ? (
      // biome-ignore lint/suspicious/noArrayIndexKey: parts are positional
      <code key={i} className="rounded-[3px] bg-sunken px-1 font-mono text-[0.92em]">
        {p.slice(1, -1)}
      </code>
    ) : (
      p
    ),
  );
}
