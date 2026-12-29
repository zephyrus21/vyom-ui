"use client";

import { useRef, useState, type ChangeEvent, type FormEvent } from "react";
import { Loader2, Upload, X } from "lucide-react";
import { useSession } from "@/components/system/SessionProvider.tsx";
import { ShopMark } from "@/components/system/ShopMark.tsx";
import { Modal } from "@/components/ui/Modal.tsx";
import { api, messageOf } from "@/lib/api.ts";
import { ImageError, LOGO_MAX_BYTES, shrinkToLimit } from "@/lib/image.ts";
import { toast } from "@/lib/ui-store.ts";
import { shopPatchBody, type Shop } from "@/shared/schemas.ts";
import { changedFields, fieldErrors, onRefused, type Errors, useSavedForm } from "./form.ts";
import { dangerSubmit, FieldNotes, fieldAria, inputClass, labelClass, primaryButton, secondaryButton } from "./Field.tsx";
import { useFocusAfterDialog } from "./focus.ts";
import { openSection } from "@/components/ui/Strip.tsx";

export function ShopProfileCard() {
  const session = useSession();
  const { me, updateMe, refresh } = session;
  const saved = { name: me.shop.name, tagline: me.shop.tagline };
  const form = useSavedForm(saved);
  const { name, tagline } = form.values;
  const [errors, setErrors] = useState<Errors>({});
  const [formError, setFormError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const dirty = Object.keys(changedFields(saved, { name: name.trim(), tagline: tagline.trim() })).length > 0;

  const [logoBusy, setLogoBusy] = useState(false);
  const [logoError, setLogoError] = useState<string | null>(null);
  const [confirmingRemove, setConfirmingRemove] = useState(false);
  const headingRef = useRef<HTMLHeadingElement>(null);
  useFocusAfterDialog(confirmingRemove, headingRef);
  const [removing, setRemoving] = useState(false);
  const fileRef = useRef<HTMLInputElement>(null);

  const onSave = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (saving) return;
    const parsed = shopPatchBody.safeParse({ name, tagline });
    if (!parsed.success) {
      setErrors(fieldErrors(parsed.error));
      return;
    }
    const body = changedFields(saved, { name: parsed.data.name, tagline: parsed.data.tagline });
    if (Object.keys(body).length === 0) return;
    setSaving(true);
    setErrors({});
    setFormError(null);
    form.begin();
    try {
      const shop = await api<Shop>("PATCH", "/shop", body);
      updateMe((current) => ({ ...current, shop }));
      form.succeed();
      void refresh();
      toast("Shop details saved", "success");
    } catch (error) {
      form.fail();
      setFormError(messageOf(error));
      onRefused(error, session.refresh);
    } finally {
      setSaving(false);
    }
  };

  const onPickLogo = async (event: ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    event.target.value = "";
    if (!file) return;
    setLogoBusy(true);
    setLogoError(null);
    try {
      const picture = await shrinkToLimit(file, LOGO_MAX_BYTES);
      const shop = await api<Shop>("PUT", "/shop/logo", picture);
      updateMe((current) => ({ ...current, shop }));
      void refresh();
      toast("Logo updated", "success");
    } catch (error) {
      setLogoError(error instanceof ImageError ? error.message : messageOf(error));
      onRefused(error, session.refresh);
    } finally {
      setLogoBusy(false);
    }
  };

  const removeLogo = async () => {
    setRemoving(true);
    try {
      const shop = await api<Shop>("DELETE", "/shop/logo");
      updateMe((current) => ({ ...current, shop }));
      void refresh();
      setConfirmingRemove(false);
      toast("Logo removed", "success");
    } catch (error) {
      setLogoError(messageOf(error));
      setConfirmingRemove(false);
      onRefused(error, session.refresh);
    } finally {
      setRemoving(false);
    }
  };

  return (
    <section aria-labelledby="shop-profile" className={openSection}>
      <h2 id="shop-profile" ref={headingRef} tabIndex={-1} className="rounded text-lg font-semibold text-ink outline-none">
        Shop details
      </h2>

      <div className="mt-4 flex flex-col gap-4 sm:flex-row sm:items-center">
        <ShopMark logoUrl={me.shop.logoUrl} size="lg" />
        <div className="min-w-0 flex-1">
          <p className="text-[14px] font-semibold text-ink">Logo</p>
          <p className="mt-1 text-[13px] text-ink-muted">PNG, JPEG or WebP. Larger pictures are shrunk for you.</p>
          <div className="mt-3 flex flex-wrap gap-2.5">
            <button type="button" onClick={() => fileRef.current?.click()} disabled={logoBusy} className={secondaryButton}>
              {logoBusy ? <Loader2 size={18} className="animate-spin" /> : <Upload size={18} />}
              {logoBusy ? "Uploading…" : "Upload logo"}
            </button>
            {me.shop.logoUrl && (
              <button type="button" onClick={() => setConfirmingRemove(true)} className={secondaryButton}>
                <X size={18} />
                Remove logo
              </button>
            )}
          </div>
          <input
            ref={fileRef}
            type="file"
            accept="image/*"
            aria-label="Logo picture"
            className="hidden"
            onChange={onPickLogo}
          />
          {logoError && (
            <p role="alert" className="mt-2.5 text-[13px] font-medium text-ink">
              {logoError}
            </p>
          )}
        </div>
      </div>

      <form onSubmit={onSave} noValidate className="mt-6 space-y-4">
        <div>
          <label htmlFor="shop-name" className={labelClass}>
            Shop name
          </label>
          <input
            id="shop-name"
            value={name}
            onChange={(event) => form.set({ name: event.target.value })}
            className={inputClass}
            {...fieldAria("shop-name", { error: errors.name })}
          />
          <FieldNotes id="shop-name" error={errors.name} />
        </div>
        <div>
          <label htmlFor="shop-tagline" className={labelClass}>
            Tagline
          </label>
          <input
            id="shop-tagline"
            value={tagline}
            onChange={(event) => form.set({ tagline: event.target.value })}
            className={inputClass}
            {...fieldAria("shop-tagline", { error: errors.tagline })}
          />
          <FieldNotes id="shop-tagline" error={errors.tagline} />
        </div>
        {formError && (
          <p role="alert" className="rounded-xl border border-danger bg-danger-bg px-3.5 py-2.5 text-[14px] font-medium text-ink">
            {formError}
          </p>
        )}
        <button type="submit" disabled={saving || !dirty} className={`${primaryButton} w-full sm:w-auto`}>
          {saving && <Loader2 size={18} className="animate-spin" />}
          {saving ? "Saving…" : "Save shop details"}
        </button>
      </form>

      {confirmingRemove && (
        <Modal title="Remove the logo?" onClose={() => setConfirmingRemove(false)} busy={removing}>
          <p className="text-[14px] text-ink-muted">The shop will show its store icon instead, on the sign-in page and in the app.</p>
          <div className="mt-5 flex gap-2.5">
            <button type="button" onClick={removeLogo} disabled={removing} className={`${dangerSubmit} flex-1`}>
              {removing && <Loader2 size={16} className="animate-spin" />}
              Remove logo
            </button>
            <button
              type="button"
              data-modal-initial
              onClick={() => setConfirmingRemove(false)}
              disabled={removing}
              className={`${secondaryButton} flex-1`}
            >
              Cancel
            </button>
          </div>
        </Modal>
      )}
    </section>
  );
}
