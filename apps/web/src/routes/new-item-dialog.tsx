import { useNavigate } from "@tanstack/react-router";
import { useEffect, useState } from "react";
import { Spinner } from "../components/ui/bits";
import { Button } from "../components/ui/button";
import { Dialog } from "../components/ui/dialog";
import { Field, Input } from "../components/ui/field";
import { Select } from "../components/ui/select";
import { api } from "../lib/api";
import { upsertItem } from "../lib/cache";
import { toastError, useBranches, useWorkspace } from "../lib/queries";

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
  const [linear, setLinear] = useState("");
  const [base, setBase] = useState<string | undefined>();
  const [saving, setSaving] = useState(false);
  const branches = useBranches(open ? workspaceId : undefined);

  useEffect(() => {
    if (open) setLinear("");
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

  const submit = async () => {
    if (!linear.trim() || saving) return;
    setSaving(true);
    try {
      const item = await api.createItem({ workspaceId, linear: linear.trim(), baseBranch: base });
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

  return (
    <Dialog
      open={open}
      onOpenChange={onOpenChange}
      title="New item"
      description={`The factory reads the Linear issue, sets up a worktree in ${workspace?.name ?? "this workspace"} and starts planning.`}
      onSubmit={() => void submit()}
      footer={
        <>
          <Button variant="ghost" onClick={() => onOpenChange(false)}>
            Cancel
          </Button>
          <Button type="submit" variant="primary" disabled={!linear.trim() || saving}>
            {saving && <Spinner />}
            Start item
          </Button>
        </>
      }
    >
      <Field label="Linear issue" hint="An issue key like ENG-123, or the issue URL">
        <Input
          autoFocus
          mono
          value={linear}
          onChange={(e) => setLinear(e.target.value)}
          placeholder="ENG-123"
        />
      </Field>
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
    </Dialog>
  );
}
