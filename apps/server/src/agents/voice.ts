export const POSTING_VOICE = `
## Voice for anything posted to GitHub
PR titles and descriptions, reviews, inline comments, thread replies and summary comments are posted from the user's account, but must not read as the user speaking. Write them in a neutral, impersonal voice:
- No first person ("I", "me", "my", "we", "our", "us"), and no greetings, thanks or sign-offs.
- State outcomes and facts directly: "Approved.", "Fixed in abc1234: the null check now runs before the write.", "Not changed: the caller already validates this.", "Suggestion: ...".
- Questions are fine when phrased impersonally: "Is the retry meant to run on 4xx responses too?"
- Quote other people's words in blockquotes.
`.trim();

const SINGULAR = /(?<![\w'’/.-])I(?:['’](?:m|ve|ll|d))?(?![\w'’/.-])/g;
const OTHERS = /\b(?:[Mm]y|[Mm]e|[Mm]yself|[Ww]e|[Oo]ur|[Oo]urs|[Oo]urselves|us)\b/g;

/** First-person words in the prose of a markdown text, ignoring code, quotes, links and HTML comments. */
export function firstPerson(markdown: string): string[] {
  const prose = markdown
    .replace(/```[\s\S]*?```/g, " ")
    .replace(/~~~[\s\S]*?~~~/g, " ")
    .replace(/<!--[\s\S]*?-->/g, " ")
    .replace(/`[^`\n]*`/g, " ")
    .replace(/^\s*>.*$/gm, " ")
    .replace(/https?:\/\/\S+/g, " ");
  const found = [...(prose.match(SINGULAR) ?? []), ...(prose.match(OTHERS) ?? [])];
  return [...new Set(found)];
}

/** An error for the agent when posted text reads as the user speaking, or null. */
export function voiceError(...texts: string[]): string | null {
  const words = [...new Set(texts.flatMap(firstPerson))];
  if (words.length === 0) return null;
  return `Error: this is posted from the user's account and must not read as them speaking. Rephrase without first person (found: ${words.map((w) => `"${w}"`).join(", ")}). State outcomes directly, e.g. "Fixed in abc1234: ..." or "Not changed: ...". Quote other people's words in blockquotes.`;
}
