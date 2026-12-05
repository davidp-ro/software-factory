import type { PrSnapshot } from "../github/api";

const who = (a: { login: string } | null) => (a ? `@${a.login}` : "(deleted user)");
const day = (iso: string | null | undefined) => (iso ? iso.slice(0, 16).replace("T", " ") : "?");
const quote = (body: string) =>
  body
    .trim()
    .split("\n")
    .map((l) => `> ${l}`)
    .join("\n");

/** The PR conversation as markdown, so review sessions never need GitHub access of their own. */
export function formatDiscussion(snap: PrSnapshot): string {
  const parts: string[] = [`# Discussion on ${snap.url}`];

  const reviews = snap.reviews.nodes.filter((r) => r.state !== "PENDING");
  if (reviews.length) {
    parts.push(
      "## Reviews",
      ...reviews.map(
        (r) =>
          `### ${who(r.author)} - ${r.state} (${day(r.submittedAt)})${r.body.trim() ? `\n${quote(r.body)}` : ""}`,
      ),
    );
  }

  const threads = snap.reviewThreads.nodes;
  if (threads.length) {
    parts.push(
      "## Review threads",
      ...threads.map((t) => {
        const flags = [t.isResolved ? "resolved" : "open", t.isOutdated ? "outdated" : null]
          .filter(Boolean)
          .join(", ");
        const comments = t.comments.nodes.map(
          (c) => `**${who(c.author)}** (${day(c.publishedAt ?? c.createdAt)}):\n${quote(c.body)}`,
        );
        return `### ${t.path}:${t.line ?? t.originalLine ?? "?"} (${flags})\n${comments.join("\n\n")}`;
      }),
    );
  }

  const comments = snap.comments.nodes.filter((c) => !c.isMinimized);
  if (comments.length) {
    parts.push(
      "## Conversation",
      ...comments.map(
        (c) => `**${who(c.author)}** (${day(c.publishedAt ?? c.createdAt)}):\n${quote(c.body)}`,
      ),
    );
  }

  if (parts.length === 1) parts.push("(no reviews or comments yet)");
  return `${parts.join("\n\n")}\n`;
}
