import type { Effort, RoleDefaults } from "@sf/shared";
import { useModels } from "../lib/queries";
import { Select } from "./ui/select";

/** Model and effort pickers for one agent; an effort the new model lacks falls back to high or its top level. */
export function ModelEffort({
  model,
  effort,
  defaults,
  onChange,
}: {
  model: string;
  effort: Effort;
  defaults: RoleDefaults;
  onChange: (body: { model?: string; effort?: Effort }) => void;
}) {
  const models = useModels();
  const option = models.find((m) => m.value === model);

  const setModel = (value: string) => {
    const efforts = models.find((m) => m.value === value)?.efforts ?? [];
    const body: { model: string; effort?: Effort } = { model: value };
    if (efforts.length > 0 && !efforts.includes(effort)) {
      body.effort = efforts.includes("high") ? "high" : efforts[efforts.length - 1];
    }
    onChange(body);
  };

  return (
    <div className="flex items-center gap-1.5">
      <Select
        size="xs"
        ariaLabel="Model"
        value={model}
        onChange={setModel}
        options={models.map((m) => ({
          value: m.value,
          label: m.label,
          hint: m.value === defaults.model ? "default" : undefined,
        }))}
        className="w-36"
      />
      {option && option.efforts.length > 0 && (
        <Select
          size="xs"
          ariaLabel="Effort"
          value={effort}
          onChange={(v) => onChange({ effort: v as Effort })}
          options={option.efforts.map((e) => ({
            value: e,
            label: e,
            hint: e === defaults.effort ? "default" : undefined,
          }))}
          className="w-24"
        />
      )}
    </div>
  );
}
