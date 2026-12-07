import { useNavigate } from "@tanstack/react-router";
import { useEffect, useState } from "react";
import { Spinner } from "../components/ui/bits";
import { Button } from "../components/ui/button";
import { Dialog } from "../components/ui/dialog";
import { Field, Input } from "../components/ui/field";
import { api } from "../lib/api";
import { upsertReview } from "../lib/cache";
import { toastError, useWorkspace } from "../lib/queries";

export function AddPrDialog({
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
  const [pr, setPr] = useState("");
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (open) setPr("");
  }, [open]);

  const submit = async () => {
    if (!pr.trim() || saving) return;
    setSaving(true);
    try {
      const review = await api.addReview({ workspaceId, pr: pr.trim() });
      onOpenChange(false);
      if (review?.id) {
        upsertReview(review);
        void navigate({ to: "/w/$workspaceId/review/$prId", params: { workspaceId, prId: review.id } });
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
          <Button type="submit" variant="primary" disabled={!pr.trim() || saving}>
            {saving && <Spinner />}
            Add PR
          </Button>
        </>
      }
    >
      <Field
        label="Pull request"
        hint={workspace ? `A PR number or URL in ${workspace.ghOwner}/${workspace.ghRepo}` : undefined}
      >
        <Input autoFocus mono value={pr} onChange={(e) => setPr(e.target.value)} placeholder="1234" />
      </Field>
    </Dialog>
  );
}
