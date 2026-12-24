import { tool } from "@anthropic-ai/claude-agent-sdk";
import { z } from "zod";
import { voiceError } from "../agents/voice";
import { updatePrText } from "../github/api";
import { pollItemPrSoon } from "../github/poller";
import { getPrRow, type ItemRow } from "../store";
import { errorMessage } from "../util";

/** The description with the item's Linear link, if it has one, at the end, added once. */
export function withLinearFooter(item: ItemRow, body: string): string {
  if (!item.linear_key) return body.trim();
  const footer = `Linear: ${item.linear_url ?? item.linear_key}`;
  const trimmed = body.trim();
  return trimmed.includes(footer) ? trimmed : `${trimmed}\n\n${footer}`;
}

const text = (t: string, isError = false) => ({
  content: [{ type: "text" as const, text: t }],
  ...(isError ? { isError } : {}),
});

/** Lets the build and refinement agents rewrite their PR's description (and title) once it exists. */
export function prDescriptionTool(itemOf: () => ItemRow | null) {
  return tool(
    "update_pr_description",
    "Replace this item's PR description, and optionally its title, when it no longer matches the change or a reviewer asks for it to change. Read the current text first (`gh pr view <number> --json title,body`) and pass the complete new description; it replaces the old one.",
    {
      body: z.string().min(20).describe("The complete new PR description in markdown"),
      title: z.string().min(5).nullable().describe("A new PR title, or null to keep the current one"),
    },
    async ({ body, title }) => {
      const item = itemOf();
      if (!item?.pr_id) return text("Error: this item has no PR yet.", true);
      const pr = getPrRow(item.pr_id);
      if (pr.state !== "OPEN") return text(`Error: the PR is ${pr.state.toLowerCase()}.`, true);
      if (!pr.node_id) return text("Error: PR node id unknown.", true);
      const voice = voiceError(body, title ?? "");
      if (voice) return text(voice, true);
      try {
        const { url } = await updatePrText(pr.node_id, {
          body: withLinearFooter(item, body),
          ...(title ? { title: title.trim() } : {}),
        });
        pollItemPrSoon(pr.id);
        return text(`Updated the ${title ? "title and description" : "description"} of ${url}.`);
      } catch (err) {
        return text(`Error: ${errorMessage(err)}`, true);
      }
    },
  );
}
