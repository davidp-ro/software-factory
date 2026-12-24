import { START_MODES, type StartMode } from "@sf/shared";
import { useNavigate } from "@tanstack/react-router";
import { type KeyboardEvent, useEffect, useState } from "react";
import { Spinner } from "../components/ui/bits";
import { Button } from "../components/ui/button";
import { Dialog } from "../components/ui/dialog";
import { Field, Input, Switch, Textarea } from "../components/ui/field";
import { Segmented } from "../components/ui/segmented";
import { Select } from "../components/ui/select";
import { api } from "../lib/api";
import { upsertItem } from "../lib/cache";
import { toastError, useBranches, useWorkspace } from "../lib/queries";
import { MODE_LABEL } from "../lib/status";

type Source = "ticket" | "described";

/** A ticket is work to get done; described work may be just a question. */
const DEFAULTS: Record<Source, { startIn: StartMode; autoAdvance: boolean }> = {
  ticket: { startIn: "planning", autoAdvance: true },
  described: { startIn: "discuss", autoAdvance: false },
};

const START_HINT: Record<StartMode, string> = {
  discuss: "The agent investigates and answers. It goes no further until you say so.",
  planning: "The agent explores the code, asks questions and writes a plan for you to approve.",
};

export function NewItemDialog({
  workspaceId,
  open,
  onOpenChange,
}: {
  workspaceId: string;
  open: boolean;
  onOpenChange: (open: boolean) => void;
}) {
  const workspace = useWorkspace(workspaceId);
  const navigate = useNavigate();
  const [source, setSource] = useState<Source>("ticket");
  const [linear, setLinear] = useState("");
  const [description, setDescription] = useState("");
  const [picked, setPicked] = useState<{ startIn?: StartMode; autoAdvance?: boolean }>({});
  const [base, setBase] = useState<string | undefined>();
  const [saving, setSaving] = useState(false);
  const branches = useBranches(open ? workspaceId : undefined);

  useEffect(() => {
    if (!open) return;
    setLinear("");
    setDescription("");
    setPicked({});
  }, [open]);

  const defaultBase = workspace?.defaultBase;
  useEffect(() => {
    if (open) setBase(defaultBase);
  }, [open, defaultBase]);

  const branchOptions = (branches.data ?? (workspace ? [workspace.defaultBase] : [])).map((b) => ({
    value: b,
    label: b,
    hint: b === workspace?.defaultBase ? "default" : undefined,
  }));

  const { startIn, autoAdvance } = { ...DEFAULTS[source], ...picked };
  const ready = source === "ticket" ? linear.trim() !== "" : description.trim() !== "";

  const submit = async () => {
    if (!ready || saving) return;
    setSaving(true);
    try {
      const item = await api.createItem({
        workspaceId,
        ...(source === "ticket" ? { linear: linear.trim() } : {}),
        ...(description.trim() ? { description: description.trim() } : {}),
        startIn,
        autoAdvance,
        baseBranch: base,
      });
      onOpenChange(false);
      if (item?.id) {
        upsertItem(item);
        void navigate({ to: "/w/$workspaceId/implement/$itemId", params: { workspaceId, itemId: item.id } });
      }
    } catch (err) {
      toastError(err);
    } finally {
      setSaving(false);
    }
  };

  const submitOnCmdEnter = (e: KeyboardEvent) => {
    if (e.key !== "Enter" || !(e.metaKey || e.ctrlKey)) return;
    e.preventDefault();
    void submit();
  };

  return (
    <Dialog
      size="lg"
      open={open}
      onOpenChange={onOpenChange}
      title="New item"
      description={`The agent works in its own worktree in ${workspace?.name ?? "this workspace"}.`}
      onSubmit={() => void submit()}
      footer={
        <>
          <Button variant="ghost" onClick={() => onOpenChange(false)}>
            Cancel
          </Button>
          <Button type="submit" variant="primary" disabled={!ready || saving}>
            {saving && <Spinner />}
            Start item
          </Button>
        </>
      }
    >
      <Segmented<Source>
        label="Start from"
        value={source}
        onChange={setSource}
        options={[
          { value: "ticket", label: "Linear issue" },
          { value: "described", label: "Describe it" },
        ]}
      />
      {source === "ticket" ? (
        <>
          <Field label="Linear issue" hint="An issue key like ENG-123, or the issue URL">
            <Input
              autoFocus
              mono
              value={linear}
              onChange={(e) => setLinear(e.target.value)}
              placeholder="ENG-123"
            />
          </Field>
          <Field label="Note for the agent (optional)">
            <Textarea
              rows={5}
              className="text-sm"
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              onKeyDown={submitOnCmdEnter}
              placeholder="Just tell me what this would touch"
            />
          </Field>
        </>
      ) : (
        <Field label="What should the agent look into or build?">
          <Textarea
            autoFocus
            rows={12}
            className="text-sm"
            value={description}
            onChange={(e) => setDescription(e.target.value)}
            onKeyDown={submitOnCmdEnter}
            placeholder="The export button does nothing in Safari. Find out why before we change anything."
          />
        </Field>
      )}
      <div className="grid gap-x-8 gap-y-4 sm:grid-cols-2">
        <div className="flex flex-col gap-1">
          <span className="text-xs font-medium">Start in</span>
          <Segmented<StartMode>
            label="Start in"
            value={startIn}
            onChange={(v) => setPicked({ ...picked, startIn: v })}
            options={START_MODES.map((m) => ({ value: m, label: MODE_LABEL[m] }))}
          />
          <span className="text-2xs text-muted">{START_HINT[startIn]}</span>
        </div>
        <Field label="Base branch">
          <Select
            mono
            value={base}
            onChange={setBase}
            options={branchOptions}
            ariaLabel="Base branch"
            placeholder={branches.isPending ? "Loading branches" : "Pick a branch"}
          />
        </Field>
        <div className="flex items-start gap-3 sm:col-span-2">
          <Switch
            label="Auto-advance"
            checked={autoAdvance}
            onChange={(v) => setPicked({ ...picked, autoAdvance: v })}
          />
          <div className="flex flex-col gap-0.5">
            <span className="text-xs font-medium">Auto-advance</span>
            <span className="text-2xs text-muted">
              {autoAdvance
                ? "Once you approve a plan, it is built, the PR opens and its feedback is handled."
                : "Every stage waits for you: nothing is built, opened as a PR or refined until you say so."}
            </span>
          </div>
        </div>
      </div>
    </Dialog>
  );
}
