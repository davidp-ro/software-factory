import { useNavigate } from "@tanstack/react-router";
import { useEffect, useState } from "react";
import { Spinner } from "../components/ui/bits";
import { Button } from "../components/ui/button";
import { Dialog } from "../components/ui/dialog";
import { Field, Input } from "../components/ui/field";
import { Select } from "../components/ui/select";
import { api } from "../lib/api";
import { upsertItem } from "../lib/cache";
import { toastError, useBranches, useWorkspaces } from "../lib/queries";

export function NewItemDialog({
  open,
  onOpenChange,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
}) {
  const workspaces = useWorkspaces();
  const navigate = useNavigate();
  const [workspaceId, setWorkspaceId] = useState<string | undefined>(workspaces[0]?.id);
  const [linear, setLinear] = useState("");
  const [base, setBase] = useState<string | undefined>();
  const [saving, setSaving] = useState(false);
  const workspace = workspaces.find((w) => w.id === workspaceId);
  const branches = useBranches(open ? workspaceId : undefined);

  const firstWorkspace = workspaces[0]?.id;
  useEffect(() => {
    if (open) {
      setLinear("");
      setWorkspaceId((id) => id ?? firstWorkspace);
    }
  }, [open, firstWorkspace]);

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
    if (!workspaceId || !linear.trim() || saving) return;
    setSaving(true);
    try {
      const item = await api.createItem({ workspaceId, linear: linear.trim(), baseBranch: base });
      onOpenChange(false);
      if (item?.id) {
        upsertItem(item);
        void navigate({ to: "/implement/$itemId", params: { itemId: item.id } });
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
      description="The factory reads the Linear issue, sets up a worktree and starts planning."
      onSubmit={() => void submit()}
      footer={
        <>
          <Button variant="ghost" onClick={() => onOpenChange(false)}>
            Cancel
          </Button>
          <Button type="submit" variant="primary" disabled={!workspaceId || !linear.trim() || saving}>
            {saving && <Spinner />}
            Start item
          </Button>
        </>
      }
    >
      {workspaces.length === 0 ? (
        <p className="text-xs text-muted">Add a workspace in Settings first.</p>
      ) : (
        <>
          <Field label="Workspace">
            <Select
              value={workspaceId}
              onChange={setWorkspaceId}
              options={workspaces.map((w) => ({
                value: w.id,
                label: w.name,
                hint: `${w.ghOwner}/${w.ghRepo}`,
              }))}
              ariaLabel="Workspace"
            />
          </Field>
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
        </>
      )}
    </Dialog>
  );
}
