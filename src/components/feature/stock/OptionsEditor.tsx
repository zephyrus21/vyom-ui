"use client";

import { useState, type KeyboardEvent } from "react";
import { Plus, X } from "lucide-react";
import { FieldNotes, inputClass, labelClass, secondaryButton } from "@/components/feature/settings/Field.tsx";
import {
  addOption,
  addValue,
  chosenRow,
  removeOption,
  removeValue,
  renameOption,
  renameValue,
  rowName,
  setOptionsOn,
  unfinished,
  willDelete,
  FINISH_OPTIONS,
  type Model,
  type Step,
} from "@/lib/product-model.ts";

export const SWITCH_LABEL = "Comes in sizes, colours or other options";
const MAX_OPTIONS = 3;

// The options (Size, Colour) and their values. Each change goes through the model, so a combination keeps its row.
export function OptionsEditor({
  model,
  typed,
  setTyped,
  error,
  frozen,
  onModel,
}: {
  model: Model;
  typed: Record<string, string>;
  setTyped: (next: Record<string, string>) => void;
  error?: string;
  frozen: boolean;
  onModel: (next: Model) => void;
}) {
  const [message, setMessage] = useState<string | null>(null);
  const run = (step: Step): boolean => {
    if ("error" in step) {
      setMessage(step.error);
      return false;
    }
    setMessage(null);
    onModel(step.model);
    return true;
  };

  // A refused rename puts the old text back in its box, which keeps focus where it was.
  const commitRename = (optionKey: string, valueKey: string, input: HTMLInputElement) => {
    const option = model.options.find((o) => o.key === optionKey);
    const value = option?.values.find((v) => v.key === valueKey);
    if (!option || !value) return;
    // The box holds the stored text: a refusal about something else typed there is over.
    if (input.value.trim() === value.text) return setMessage(null);
    const step = renameValue(model, optionKey, valueKey, input.value);
    if (!run(step)) input.value = value.text;
  };

  const commitAdd = (optionKey: string) => {
    const text = (typed[optionKey] ?? "").trim();
    if (text === "") return;
    if (run(addValue(model, optionKey, text))) setTyped({ ...typed, [optionKey]: "" });
  };

  // The message about unfinished options sits at the first one to finish.
  const errorAt = error === FINISH_OPTIONS ? unfinished(model)?.key : undefined;
  // Moves focus to something that stays, before what was pressed goes away.
  const removeAndFocus = (id: string, next: Model) => {
    if (frozen) return;
    document.getElementById(id)?.focus();
    setMessage(null);
    onModel(next);
  };
  const off = !model.optionsOn;
  const offNote =
    off && willDelete(model).length > 0
      ? `Only one combination will be kept: ${rowName(model, chosenRow(model))}. The others will be deleted. Take out their stock first.`
      : null;
  const enter = (event: KeyboardEvent<HTMLInputElement>, run: () => void) => {
    if (event.key !== "Enter") return;
    event.preventDefault();
    run();
  };

  return (
    <section aria-labelledby="options-title" className="min-w-0 space-y-3">
      <h3 id="options-title" className="sr-only">
        Options
      </h3>
      <label htmlFor="product-options" className="flex min-h-11 items-center justify-between gap-4 text-[15px] font-bold text-ink">
        {SWITCH_LABEL}
        <input
          id="product-options"
          type="checkbox"
          role="switch"
          checked={model.optionsOn}
          aria-disabled={frozen || undefined}
          onChange={(event) => {
            setMessage(null);
            onModel(setOptionsOn(model, event.target.checked));
          }}
          className="h-6 w-11 shrink-0 accent-primary-ink"
        />
      </label>

      {model.optionsOn &&
        model.options.map((option, k) => {
          const name = option.name.trim() || `option ${k + 1}`;
          const here = errorAt === option.key ? error : undefined;
          const noName = here !== undefined && option.name.trim() === "";
          const noValue = here !== undefined && !noName;
          const invalid = (on: boolean) => ({ "aria-invalid": on || undefined, "aria-describedby": on ? `option-error-${option.key}-error` : undefined });
          return (
            <fieldset key={option.key} className="min-w-0 space-y-3 rounded-xl border border-line p-3">
              <div className="flex items-end gap-2">
                <div className="min-w-0 flex-1">
                  <label htmlFor={`option-name-${option.key}`} className={labelClass}>
                    Option name
                  </label>
                  <input
                    id={`option-name-${option.key}`}
                    value={option.name}
                    maxLength={30}
                    readOnly={frozen}
                    {...invalid(noName)}
                    placeholder="Size"
                    onChange={(e) => onModel(renameOption(model, option.key, e.target.value))}
                    className={inputClass}
                  />
                </div>
                <button type="button" aria-label={`Remove option ${name}`} aria-disabled={frozen || undefined} onClick={() => {
                    const near = model.options[k + 1] ?? model.options[k - 1];
                    removeAndFocus(near ? `option-name-${near.key}` : "add-option", removeOption(model, option.key));
                  }} className={secondaryButton}>
                  <X size={18} aria-hidden />
                  Remove option
                </button>
              </div>

              <ul className="flex flex-wrap gap-2">
                {option.values.map((value, i) => (
                  <li key={value.key} className="flex min-w-0 items-center gap-1">
                    <input
                      id={`value-${value.key}`}
                      aria-label={`Value ${i + 1} of ${name}`}
                      defaultValue={value.text}
                      onChange={() => setMessage(null)}
                      maxLength={40}
                      readOnly={frozen}
                      onBlur={(e) => commitRename(option.key, value.key, e.currentTarget)}
                      onKeyDown={(e) => enter(e, () => commitRename(option.key, value.key, e.currentTarget))}
                      className={`${inputClass} w-40 min-w-0`}
                    />
                    {option.values.length > 1 && (
                      <button type="button" aria-label={`Remove value ${value.text} of ${name}`} aria-disabled={frozen || undefined} onClick={() => removeAndFocus(option.values[i + 1] ? `value-${option.values[i + 1]!.key}` : `add-${option.key}`, removeValue(model, option.key, value.key))} className="press flex h-11 w-11 shrink-0 items-center justify-center rounded-control bg-ink/5 text-ink">
                        <X size={18} aria-hidden />
                      </button>
                    )}
                  </li>
                ))}
              </ul>

              <div className="flex items-end gap-2">
                <div className="min-w-0 flex-1">
                  <label htmlFor={`add-${option.key}`} className={labelClass}>
                    {`Add a value to ${name}`}
                  </label>
                  <input
                    id={`add-${option.key}`}
                    aria-label={`Add a value to ${name}`}
                    value={typed[option.key] ?? ""}
                    maxLength={40}
                    readOnly={frozen}
                    {...invalid(noValue)}
                    onChange={(e) => {
                      setMessage(null);
                      setTyped({ ...typed, [option.key]: e.target.value });
                    }}
                    onKeyDown={(e) => enter(e, () => commitAdd(option.key))}
                    onBlur={() => commitAdd(option.key)}
                    className={inputClass}
                  />
                </div>
                <button type="button" aria-disabled={frozen || undefined} onClick={() => commitAdd(option.key)} className={secondaryButton}>
                  <Plus size={18} aria-hidden />
                  Add value
                </button>
              </div>
              {here && <FieldNotes id={`option-error-${option.key}`} error={here} />}
            </fieldset>
          );
        })}

      {model.optionsOn && (
        <button
          id="add-option"
          type="button"
          aria-disabled={frozen || model.options.length >= MAX_OPTIONS}
          onClick={() => model.options.length < MAX_OPTIONS && onModel(addOption(model))}
          className={`${secondaryButton} aria-disabled:opacity-60`}
        >
          <Plus size={18} aria-hidden />
          Add option
        </button>
      )}
      {message && <FieldNotes id="options-message" error={message} />}
      {error && !errorAt && <FieldNotes id="options" error={error} />}
      {offNote && <p className="text-[14px] font-semibold text-ink">{offNote}</p>}
    </section>
  );
}
