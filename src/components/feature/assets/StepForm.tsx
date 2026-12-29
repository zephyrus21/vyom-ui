"use client";

import { useState } from "react";
import { ActionDialog } from "@/components/feature/customers/PaymentForm.tsx";
import { DayField } from "@/components/feature/expenses/PayFields.tsx";
import { FieldNotes, fieldAria, labelClass, selectClass } from "@/components/feature/settings/Field.tsx";
import { onRefused } from "@/components/feature/settings/form.ts";
import { RetryNotice } from "@/components/feature/stock/RetryNotice.tsx";
import { TextBox } from "@/components/feature/stock/TextBox.tsx";
import { useSession } from "@/components/system/SessionProvider.tsx";
import { assetNo, STEPS, type AssetState } from "@/shared/asset-rules.ts";
import type { assetPeople } from "@/shared/asset-schemas.ts";
import { todayIn } from "@/shared/stock-rules.ts";
import type { z } from "zod";
import { CONDITIONS, useNames, whereText, wrap, type AssetDetail } from "./words.ts";

export type StepKind = "give" | "pass" | "back" | "found" | "works" | "bring" | "broken" | "lost" | "gone" | "move";

const STEP: Record<Exclude<StepKind, "move">, { to: AssetState; title: string; submit: string }> = {
  give: { to: "person", title: "Give", submit: "Give" },
  pass: { to: "person", title: "Pass on", submit: "Pass on" },
  back: { to: "shop", title: "Take back", submit: "Take back" },
  found: { to: "shop", title: "Found", submit: "Save" },
  works: { to: "shop", title: "Back in the shop", submit: "Save" },
  bring: { to: "shop", title: "Bring back", submit: "Bring back" },
  broken: { to: "broken", title: "Out of order", submit: "Save" },
  lost: { to: "lost", title: "Lost", submit: "Save" },
  gone: { to: "gone", title: "Gone", submit: "Mark as gone" },
};

const WHYS: [string, string][] = [["", "Choose"], ["scrapped", "Scrapped"], ["given", "Given away"], ["stolen", "Stolen"]];

export const staleText = (submit: string) => `This asset was changed by someone else. It has been read again: check it and press ${submit} again.`;

// One step of an asset: who has it, where it is, or that it is gone. Each with its day, the condition and a note.
export function StepForm({ asset, kind, onClose, onSaved, onStale }: { asset: AssetDetail; kind: StepKind; onClose: () => void; onSaved: () => void; onStale: () => void }) {
  const { me, refresh } = useSession();
  const today = todayIn(me.shop.timezone);
  const last = asset.steps[0]?.onDay;
  const [day, setDay] = useState(today);
  const [condition, setCondition] = useState<string>(asset.condition ?? "");
  const [note, setNote] = useState("");
  const [person, setPerson] = useState("");
  const [why, setWhy] = useState("");
  const others = me.branches.filter((b) => b.id !== asset.branchId);
  const [branchId, setBranchId] = useState(others.length === 1 ? others[0]!.id : "");
  // As it was opened: what differs from this was changed here.
  const [first] = useState(() => ({ day: today, condition: asset.condition ?? "", branchId }));
  const [place, setPlace] = useState("");
  const [errors, setErrors] = useState<{ person?: string; why?: string; branch?: string; day?: string }>({});
  const toPerson = kind === "give" || kind === "pass";
  const { names, error: peopleError, reload: reloadPeople } = useNames<z.infer<typeof assetPeople>>(toPerson ? "/assets/people" : null, (a) => a.people, asset.branchId);
  const people = names.filter((p) => p.id !== asset.personId);

  const step = kind === "move" ? null : STEP[kind];
  const title = step?.title ?? "Move to another branch";
  const submit = step?.submit ?? "Move";
  // Someone else may have moved it on while this was open.
  const possible = step ? STEPS[asset.state].includes(step.to) : asset.state !== "person" && asset.state !== "gone";

  const select = (id: string, label: string, value: string, onChange: (v: string) => void, options: [string, string][], error?: string) => (
    <div className="min-w-0">
      <label htmlFor={id} className={labelClass}>
        {label}
      </label>
      <select id={id} className={selectClass} value={value} onChange={(e) => (onChange(e.target.value), setErrors({}))} {...fieldAria(id, { error })}>
        {options.map(([v, text]) => (
          <option key={v} value={v}>
            {text}
          </option>
        ))}
      </select>
      <FieldNotes id={id} error={error} />
    </div>
  );

  return (
    <ActionDialog<undefined>
      title={`${title} · ${assetNo(asset.no)}`}
      path={`/assets/${asset.id}/${kind === "move" ? "branch" : "step"}`}
      keyed
      check="the asset"
      submit={possible ? submit : null}
      dirty={note !== "" || person !== "" || why !== "" || place !== "" || day !== first.day || condition !== first.condition || branchId !== first.branchId}
      draft={() => {
        const found: typeof errors = {
          ...(toPerson && person === "" && { person: "Choose who it goes to." }),
          ...(kind === "gone" && why === "" && { why: "Say why it is gone." }),
          ...(kind === "move" && branchId === "" && { branch: "Choose the branch." }),
          ...((day === "" || day > today || (last !== undefined && day < last)) && { day: "Choose a day, not in the future and not before the last step." }),
        };
        setErrors(found);
        if (Object.keys(found).length > 0) return null;
        if (!step) return { branchId, place: place.trim(), onDay: day, note: note.trim() };
        return {
          version: asset.version,
          to: step.to,
          onDay: day,
          ...(toPerson && { personId: person }),
          ...(condition !== "" && { condition }),
          note: note.trim(),
          ...(kind === "gone" && { why }),
        };
      }}
      say={(failure) => (failure.code === "ASSET_CHANGED" ? staleText(submit) : undefined)}
      onClose={onClose}
      onRefused={(failure) => {
        onStale();
        if (failure.code !== "ASSET_CHANGED") onRefused(failure, refresh);
      }}
      onSaved={onSaved}
    >
      <p className={`text-[15px] font-semibold text-ink ${wrap}`}>{`${asset.name}. ${whereText(asset)}.`}</p>
      {!possible && <p className="text-[14px] text-ink">{"That is no longer possible from where it is now."}</p>}
      {toPerson && select("step-person", "Given to", person, setPerson, [["", "Choose"], ...people.map((p): [string, string] => [p.id, p.name])], errors.person)}
      {peopleError !== null && <RetryNotice message={`People couldn't be loaded. ${peopleError}`} onRetry={reloadPeople} />}
      {kind === "gone" && select("step-why", "Why?", why, setWhy, WHYS, errors.why)}
      {kind === "move" && (
        <>
          {select("step-branch", "Branch", branchId, setBranchId, [["", "Choose"], ...others.map((b): [string, string] => [b.id, b.name])], errors.branch)}
          <TextBox id="step-place" label="Place there (optional)" autoComplete="off" maxLength={80} value={place} frozen={false} onChange={setPlace} />
        </>
      )}
      <div className="grid grid-cols-2 items-start gap-3">
        <DayField id="step-day" label="Day" value={day} today={today} min={last ?? ""} onChange={(v) => (setDay(v), setErrors({}))} error={errors.day} />
        {step && select("step-condition", "Condition", condition, setCondition, [["", "Not said"], ...CONDITIONS])}
      </div>
      <TextBox id="step-note" label="Note (optional)" autoComplete="off" maxLength={200} value={note} frozen={false} onChange={setNote} />
    </ActionDialog>
  );
}
