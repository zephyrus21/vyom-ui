"use client";

import Link from "next/link";
import { useEffect, useRef, useState, type FormEvent } from "react";
import { Loader2 } from "lucide-react";
import { TextField, primaryButton, secondaryButton } from "@/components/feature/settings/Field.tsx";
import { PasswordField } from "@/components/feature/settings/PasswordField.tsx";
import { useFocusAfterDialog } from "@/components/feature/settings/focus.ts";
import { changedFields, fieldErrors, useSavedForm, type Errors } from "@/components/feature/settings/form.ts";
import { Modal } from "@/components/ui/Modal.tsx";
import { ApiError, api, messageOf } from "@/lib/api.ts";
import { toast } from "@/lib/ui-store.ts";
import {
  password as passwordRule,
  ownerPatchBody,
  platformShopPatchBody,
  slug as slugRule,
  userId as userIdRule,
  type PlatformShopDetail,
} from "@/shared/schemas.ts";
import { LoginLink } from "./LoginLink.tsx";
import { leaveIfSignedOut } from "./session.ts";

type Owner = PlatformShopDetail["owner"];
type ShopPatch = Partial<PlatformShopDetail>;

// One shop's page: its details, status, Owner and the Owner's password. Each save sends only what changed.
export function ShopActions({ id }: { id: string }) {
  const [shop, setShop] = useState<PlatformShopDetail | null>(null);
  const [missing, setMissing] = useState(false);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [attempt, setAttempt] = useState(0);
  const reload = () => setAttempt((n) => n + 1);

  useEffect(() => {
    let alive = true;
    api<PlatformShopDetail>("GET", `/platform/shops/${encodeURIComponent(id)}`).then(
      (row) => {
        if (!alive) return;
        setShop(row);
        setMissing(false);
        setLoadError(null);
      },
      (error: unknown) => {
        if (!alive || leaveIfSignedOut(error)) return;
        if (error instanceof ApiError && error.code === "NOT_FOUND") setMissing(true);
        else setLoadError(messageOf(error));
      },
    );
    return () => {
      alive = false;
    };
  }, [id, attempt]);

  if (missing) {
    return (
      <section className="rounded-[20px] border border-line bg-panel p-6 text-center shadow-card">
        <h1 className="text-2xl font-extrabold text-ink">Shop not found</h1>
        <p className="mt-2 text-[14px] text-ink-muted">The link may be out of date, or the shop may have been removed.</p>
        <Link href="/admin" className={`${secondaryButton} mt-5`}>
          Back to shops
        </Link>
      </section>
    );
  }

  if (shop === null) {
    return (
      <section className="space-y-4">
        <Link href="/admin" className="inline-flex min-h-11 items-center text-[14px] font-semibold text-ink underline">
          All shops
        </Link>
        {loadError ? (
          <div className="flex flex-wrap items-center gap-3">
            <p role="alert" className="text-[14px] font-semibold text-ink">
              {loadError}
            </p>
            <button
              type="button"
              onClick={() => {
                setLoadError(null);
                reload();
              }}
              className={secondaryButton}
            >
              Try again
            </button>
          </div>
        ) : (
          <p className="flex items-center gap-2 text-[14px] text-ink-muted">
            <Loader2 size={16} className="animate-spin" /> Loading shop…
          </p>
        )}
      </section>
    );
  }

  const patchShop = (patch: ShopPatch) => setShop((current) => current && { ...current, ...patch });
  const patchOwner = (patch: Partial<Owner>) => setShop((current) => current && { ...current, owner: { ...current.owner, ...patch } });

  return (
    <div className="space-y-5">
      <Link href="/admin" className="inline-flex min-h-11 items-center text-[14px] font-semibold text-ink underline">
        All shops
      </Link>
      <div className="flex flex-wrap items-center gap-3">
        <h1 className="min-w-0 text-2xl font-extrabold text-ink [overflow-wrap:anywhere]">{shop.name}</h1>
        <span className={`rounded-lg px-2.5 py-1 text-[12.5px] font-bold text-ink ${shop.status === "suspended" ? "bg-danger-bg" : "bg-success-bg"}`}>
          {shop.status === "suspended" ? "Suspended" : "Active"}
        </span>
      </div>

      <ShopDetailsForm shop={shop} onSaved={patchShop} onReload={reload} />
      <StatusSection shop={shop} onChanged={patchShop} />
      <OwnerSection shop={shop} onSaved={patchOwner} onReload={reload} />
      <PasswordSection shop={shop} />
    </div>
  );
}

function ShopDetailsForm({ shop, onSaved, onReload }: { shop: PlatformShopDetail; onSaved: (patch: ShopPatch) => void; onReload: () => void }) {
  const saved = { name: shop.name, slug: shop.slug };
  const form = useSavedForm(saved);
  const { name, slug } = form.values;
  const [errors, setErrors] = useState<Errors>({});
  const [formError, setFormError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const inFlight = useRef(false);
  const [newLink, setNewLink] = useState<string | null>(null);
  const dirty = Object.keys(changedFields(saved, { name: name.trim(), slug })).length > 0;
  // Only a valid code that differs from the saved one changes the link, so only then is that said.
  const codeChanges = slugRule.safeParse(slug).success && slug !== shop.slug;

  // Typing clears that field's message, as it does in the new-shop dialog.
  const onName = (next: string) => {
    form.set({ name: next });
    setErrors((current) => ({ ...current, name: undefined }));
  };
  const onCode = (next: string) => {
    form.set({ slug: next });
    setErrors((current) => ({ ...current, slug: undefined }));
  };

  const onSave = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (inFlight.current) return;
    const parsed = platformShopPatchBody.safeParse({ name, slug });
    if (!parsed.success) {
      setErrors(fieldErrors(parsed.error));
      return;
    }
    const body = changedFields(saved, { name: parsed.data.name, slug: parsed.data.slug });
    if (Object.keys(body).length === 0) return;
    inFlight.current = true;
    setSaving(true);
    setErrors({});
    setFormError(null);
    form.begin();
    try {
      await api("PATCH", `/platform/shops/${encodeURIComponent(shop.id)}`, body);
      form.succeed();
      onSaved(body);
      onReload();
      if (body.slug !== undefined) setNewLink(body.slug);
      toast("Shop saved", "success");
    } catch (error) {
      form.fail();
      if (leaveIfSignedOut(error)) return;
      if (error instanceof ApiError && error.code === "SLUG_TAKEN") setErrors({ slug: error.message });
      else setFormError(messageOf(error));
    } finally {
      inFlight.current = false;
      setSaving(false);
    }
  };

  return (
    <section aria-labelledby="shop-details" className="rounded-[20px] border border-line bg-panel p-5 shadow-card">
      <h2 id="shop-details" className="text-lg font-bold text-ink">
        Shop details
      </h2>
      <form aria-label="Shop details" onSubmit={onSave} noValidate className="mt-4 space-y-4">
        <TextField id="shop-name" label="Shop name" value={name} onChange={onName} error={errors.name} />
        <TextField
          id="shop-code"
          label="Shop code"
          value={slug}
          onChange={onCode}
          error={errors.slug}
          hint="Used in the login link."
          autoCapitalize="none"
          spellCheck={false}
        />
        {codeChanges && (
          <p className="rounded-xl border border-line bg-surface px-3.5 py-2.5 text-[14px] text-ink">
            Saving this stops old login links from working. Give the Owner the new link.
          </p>
        )}
        {formError && (
          <p role="alert" className="rounded-xl border border-danger bg-danger-bg px-3.5 py-2.5 text-[14px] font-semibold text-ink">
            {formError}
          </p>
        )}
        <button type="submit" disabled={saving || !dirty} className={primaryButton}>
          {saving && <Loader2 size={16} className="animate-spin" />}
          Save changes
        </button>
      </form>
      {newLink !== null && (
        <div className="mt-5 border-t border-line-soft pt-5">
          <LoginLink key={newLink} slug={newLink} />
        </div>
      )}
    </section>
  );
}

function StatusSection({ shop, onChanged }: { shop: PlatformShopDetail; onChanged: (patch: ShopPatch) => void }) {
  const [confirming, setConfirming] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const inFlight = useRef(false);
  const headingRef = useRef<HTMLHeadingElement>(null);
  const suspended = shop.status === "suspended";
  useFocusAfterDialog(confirming, headingRef);

  const setStatus = async (status: "active" | "suspended") => {
    if (inFlight.current) return;
    inFlight.current = true;
    setBusy(true);
    setError(null);
    try {
      await api("PATCH", `/platform/shops/${encodeURIComponent(shop.id)}`, { status });
      onChanged({ status });
      setConfirming(false);
      if (status === "active") headingRef.current?.focus();
      toast(status === "suspended" ? "Shop suspended" : "Shop reactivated", "success");
    } catch (failure) {
      if (leaveIfSignedOut(failure)) return;
      setError(messageOf(failure));
    } finally {
      inFlight.current = false;
      setBusy(false);
    }
  };

  return (
    <section aria-labelledby="shop-status" className="rounded-[20px] border border-line bg-panel p-5 shadow-card">
      <h2 id="shop-status" ref={headingRef} tabIndex={-1} className="text-lg font-bold text-ink focus:outline-none">
        Status
      </h2>
      {suspended ? (
        <p className="mt-2 text-[14px] text-ink-muted">
          This shop is suspended. Everyone in it has lost access, and nobody can sign in until you reactivate it. Devices that are already signed in work again then.
        </p>
      ) : (
        <p className="mt-2 text-[14px] text-ink-muted">
          Suspending cuts off everyone in this shop at once. Nobody can sign in until it is reactivated. Devices that are already signed in work again then.
        </p>
      )}
      {!confirming && error && (
        <p role="alert" className="mt-3 text-[14px] font-semibold text-ink">
          {error}
        </p>
      )}
      <div className="mt-4">
        {suspended ? (
          // Keyed apart from the Suspend button: otherwise React reuses one node, and focus stays on it after a suspend instead of moving on.
          <button key="reactivate" type="button" onClick={() => void setStatus("active")} disabled={busy} className={secondaryButton}>
            {busy && <Loader2 size={16} className="animate-spin" />}
            Reactivate shop
          </button>
        ) : (
          <button key="suspend" type="button" onClick={() => setConfirming(true)} className={secondaryButton}>
            Suspend shop
          </button>
        )}
      </div>

      {confirming && (
        <Modal title={`Suspend ${shop.name}?`} onClose={() => setConfirming(false)} busy={busy}>
          {/* A template literal, not JSX text: Next's SWC drops the space before {shop.name} when a multi-line sentence has an &apos; entity. */}
          <p className="text-[14px] text-ink-muted [overflow-wrap:anywhere]">{`Everyone in ${shop.name} loses access straight away. Nobody can sign in until the shop is reactivated. Devices that are already signed in work again then.`}</p>
          {error && (
            <p role="alert" className="mt-3 rounded-xl border border-danger bg-danger-bg px-3.5 py-2.5 text-[14px] font-semibold text-ink">
              {error}
            </p>
          )}
          <div className="mt-5 flex gap-2.5">
            <button type="button" data-modal-initial onClick={() => setConfirming(false)} disabled={busy} className={`${secondaryButton} flex-1`}>
              Cancel
            </button>
            <button type="button" onClick={() => void setStatus("suspended")} disabled={busy} className={`${primaryButton} flex-1`}>
              {busy && <Loader2 size={16} className="animate-spin" />}
              Suspend
            </button>
          </div>
        </Modal>
      )}
    </section>
  );
}

function OwnerSection({ shop, onSaved, onReload }: { shop: PlatformShopDetail; onSaved: (patch: Partial<Owner>) => void; onReload: () => void }) {
  const owner = shop.owner;
  const saved = { name: owner.name, userId: owner.userId };
  const form = useSavedForm(saved);
  const { name, userId } = form.values;
  const [errors, setErrors] = useState<Errors>({});
  const [formError, setFormError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const inFlight = useRef(false);
  const dirty = Object.keys(changedFields(saved, { name: name.trim(), userId: userId.trim().toLowerCase() })).length > 0;
  // Only a valid User ID that differs from the saved one signs the Owner out, so only then is that said.
  const userIdChanges = userIdRule.safeParse(userId).success && userId.trim().toLowerCase() !== owner.userId;

  // Typing clears that field's message, as it does in the new-shop dialog.
  const onName = (next: string) => {
    form.set({ name: next });
    setErrors((current) => ({ ...current, name: undefined }));
  };
  const onUserId = (next: string) => {
    form.set({ userId: next });
    setErrors((current) => ({ ...current, userId: undefined }));
  };

  const onSave = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (inFlight.current) return;
    const parsed = ownerPatchBody.safeParse({ name, userId });
    if (!parsed.success) {
      setErrors(fieldErrors(parsed.error));
      return;
    }
    const body = changedFields(saved, { name: parsed.data.name, userId: parsed.data.userId });
    if (Object.keys(body).length === 0) return;
    inFlight.current = true;
    setSaving(true);
    setErrors({});
    setFormError(null);
    form.begin();
    try {
      await api("PATCH", `/platform/shops/${encodeURIComponent(shop.id)}/owner`, body);
      form.succeed();
      onSaved(body);
      onReload();
      toast("Owner saved", "success");
    } catch (error) {
      form.fail();
      if (leaveIfSignedOut(error)) return;
      if (error instanceof ApiError && error.code === "USER_ID_TAKEN") setErrors({ userId: error.message });
      else setFormError(messageOf(error));
    } finally {
      inFlight.current = false;
      setSaving(false);
    }
  };

  return (
    <section aria-labelledby="shop-owner" className="rounded-[20px] border border-line bg-panel p-5 shadow-card">
      <h2 id="shop-owner" className="text-lg font-bold text-ink">
        Owner
      </h2>
      <p className="mt-1 text-[14px] text-ink-muted [overflow-wrap:anywhere]">
        {owner.name} · User ID {owner.userId}
      </p>
      <form aria-label="Owner" onSubmit={onSave} noValidate className="mt-4 space-y-4">
        <TextField id="owner-name" label="Owner name" value={name} onChange={onName} error={errors.name} />
        <TextField
          id="owner-user-id"
          label="Owner User ID"
          value={userId}
          onChange={onUserId}
          error={errors.userId}
          hint="Used with the shop code to sign in."
          autoCapitalize="none"
          spellCheck={false}
        />
        {userIdChanges && (
          <p className="rounded-xl border border-line bg-surface px-3.5 py-2.5 text-[14px] text-ink">
            Saving this signs the Owner out now. They must use the new User ID from now on.
          </p>
        )}
        {formError && (
          <p role="alert" className="rounded-xl border border-danger bg-danger-bg px-3.5 py-2.5 text-[14px] font-semibold text-ink">
            {formError}
          </p>
        )}
        <button type="submit" disabled={saving || !dirty} className={primaryButton}>
          {saving && <Loader2 size={16} className="animate-spin" />}
          Save changes
        </button>
      </form>
    </section>
  );
}

function PasswordSection({ shop }: { shop: PlatformShopDetail }) {
  const [value, setValue] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [note, setNote] = useState<string | null>(null);
  const [confirming, setConfirming] = useState(false);
  const [busy, setBusy] = useState(false);
  const inFlight = useRef(false);
  const headingRef = useRef<HTMLHeadingElement>(null);
  useFocusAfterDialog(confirming, headingRef);
  const owner = shop.owner;

  const askFirst = () => {
    const parsed = passwordRule.safeParse(value);
    if (!parsed.success) {
      setError(parsed.error.issues[0].message);
      return;
    }
    setError(null);
    setNote(null);
    setConfirming(true);
  };

  const reset = async () => {
    if (inFlight.current) return;
    inFlight.current = true;
    setBusy(true);
    setError(null);
    try {
      await api("POST", `/platform/shops/${encodeURIComponent(shop.id)}/owner/password`, { password: value });
      setValue("");
      setConfirming(false);
      setNote(`Password reset. Pass on the temporary password. ${owner.name} must choose a new password at their next login.`);
    } catch (failure) {
      if (leaveIfSignedOut(failure)) return;
      setConfirming(false);
      setError(messageOf(failure));
    } finally {
      inFlight.current = false;
      setBusy(false);
    }
  };

  return (
    <section aria-labelledby="owner-password-heading" className="rounded-[20px] border border-line bg-panel p-5 shadow-card">
      <h2 id="owner-password-heading" ref={headingRef} tabIndex={-1} className="text-lg font-bold text-ink focus:outline-none">
        Reset the Owner&apos;s password
      </h2>
      <div className="mt-4 space-y-4">
        <PasswordField
          id="owner-new-password"
          label="New temporary password"
          value={value}
          onChange={(next) => {
            setValue(next);
            setError(null);
            setNote(null);
          }}
          error={error}
          hint="Pass it on to the Owner. They must choose a new password at their next login."
          disabled={busy}
        />
        {note && (
          <p role="status" className="text-[14px] font-semibold text-ink [overflow-wrap:anywhere]">
            {note}
          </p>
        )}
        <button type="button" onClick={askFirst} disabled={busy || value.length === 0} className={secondaryButton}>
          Reset password…
        </button>
      </div>

      {confirming && (
        <Modal title={`Reset password for ${owner.name}?`} onClose={() => setConfirming(false)} busy={busy}>
          <p className="text-[14px] text-ink-muted [overflow-wrap:anywhere]">
            {owner.name} is signed out everywhere and must choose a new password at their next login. Other staff are not affected.
          </p>
          <div className="mt-5 flex gap-2.5">
            <button type="button" data-modal-initial onClick={() => setConfirming(false)} disabled={busy} className={`${secondaryButton} flex-1`}>
              Cancel
            </button>
            <button type="button" onClick={() => void reset()} disabled={busy} className={`${primaryButton} flex-1`}>
              {busy && <Loader2 size={16} className="animate-spin" />}
              Reset password
            </button>
          </div>
        </Modal>
      )}
    </section>
  );
}
