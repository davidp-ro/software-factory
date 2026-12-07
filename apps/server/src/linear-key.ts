const KEYS = /\b([A-Za-z][A-Za-z0-9]{0,9}-\d+)\b/g;

/** Every Linear issue key in the text, uppercased, in order. */
export const linearKeys = (text: string) => [...text.matchAll(KEYS)].map((m) => m[1]!.toUpperCase());

/** The issue key a Linear key or URL refers to. */
export const parseLinearKey = (input: string): string | null => linearKeys(input)[0] ?? null;
