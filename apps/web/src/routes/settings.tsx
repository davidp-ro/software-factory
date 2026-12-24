import { type Effort, type RoleDefaults, type Settings, superpowersPlugin } from "@sf/shared";
import { type ReactNode, useMemo, useState } from "react";
import { toast } from "sonner";
import { PageHeader } from "../components/pane";
import { Spinner, StatusText } from "../components/ui/bits";
import { Button } from "../components/ui/button";
import { Input, Switch } from "../components/ui/field";
import { Select } from "../components/ui/select";
import { TagInput } from "../components/ui/tag-input";
import { api } from "../lib/api";
import { useDraft } from "../lib/draft";
import { cx } from "../lib/format";
import { toastError, useDeviceUser, useInstalledPlugins, useModels, useSettings } from "../lib/queries";
import { AppearanceSettings } from "./appearance";
import { WorkspacesSection } from "./workspaces";

const ROLES: { key: keyof Settings["defaults"]; label: string; hint: string }[] = [
  { key: "prep", label: "Prep", hint: "Reads the Linear issue and its context" },
  { key: "discuss", label: "Discuss", hint: "Investigates and answers before any plan" },
  { key: "planning", label: "Planning", hint: "Writes the plan with you" },
  { key: "implement", label: "Implement", hint: "Builds the change and opens the PR" },
  { key: "refinement", label: "Refinement", hint: "Handles CI and review feedback" },
  { key: "review", label: "Review", hint: "Reviews other people's PRs" },
  { key: "chat", label: "Chat", hint: "Answers questions and starts work" },
];

export function SettingsPage() {
  const settings = useSettings();
  // Appearance saves on its own; keeping it out of the draft stops Save from reverting it.
  const general = useMemo(() => {
    const { appearance: _, ...rest } = settings;
    return rest;
  }, [settings]);
  const { draft, set, dirty, patch, reset } = useDraft(general);
  const deviceUser = useDeviceUser();
  const superpowersInstalled = superpowersPlugin(useInstalledPlugins()) !== null;
  const [saving, setSaving] = useState(false);

  const save = async () => {
    setSaving(true);
    try {
      await api.updateSettings(patch);
      toast.success("Settings saved");
    } catch (err) {
      toastError(err);
    } finally {
      setSaving(false);
    }
  };

  return (
    <>
      <PageHeader title="Settings">
        {dirty && <StatusText tone="andon" label="Unsaved changes" />}
        <Button size="sm" variant="ghost" onClick={reset} disabled={!dirty || saving}>
          Discard
        </Button>
        <Button size="sm" variant="primary" onClick={() => void save()} disabled={!dirty || saving}>
          {saving && <Spinner />}
          Save changes
        </Button>
      </PageHeader>
      <div className="min-h-0 flex-1 overflow-y-auto">
        <div className="mx-auto flex max-w-[920px] flex-col px-6 pb-16">
          <Row
            title="Your name"
            description="How agents refer to you in their instructions. Leave empty to use your macOS username."
          >
            <Input
              value={draft.userName}
              onChange={(e) => set("userName", e.target.value)}
              placeholder={deviceUser}
              className="max-w-xs"
            />
          </Row>
          <Row title="Appearance" description="Applies right away and saves automatically.">
            <AppearanceSettings />
          </Row>
          <Row
            title="Models"
            description="Default model and effort per agent role. Items can override these."
          >
            <ModelDefaults value={draft.defaults} onChange={(v) => set("defaults", v)} />
          </Row>
          <Row title="Concurrency" description="How much runs at once, and when background work backs off.">
            <div className="grid grid-cols-2 gap-3">
              <NumberField
                label="Max concurrent turns"
                value={draft.maxConcurrentTurns}
                onChange={(v) => set("maxConcurrentTurns", v)}
                min={1}
              />
              <NumberField
                label="Pause background work above"
                unit="% usage"
                value={draft.pauseBackgroundAbovePct}
                onChange={(v) => set("pauseBackgroundAbovePct", v)}
                min={0}
                max={100}
              />
            </div>
          </Row>
          <Row title="Polling" description="How often GitHub and Linear are checked, in seconds.">
            <div className="grid grid-cols-2 gap-3">
              <NumberField
                label="Review inbox"
                unit="s"
                value={draft.poll.inboxSec}
                onChange={(v) => set("poll", { ...draft.poll, inboxSec: v })}
              />
              <NumberField
                label="Active PRs"
                unit="s"
                value={draft.poll.prHotSec}
                onChange={(v) => set("poll", { ...draft.poll, prHotSec: v })}
              />
              <NumberField
                label="Recent PRs"
                unit="s"
                value={draft.poll.prWarmSec}
                onChange={(v) => set("poll", { ...draft.poll, prWarmSec: v })}
              />
              <NumberField
                label="Idle PRs"
                unit="s"
                value={draft.poll.prColdSec}
                onChange={(v) => set("poll", { ...draft.poll, prColdSec: v })}
              />
            </div>
          </Row>
          <Row title="Batching" description="PR events are grouped before the agent sees them.">
            <div className="grid grid-cols-3 gap-3">
              <NumberField
                label="Quiet window"
                unit="s"
                value={draft.batch.quietSec}
                onChange={(v) => set("batch", { ...draft.batch, quietSec: v })}
              />
              <NumberField
                label="Max wait"
                unit="s"
                value={draft.batch.capSec}
                onChange={(v) => set("batch", { ...draft.batch, capSec: v })}
              />
              <NumberField
                label="Wait for checks"
                unit="s"
                value={draft.batch.checksWaitCapSec}
                onChange={(v) => set("batch", { ...draft.batch, checksWaitCapSec: v })}
              />
            </div>
          </Row>
          <Row title="Loop guards" description="Limits that stop an agent and ask you before it keeps going.">
            <div className="grid grid-cols-3 gap-3">
              <NumberField
                label="Agent replies per thread"
                value={draft.guards.maxAgentRepliesPerThread}
                onChange={(v) => set("guards", { ...draft.guards, maxAgentRepliesPerThread: v })}
              />
              <NumberField
                label="Bot-only batches"
                value={draft.guards.maxBotOnlyBatches}
                onChange={(v) => set("guards", { ...draft.guards, maxBotOnlyBatches: v })}
              />
              <NumberField
                label="Same check failures"
                value={draft.guards.maxSameCheckFailures}
                onChange={(v) => set("guards", { ...draft.guards, maxSameCheckFailures: v })}
              />
            </div>
          </Row>
          <Row
            title="Review with superpowers"
            description="Use superpowers' code review skill for other people's PRs: a separate agent reviews the diff, then the main agent checks what it found. You can change it for each round. The Plugins setting below does not affect this."
          >
            <div className="flex items-center gap-2.5">
              <Switch
                checked={draft.superpowersReviews}
                onChange={(v) => set("superpowersReviews", v)}
                label="Review with superpowers"
                disabled={!superpowersInstalled}
              />
              <span className="text-xs">
                {!superpowersInstalled
                  ? "Install the superpowers plugin in Claude Code to use this"
                  : draft.superpowersReviews
                    ? "On"
                    : "Off"}
              </span>
            </div>
          </Row>
          <Row
            title="Re-request reviews"
            description="After refinement addresses someone's feedback, ask them to review again. People who already approved, or still have a review requested, are left alone."
          >
            <div className="flex items-center gap-2.5">
              <Switch
                checked={draft.rerequestReviews}
                onChange={(v) => set("rerequestReviews", v)}
                label="Re-request reviews"
              />
              <span className="text-xs">{draft.rerequestReviews ? "On" : "Off"}</span>
            </div>
          </Row>
          <Row
            title="Bots"
            description="Which bot comments the refinement agent acts on, and which it ignores."
          >
            <div className="flex flex-col gap-3">
              <Labeled label="Act on">
                <TagInput
                  ariaLabel="Bots to act on"
                  value={draft.bots.actionable}
                  onChange={(v) => set("bots", { ...draft.bots, actionable: v })}
                  placeholder="coderabbitai[bot]"
                />
              </Labeled>
              <Labeled label="Ignore">
                <TagInput
                  ariaLabel="Bots to ignore"
                  value={draft.bots.ignored}
                  onChange={(v) => set("bots", { ...draft.bots, ignored: v })}
                  placeholder="vercel[bot]"
                />
              </Labeled>
            </div>
          </Row>
          <Row title="Plugins" description="Installed Claude Code plugins that agents should not load.">
            <PluginDenylist value={draft.pluginDenylist} onChange={(v) => set("pluginDenylist", v)} />
          </Row>
          <Row
            title="Notifications"
            description="macOS notifications when something needs you, even with this window closed."
          >
            <div className="flex items-center gap-2.5">
              <Switch
                checked={draft.notifications}
                onChange={(v) => set("notifications", v)}
                label="Notifications"
              />
              <span className="text-xs">{draft.notifications ? "On" : "Off"}</span>
            </div>
          </Row>
          <Row title="Public URL" description="Where notification clicks open this app.">
            <Input
              mono
              value={draft.publicUrl}
              onChange={(e) => set("publicUrl", e.target.value)}
              placeholder="http://localhost:4318"
            />
          </Row>
          <WorkspacesSection />
        </div>
      </div>
    </>
  );
}

export function Row({
  title,
  description,
  children,
}: {
  title: string;
  description?: string;
  children: ReactNode;
}) {
  return (
    <section className="grid grid-cols-[220px_minmax(0,1fr)] gap-6 border-b border-line py-5">
      <div>
        <h2 className="text-sm font-semibold">{title}</h2>
        {description && <p className="mt-1 text-xs text-muted">{description}</p>}
      </div>
      <div className="min-w-0">{children}</div>
    </section>
  );
}

function Labeled({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="flex flex-col gap-1">
      <span className="text-xs text-muted">{label}</span>
      {children}
    </div>
  );
}

function NumberField({
  label,
  unit,
  value,
  onChange,
  min = 0,
  max,
}: {
  label: string;
  unit?: string;
  value: number;
  onChange: (v: number) => void;
  min?: number;
  max?: number;
}) {
  return (
    // biome-ignore lint/a11y/noLabelWithoutControl: the input is nested
    <label className="flex flex-col gap-1">
      <span className="text-xs text-muted">{label}</span>
      <span className="flex w-36 items-center gap-1.5">
        <Input
          mono
          type="number"
          min={min}
          max={max}
          value={Number.isFinite(value) ? value : ""}
          onChange={(e) => onChange(e.target.valueAsNumber)}
          className="tabular-nums"
        />
        {unit && <span className="shrink-0 text-2xs whitespace-nowrap text-faint">{unit}</span>}
      </span>
    </label>
  );
}

function ModelDefaults({
  value,
  onChange,
}: {
  value: Settings["defaults"];
  onChange: (v: Settings["defaults"]) => void;
}) {
  const models = useModels();
  const update = (role: keyof Settings["defaults"], next: RoleDefaults) =>
    onChange({ ...value, [role]: next });

  return (
    <div className="overflow-hidden rounded-md border border-line">
      {ROLES.map((r, i) => {
        const cur = value[r.key];
        const efforts = models.find((m) => m.value === cur.model)?.efforts ?? [];
        return (
          <div
            key={r.key}
            className={cx("flex items-center gap-3 px-3 py-2", i > 0 && "border-t border-line")}
          >
            <div className="min-w-0 flex-1">
              <div className="text-xs font-medium">{r.label}</div>
              <div className="truncate text-2xs text-faint">{r.hint}</div>
            </div>
            <Select
              ariaLabel={`${r.label} model`}
              value={cur.model}
              onChange={(model) => {
                const next = models.find((m) => m.value === model)?.efforts ?? [];
                const effort =
                  next.length === 0 || next.includes(cur.effort)
                    ? cur.effort
                    : next.includes("high")
                      ? "high"
                      : next[next.length - 1]!;
                update(r.key, { model, effort });
              }}
              options={models.map((m) => ({ value: m.value, label: m.label }))}
              className="w-40"
            />
            <Select
              ariaLabel={`${r.label} effort`}
              value={efforts.length ? cur.effort : undefined}
              disabled={efforts.length === 0}
              placeholder="n/a"
              onChange={(effort) => update(r.key, { ...cur, effort: effort as Effort })}
              options={efforts.map((e) => ({ value: e, label: e }))}
              className="w-24"
            />
          </div>
        );
      })}
    </div>
  );
}

function PluginDenylist({ value, onChange }: { value: string[]; onChange: (v: string[]) => void }) {
  const installed = useInstalledPlugins();
  const all = [...new Set([...installed, ...value])].sort();
  if (all.length === 0) return <p className="text-xs text-faint">No plugins installed.</p>;
  const toggle = (p: string) => onChange(value.includes(p) ? value.filter((x) => x !== p) : [...value, p]);
  return (
    <div className="flex flex-col gap-2">
      <div className="flex flex-wrap gap-1.5">
        {all.map((p) => {
          const denied = value.includes(p);
          return (
            <button
              key={p}
              type="button"
              aria-pressed={denied}
              onClick={() => toggle(p)}
              title={installed.includes(p) ? undefined : "Not installed"}
              className={cx(
                "inline-flex h-6 items-center gap-1.5 rounded border px-2 font-mono text-2xs",
                denied
                  ? "border-err/40 bg-err-tint text-err line-through decoration-err/50"
                  : "border-line text-muted hover:border-line-strong hover:text-fg",
                !installed.includes(p) && "opacity-60",
              )}
            >
              {p}
            </button>
          );
        })}
      </div>
      <p className="text-2xs text-faint">
        {value.length === 0 ? "All plugins load." : `${value.length} blocked. Click a plugin to toggle it.`}
      </p>
    </div>
  );
}
