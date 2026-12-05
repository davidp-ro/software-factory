import type { UpdateWorkspaceBody, Workspace } from "@sf/shared";
import { ChevronRight, FolderGit2, Plus } from "lucide-react";
import { Collapsible } from "radix-ui";
import { type ReactNode, useMemo, useState } from "react";
import { toast } from "sonner";
import { Spinner } from "../components/ui/bits";
import { Button } from "../components/ui/button";
import { Dialog } from "../components/ui/dialog";
import { Field, Input, Textarea } from "../components/ui/field";
import { Select } from "../components/ui/select";
import { TagInput } from "../components/ui/tag-input";
import { api } from "../lib/api";
import { useDraft } from "../lib/draft";
import { cx } from "../lib/format";
import { toastError, useAction, useBranches, useWorkspaces } from "../lib/queries";

export function WorkspacesSection() {
  const workspaces = useWorkspaces();
  const [adding, setAdding] = useState(false);
  return (
    <section className="py-5">
      <div className="mb-3 flex items-end gap-3">
        <div>
          <h2 className="text-sm font-semibold">Workspaces</h2>
          <p className="mt-1 text-xs text-muted">
            Local repositories the factory works in. Each item gets its own worktree.
          </p>
        </div>
        <Button size="sm" className="ml-auto" onClick={() => setAdding(true)}>
          <Plus size={13} /> Add workspace
        </Button>
      </div>
      {workspaces.length === 0 ? (
        <div className="rounded-md border border-dashed border-line-strong px-4 py-6 text-center text-xs text-muted">
          Add a local git repository to start items and reviews in it.
        </div>
      ) : (
        <div className="flex flex-col gap-2">
          {workspaces.map((w) => (
            <WorkspaceCard key={w.id} workspace={w} />
          ))}
        </div>
      )}
      <AddWorkspaceDialog open={adding} onOpenChange={setAdding} />
    </section>
  );
}

type Editable = Required<Omit<UpdateWorkspaceBody, "reviewTeamSlug" | "setupScript">> & {
  reviewTeamSlug: string;
  setupScript: string;
};

function editable(w: Workspace): Editable {
  return {
    name: w.name,
    defaultBase: w.defaultBase,
    reviewTeamSlug: w.reviewTeamSlug ?? "",
    setupScript: w.setupScript ?? "",
    copyGlobs: w.copyGlobs,
    allowRules: w.allowRules,
    linearStatusMap: w.linearStatusMap,
  };
}

function WorkspaceCard({ workspace: w }: { workspace: Workspace }) {
  const [open, setOpen] = useState(false);
  return (
    <Collapsible.Root open={open} onOpenChange={setOpen} className="rounded-md border border-line bg-panel">
      <Collapsible.Trigger className="flex w-full items-center gap-3 px-3 py-2.5 text-left hover:bg-raised/60">
        <ChevronRight
          size={13}
          className={cx("shrink-0 text-faint transition-transform", open && "rotate-90")}
        />
        <FolderGit2 size={15} className="shrink-0 text-muted" />
        <span className="text-sm font-medium">{w.name}</span>
        <span className="font-mono text-2xs text-muted">
          {w.ghOwner}/{w.ghRepo}
        </span>
        <span className="ml-auto min-w-0 truncate font-mono text-2xs text-faint">{w.repoPath}</span>
      </Collapsible.Trigger>
      <Collapsible.Content className="border-t border-line">
        <WorkspaceEditor workspace={w} />
      </Collapsible.Content>
    </Collapsible.Root>
  );
}

function WorkspaceEditor({ workspace: w }: { workspace: Workspace }) {
  const source = useMemo(() => editable(w), [w]);
  const { draft, set, dirty, reset } = useDraft(source);
  const branches = useBranches(w.id);
  const [saving, setSaving] = useState(false);
  const [deleting, setDeleting] = useState(false);

  const save = async () => {
    const before = source;
    const body: UpdateWorkspaceBody = {};
    if (draft.name !== before.name) body.name = draft.name;
    if (draft.defaultBase !== before.defaultBase) body.defaultBase = draft.defaultBase;
    if (draft.reviewTeamSlug !== before.reviewTeamSlug)
      body.reviewTeamSlug = draft.reviewTeamSlug.trim() || null;
    if (draft.setupScript !== before.setupScript)
      body.setupScript = draft.setupScript.trim() ? draft.setupScript : null;
    if (JSON.stringify(draft.copyGlobs) !== JSON.stringify(before.copyGlobs))
      body.copyGlobs = draft.copyGlobs;
    if (JSON.stringify(draft.allowRules) !== JSON.stringify(before.allowRules))
      body.allowRules = draft.allowRules;
    if (JSON.stringify(draft.linearStatusMap) !== JSON.stringify(before.linearStatusMap)) {
      body.linearStatusMap = draft.linearStatusMap;
    }
    setSaving(true);
    try {
      await api.updateWorkspace(w.id, body);
      toast.success(`Saved ${draft.name}`);
    } catch (err) {
      toastError(err);
    } finally {
      setSaving(false);
    }
  };

  const branchOptions = (branches.data ?? [w.defaultBase]).map((b) => ({ value: b, label: b }));

  return (
    <div className="flex flex-col gap-4 px-4 py-4">
      <div className="grid grid-cols-2 gap-4">
        <Field label="Name">
          <Input value={draft.name} onChange={(e) => set("name", e.target.value)} />
        </Field>
        <Field label="Default base branch">
          <Select
            mono
            value={draft.defaultBase}
            onChange={(v) => set("defaultBase", v)}
            options={branchOptions}
            ariaLabel="Default base branch"
          />
        </Field>
        <Field
          label="Review team"
          hint={
            w.ownerIsOrg
              ? "GitHub team slug whose review requests show up in Review"
              : "Only organizations have teams"
          }
        >
          <Input
            mono
            value={draft.reviewTeamSlug}
            disabled={!w.ownerIsOrg}
            onChange={(e) => set("reviewTeamSlug", e.target.value)}
            placeholder="engineering"
          />
        </Field>
        <div className="grid grid-cols-2 gap-3">
          <Field label="Linear status when started">
            <Input
              value={draft.linearStatusMap.started}
              onChange={(e) => set("linearStatusMap", { ...draft.linearStatusMap, started: e.target.value })}
              placeholder="In Progress"
            />
          </Field>
          <Field label="Linear status in review">
            <Input
              value={draft.linearStatusMap.review}
              onChange={(e) => set("linearStatusMap", { ...draft.linearStatusMap, review: e.target.value })}
              placeholder="In Review"
            />
          </Field>
        </div>
      </div>
      <Field label="Setup script" hint="Runs in each new worktree, from the worktree root">
        <Textarea
          mono
          rows={3}
          value={draft.setupScript}
          onChange={(e) => set("setupScript", e.target.value)}
          placeholder="pnpm install"
        />
      </Field>
      <Block label="Copy into worktrees" hint="Untracked files to copy from the main checkout, as globs">
        <TagInput
          ariaLabel="Copy globs"
          value={draft.copyGlobs}
          onChange={(v) => set("copyGlobs", v)}
          placeholder=".env.local"
        />
      </Block>
      <Block
        label="Allowed commands"
        hint="Permission rules agents can use without asking, like Bash(pnpm test:*)"
      >
        <TagInput
          ariaLabel="Allow rules"
          value={draft.allowRules}
          onChange={(v) => set("allowRules", v)}
          placeholder="Bash(pnpm test:*)"
        />
      </Block>
      <div className="flex items-center gap-2 border-t border-line pt-3">
        <Button variant="danger" onClick={() => setDeleting(true)}>
          Delete workspace
        </Button>
        <span className="ml-auto" />
        <Button variant="ghost" onClick={reset} disabled={!dirty || saving}>
          Discard
        </Button>
        <Button variant="primary" onClick={() => void save()} disabled={!dirty || saving}>
          {saving && <Spinner />}
          Save workspace
        </Button>
      </div>
      <DeleteWorkspaceDialog workspace={w} open={deleting} onOpenChange={setDeleting} />
    </div>
  );
}

function Block({ label, hint, children }: { label: string; hint?: string; children: ReactNode }) {
  return (
    <div className="flex flex-col gap-1">
      <span className="text-xs font-medium">{label}</span>
      {children}
      {hint && <span className="text-2xs text-muted">{hint}</span>}
    </div>
  );
}

function AddWorkspaceDialog({ open, onOpenChange }: { open: boolean; onOpenChange: (o: boolean) => void }) {
  const [repoPath, setRepoPath] = useState("");
  const [name, setName] = useState("");
  const add = useAction(() =>
    api.createWorkspace({ repoPath: repoPath.trim(), name: name.trim() || undefined }),
  );

  const submit = async () => {
    if (!repoPath.trim()) return;
    if (await add.run()) {
      toast.success("Workspace added");
      setRepoPath("");
      setName("");
      onOpenChange(false);
    }
  };

  return (
    <Dialog
      open={open}
      onOpenChange={onOpenChange}
      title="Add workspace"
      description="Point at a local clone. The GitHub repository is read from its remote."
      onSubmit={() => void submit()}
      footer={
        <>
          <Button variant="ghost" onClick={() => onOpenChange(false)}>
            Cancel
          </Button>
          <Button type="submit" variant="primary" disabled={!repoPath.trim() || add.pending}>
            {add.pending && <Spinner />}
            Add workspace
          </Button>
        </>
      }
    >
      <Field label="Repository path">
        <Input
          autoFocus
          mono
          value={repoPath}
          onChange={(e) => setRepoPath(e.target.value)}
          placeholder="~/Developer/acme/web"
        />
      </Field>
      <Field label="Name" hint="Defaults to the folder name">
        <Input value={name} onChange={(e) => setName(e.target.value)} />
      </Field>
    </Dialog>
  );
}

function DeleteWorkspaceDialog({
  workspace: w,
  open,
  onOpenChange,
}: {
  workspace: Workspace;
  open: boolean;
  onOpenChange: (o: boolean) => void;
}) {
  const del = useAction(() => api.deleteWorkspace(w.id), `Deleted ${w.name}`);
  return (
    <Dialog
      open={open}
      onOpenChange={onOpenChange}
      title={`Delete ${w.name}?`}
      description="The factory forgets this repository. Your local clone is not touched."
      onSubmit={() => void del.run().then((ok) => ok && onOpenChange(false))}
      footer={
        <>
          <Button variant="ghost" onClick={() => onOpenChange(false)}>
            Cancel
          </Button>
          <Button type="submit" variant="danger" disabled={del.pending}>
            Delete workspace
          </Button>
        </>
      }
    >
      <p className="font-mono text-xs text-muted">{w.repoPath}</p>
    </Dialog>
  );
}
