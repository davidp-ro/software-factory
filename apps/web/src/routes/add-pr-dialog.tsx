import { useNavigate } from "@tanstack/react-router";
import { useEffect, useState } from "react";
import { Spinner } from "../components/ui/bits";
import { Button } from "../components/ui/button";
import { Dialog } from "../components/ui/dialog";
import { Field, Input } from "../components/ui/field";
import { Select } from "../components/ui/select";
import { api } from "../lib/api";
import { upsertReview } from "../lib/cache";
import { toastError, useWorkspaces } from "../lib/queries";

export function AddPrDialog({
  open,
  onOpenChange,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
}) {
  const workspaces = useWorkspaces();
  const navigate = useNavigate();
  const [workspaceId, setWorkspaceId] = useState<string | undefined>(workspaces[0]?.id);
  const [pr, setPr] = useState("");
  const [saving, setSaving] = useState(false);

  const firstWorkspace = workspaces[0]?.id;
  useEffect(() => {
    if (open) {
      setPr("");
      setWorkspaceId((id) => id ?? firstWorkspace);
    }
  }, [open, firstWorkspace]);

  // A pasted URL picks its workspace
  const onPrChange = (value: string) => {
    setPr(value);
    const m = value.match(/github\.com\/([^/]+)\/([^/]+)\/pull\/\d+/);
    if (!m) return;
    const ws = workspaces.find(
      (w) =>
        w.ghOwner.toLowerCase() === m[1]?.toLowerCase() && w.ghRepo.toLowerCase() === m[2]?.toLowerCase(),
    );
    if (ws) setWorkspaceId(ws.id);
  };

  const submit = async () => {
    if (!workspaceId || !pr.trim() || saving) return;
    setSaving(true);
    try {
      const review = await api.addReview({ workspaceId, pr: pr.trim() });
      onOpenChange(false);
      if (review?.id) {
        upsertReview(review);
        void navigate({ to: "/review/$prId", params: { prId: review.id } });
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
      title="Add a pull request"
      description="It joins the review list. Nothing runs until you start a review."
      onSubmit={() => void submit()}
      footer={
        <>
          <Button variant="ghost" onClick={() => onOpenChange(false)}>
            Cancel
          </Button>
          <Button type="submit" variant="primary" disabled={!workspaceId || !pr.trim() || saving}>
            {saving && <Spinner />}
            Add PR
          </Button>
        </>
      }
    >
      <Field label="Workspace">
        <Select
          value={workspaceId}
          onChange={setWorkspaceId}
          options={workspaces.map((w) => ({ value: w.id, label: w.name, hint: `${w.ghOwner}/${w.ghRepo}` }))}
          ariaLabel="Workspace"
        />
      </Field>
      <Field label="Pull request" hint="A PR number, or the PR URL">
        <Input autoFocus mono value={pr} onChange={(e) => onPrChange(e.target.value)} placeholder="1234" />
      </Field>
    </Dialog>
  );
}
