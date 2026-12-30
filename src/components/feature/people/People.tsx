"use client";

import { useEffect, useRef, useState, type ReactNode } from "react";
import { Loader2, Plus } from "lucide-react";
import { DarkPanel } from "@/components/ui/DarkPanel.tsx";
import { Avatar } from "@/components/feature/customers/Avatar.tsx";
import { rowButton, rowCard, rowList } from "@/components/ui/Row.tsx";
import type { z } from "zod";
import { inputClass, labelClass, primaryButton, secondaryButton, selectClass } from "@/components/feature/settings/Field.tsx";
import { useSession } from "@/components/system/SessionProvider.tsx";
import { Filters } from "@/components/ui/Filters.tsx";
import { Page } from "@/components/ui/Page.tsx";
import { api, messageOf } from "@/lib/api.ts";
import { dayText } from "@/lib/receipt-text.ts";
import type { PersonRow } from "@/lib/staff.ts";
import { hasPermission } from "@/shared/permissions.ts";
import type { personListResponse } from "@/shared/staff-schemas.ts";
import { PersonForm } from "./PersonForm.tsx";
import { PersonView } from "./PersonView.tsx";

type Found = z.infer<typeof personListResponse>;
const wrap = "[overflow-wrap:anywhere]";
const columns = "lg:grid lg:grid-cols-[minmax(0,2fr)_minmax(0,1fr)_minmax(0,1fr)_minmax(0,max-content)] lg:items-center";

// The people on the staff, or those who have left. A shop's staff is one short list, so the search is done here.
export function People({ tabs, open }: { tabs?: ReactNode; open?: string }) {
  const { me } = useSession();
  const [search, setSearch] = useState("");
  const [left, setLeft] = useState(false);
  const [attempt, setAttempt] = useState(0);
  const [result, setResult] = useState<{ left: boolean; people: PersonRow[] } | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [adding, setAdding] = useState(false);
  const [viewing, setViewing] = useState<{ id: string; notice?: string } | null>(open ? { id: open } : null);
  const searchRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    let newest = true;
    api<Found>("GET", `/people?left=${left}`).then(
      (found) => newest && (setResult({ left, people: found.people }), setError(null)),
      (failed: unknown) => newest && setError(messageOf(failed)),
    );
    return () => {
      newest = false;
    };
  }, [left, attempt]);

  const changed = () => setAttempt((n) => n + 1);
  const wanted = search.trim().toLowerCase();
  const people = result?.people.filter((p) => p.name.toLowerCase().includes(wanted) || p.phone.includes(wanted)) ?? null;
  const loading = result?.left !== left && error === null;

  return (
    <Page
      tabs={tabs}
      main={
        hasPermission(me.user, "staff.manage") && (
          <button type="button" aria-haspopup="dialog" onClick={(e) => (e.currentTarget.focus(), setAdding(true))} className={primaryButton}>
            <Plus size={18} aria-hidden />
            Add person
          </button>
        )
      }
      detail={
        viewing !== null && (
          <PersonView
            key={viewing.id}
            place="beside"
            id={viewing.id}
            notice={viewing.notice}
            onClose={() => setViewing(null)}
            onChanged={changed}
            onDeleted={() => {
              setViewing(null);
              changed();
              // Their row, which opened the view, is going.
              requestAnimationFrame(() => searchRef.current?.focus());
            }}
          />
        )
      }
    >
      <div className="min-w-0 space-y-[11px]">
        {people !== null && !wanted && people.length > 0 && (
          <DarkPanel name="Staff in numbers" label={result!.left ? "Left" : "On the staff"} value={people.length} aside={`${people.filter((p) => p.login).length} with a login`} />
        )}
        <section aria-label="People" className="space-y-[11px]">
          <Filters
            id="people"
            search={
              <>
                <label htmlFor="people-search" className="sr-only">
                  Search by name or phone
                </label>
                <input ref={searchRef} id="people-search" type="search" value={search} onChange={(e) => setSearch(e.target.value)} maxLength={80} placeholder="Search people" autoComplete="off" className={`${inputClass} w-full`} />
              </>
            }
            more={
              <div className="min-w-0">
                <label htmlFor="people-show" className={labelClass}>
                  Show
                </label>
                <select id="people-show" value={left ? "left" : "here"} onChange={(e) => setLeft(e.target.value === "left")} className={selectClass}>
                  <option value="here">On the staff</option>
                  <option value="left">Left</option>
                </select>
              </div>
            }
            chosen={left ? 1 : 0}
            onClear={() => setLeft(false)}
          />
          {error !== null && (
            <div className="flex flex-wrap items-center gap-3">
              <p role="alert" className="text-[14px] font-semibold text-ink">{`People could not be loaded. ${error}`}</p>
              <button type="button" onClick={changed} className={secondaryButton}>
                Try again
              </button>
            </div>
          )}
          {loading && (
            <p role="status" className="flex items-center gap-2 text-[14px] font-semibold text-ink-muted">
              <Loader2 size={16} className="animate-spin" aria-hidden /> Loading people
            </p>
          )}
          {people !== null && (
            <div aria-busy={loading} className={loading ? "opacity-60" : ""}>
              {people.length === 0 && <p className="text-[14px] text-ink-muted">{wanted ? "No one matches." : result!.left ? "No one has left." : "No one is on the staff yet."}</p>}
              <ul className={rowList}>
                {people.map((p) => (
                  <li key={p.id} className={rowCard}>
                    <button
                      type="button"
                      aria-haspopup="dialog"
                      aria-current={viewing?.id === p.id ? "true" : undefined}
                      onClick={(e) => (e.currentTarget.focus(), setViewing({ id: p.id }))}
                      className={rowButton}
                    >
                      <Avatar id={p.id} name={p.name} />
                      <span className={`grid min-w-0 flex-1 grid-cols-[minmax(0,1fr)_auto] items-center gap-x-4 gap-y-0.5 ${columns}`}>
                      <span className={`min-w-0 ${wrap}`}>
                        <span className="block text-[17px] leading-tight font-semibold text-ink">{p.name}</span>
                        <span className="num block text-sm text-ink-muted">{p.phone}</span>
                      </span>
                      <span className={`min-w-0 text-sm text-ink max-lg:text-right ${wrap}`}>{p.branchName}</span>
                      <span className={`min-w-0 text-sm text-ink-muted ${wrap}`}>{p.login ? `Login ${p.login.userId}` : "No login"}</span>
                      <span className="text-right text-sm text-ink-muted">{p.lastDay ? `Left ${dayText(p.lastDay)}` : `Since ${dayText(p.firstDay)}`}</span>
                      </span>
                    </button>
                  </li>
                ))}
              </ul>
            </div>
          )}
        </section>
        {adding && (
          <PersonForm
            // A lost answer may still have added them.
            onClose={() => {
              setAdding(false);
              changed();
            }}
            onSaved={(id, warning) => {
              setAdding(false);
              changed();
              setViewing({ id, notice: warning });
            }}
          />
        )}
      </div>
    </Page>
  );
}
