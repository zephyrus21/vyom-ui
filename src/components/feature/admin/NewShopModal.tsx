"use client";

import { useEffect, useRef, useState, type FormEvent } from "react";
import { Loader2 } from "lucide-react";
import { FieldNotes, TextField, fieldAria, labelClass, primaryButton, secondaryButton } from "@/components/feature/settings/Field.tsx";
import { type Errors } from "@/components/feature/settings/form.ts";
import { PasswordField } from "@/components/feature/settings/PasswordField.tsx";
import { Modal } from "@/components/ui/Modal.tsx";
import { ApiError, api, messageOf } from "@/lib/api.ts";
import { suggestSlug } from "@/lib/slug.ts";
import { createShopBody } from "@/shared/schemas.ts";
import { STARTER_KEYS, STARTER_LISTS, type StarterKey } from "@/shared/starter-lists.ts";
import { LoginLink } from "./LoginLink.tsx";
import { leaveIfSignedOut } from "./session.ts";

type Values = {
  name: string;
  slug: string;
  branchName: string;
  branchCode: string;
  ownerName: string;
  ownerUserId: string;
  password: string;
  starter: StarterKey;
};
type Field = keyof Values;

const EMPTY: Values = { name: "", slug: "", branchName: "", branchCode: "", ownerName: "", ownerUserId: "", password: "", starter: STARTER_KEYS[0] };
const STARTER_HINT = "Only fills in the first categories and units. The Owner can change them.";
const selectClass = "w-full min-h-11 min-w-0 rounded-xl border-[1.5px] border-line bg-panel px-3.5 py-3 text-base text-ink outline-none focus:border-primary";

// The schema's nested paths, joined with dots, mapped to the field that shows each message.
const FIELD_OF_PATH: Record<string, Field> = {
  name: "name",
  slug: "slug",
  "branch.name": "branchName",
  "branch.code": "branchCode",
  "owner.name": "ownerName",
  "owner.userId": "ownerUserId",
  "owner.password": "password",
};

function errorsOf(error: { issues: { path: PropertyKey[]; message: string }[] }): Errors {
  const out: Errors = {};
  for (const issue of error.issues) {
    const key = FIELD_OF_PATH[issue.path.map(String).join(".")];
    if (key) out[key] ??= issue.message;
  }
  return out;
}

// Creates a shop, its first branch and its Owner in one request. The password is kept while the dialog is open and
// dropped once the shop exists; closing the dialog unmounts this, so nothing typed survives it.
export function NewShopModal({ onClose, onCreated }: { onClose: () => void; onCreated: () => void }) {
  const [values, setValues] = useState<Values>(EMPTY);
  // Until the code is typed by hand, it follows the name.
  const [codeEdited, setCodeEdited] = useState(false);
  const [errors, setErrors] = useState<Errors>({});
  const [formError, setFormError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [created, setCreated] = useState<{ name: string; slug: string; userId: string } | null>(null);
  const inFlight = useRef(false);
  const createdRef = useRef<HTMLParagraphElement>(null);

  // Typing in a field clears that field's message.
  const set = (patch: Partial<Values>) => {
    setValues((current) => ({ ...current, ...patch }));
    setErrors((current) => {
      const next = { ...current };
      for (const key of Object.keys(patch) as Field[]) delete next[key];
      return next;
    });
  };

  const onName = (name: string) => set({ name, ...(codeEdited ? {} : { slug: suggestSlug(name) }) });
  const onCode = (slug: string) => {
    setCodeEdited(true);
    set({ slug });
  };

  const onSubmit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (inFlight.current) return;
    setFormError(null);
    const parsed = createShopBody.safeParse({
      name: values.name,
      slug: values.slug,
      branch: { name: values.branchName, code: values.branchCode },
      owner: { name: values.ownerName, userId: values.ownerUserId, password: values.password },
      starter: values.starter,
    });
    if (!parsed.success) {
      setErrors(errorsOf(parsed.error));
      return;
    }
    inFlight.current = true;
    setBusy(true);
    setErrors({});
    try {
      await api<{ id: string }>("POST", "/platform/shops", parsed.data);
      setValues((current) => ({ ...current, password: "" }));
      setCreated({ name: parsed.data.name, slug: parsed.data.slug, userId: parsed.data.owner.userId });
      onCreated();
    } catch (error) {
      if (leaveIfSignedOut(error)) return;
      if (error instanceof ApiError && error.code === "SLUG_TAKEN") setErrors({ slug: error.message });
      else setFormError(messageOf(error));
    } finally {
      inFlight.current = false;
      setBusy(false);
    }
  };

  // Once the shop exists, the confirmation is what the person needs next, so focus starts there.
  useEffect(() => {
    if (created) createdRef.current?.focus();
  }, [created]);

  if (created) {
    return (
      <Modal title="Shop created" onClose={onClose}>
        <div className="space-y-4 text-[14px] text-ink">
          <p ref={createdRef} tabIndex={-1} className="focus:outline-none [overflow-wrap:anywhere]">
            {created.name} is set up. Give the Owner the login link and User ID below.
          </p>
          <LoginLink slug={created.slug} />
          <dl className="grid grid-cols-[max-content_minmax(0,1fr)] gap-x-5 gap-y-2 rounded-xl border border-line-soft bg-surface p-3.5">
            <dt className="font-semibold text-ink-muted">Owner User ID</dt>
            <dd className="font-bold [overflow-wrap:anywhere]">{created.userId}</dd>
          </dl>
          <p className="text-ink-muted">
            Pass on the temporary password you set. It isn&apos;t shown again after you close this. The Owner must choose a new password at their first
            login.
          </p>
          <button type="button" onClick={onClose} className={`${primaryButton} w-full`}>
            Done
          </button>
        </div>
      </Modal>
    );
  }

  return (
    <Modal title="New shop" onClose={onClose} busy={busy}>
      <form onSubmit={onSubmit} noValidate className="space-y-5">
        <div className="grid gap-5 sm:grid-cols-2">
          <TextField id="shop-name" label="Shop name" value={values.name} onChange={onName} error={errors.name} />
          <TextField
            id="shop-code"
            label="Shop code"
            value={values.slug}
            onChange={onCode}
            error={errors.slug}
            hint="Used in the login link."
            autoCapitalize="none"
            spellCheck={false}
          />
          <TextField id="branch-name" label="First branch name" value={values.branchName} onChange={(branchName) => set({ branchName })} error={errors.branchName} />
          <TextField
            id="branch-code"
            label="Branch code"
            value={values.branchCode}
            onChange={(branchCode) => set({ branchCode })}
            error={errors.branchCode}
            autoCapitalize="characters"
            spellCheck={false}
          />
          <TextField id="owner-name" label="Owner name" value={values.ownerName} onChange={(ownerName) => set({ ownerName })} error={errors.ownerName} />
          <TextField
            id="owner-user-id"
            label="Owner User ID"
            value={values.ownerUserId}
            onChange={(ownerUserId) => set({ ownerUserId })}
            error={errors.ownerUserId}
            hint="Used with the shop code to sign in."
            autoCapitalize="none"
            spellCheck={false}
          />
        </div>
        <div>
          <label htmlFor="shop-starter" className={labelClass}>
            Starter list
          </label>
          <select
            id="shop-starter"
            value={values.starter}
            onChange={(event) => set({ starter: event.target.value as StarterKey })}
            className={selectClass}
            {...fieldAria("shop-starter", { hint: STARTER_HINT })}
          >
            {STARTER_KEYS.map((key) => (
              <option key={key} value={key}>
                {STARTER_LISTS[key].label}
              </option>
            ))}
          </select>
          <FieldNotes id="shop-starter" hint={STARTER_HINT} />
        </div>
        <PasswordField
          id="owner-password"
          label="Temporary password"
          value={values.password}
          onChange={(password) => set({ password })}
          hint="The Owner must choose a new password at their first login."
          error={errors.password}
          disabled={busy}
        />

        {formError && (
          <p role="alert" className="rounded-xl border border-danger bg-danger-bg px-3.5 py-2.5 text-[14px] font-semibold text-ink">
            {formError}
          </p>
        )}
        <div className="flex gap-2.5 pt-1">
          <button type="submit" disabled={busy} className={`${primaryButton} flex-1`}>
            {busy && <Loader2 size={16} className="animate-spin" />}
            Create shop
          </button>
          <button type="button" onClick={onClose} disabled={busy} className={`${secondaryButton} flex-1`}>
            Cancel
          </button>
        </div>
      </form>
    </Modal>
  );
}
