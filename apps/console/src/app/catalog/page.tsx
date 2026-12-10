'use client';

import { useState } from 'react';
import { ErrorNote, Shell, useData } from '@/components/ui';
import { api, rupees } from '@/lib/api';

interface Service {
  id: string;
  name: string;
  nameTa: string;
  basePrice: number;
  visitFee: number;
  durationMins: number;
  active: boolean;
}

interface Category {
  id: string;
  name: string;
  nameTa: string;
  commissionBps: number;
  taxBps: number;
  active: boolean;
  services: Service[];
}

export default function CatalogPage() {
  const { data, error, reload } = useData<Category[]>('/v1/ops/catalog/categories');
  const [actionError, setActionError] = useState<string | null>(null);

  async function patch(path: string, body: object) {
    setActionError(null);
    try {
      await api(path, { method: 'PATCH', body });
      await reload();
    } catch (e) {
      setActionError((e as Error).message);
    }
  }

  return (
    <Shell title="Catalogue and pricing">
      <p className="mb-4 max-w-2xl text-sm text-muted">
        Prices are in rupees. Changes apply to new bookings only; every booking keeps the price it was made at. Commission is charged on labour only, never on parts.
      </p>
      <ErrorNote message={error ?? actionError} />
      <div className="flex flex-col gap-6">
        {data?.map((c) => (
          <section key={c.id} className="card overflow-x-auto">
            <div className="flex flex-wrap items-center justify-between gap-3 px-5 pt-4">
              <h2 className="text-lg font-semibold">
                {c.name} <span className="text-sm font-normal text-muted">{c.nameTa}</span>
              </h2>
              <div className="flex flex-wrap items-center gap-3 text-sm">
                <NumberEdit
                  label="Commission %"
                  value={c.commissionBps / 100}
                  onSave={(v) => patch(`/v1/ops/catalog/categories/${c.id}`, { commissionBps: Math.round(v * 100) })}
                />
                <NumberEdit label="Tax %" value={c.taxBps / 100} onSave={(v) => patch(`/v1/ops/catalog/categories/${c.id}`, { taxBps: Math.round(v * 100) })} />
              </div>
            </div>
            <table className="mt-2 w-full min-w-[640px]">
              <thead>
                <tr>
                  <th className="th">Service</th>
                  <th className="th">Price</th>
                  <th className="th">Visit fee</th>
                  <th className="th">Time</th>
                  <th className="th">Live</th>
                </tr>
              </thead>
              <tbody>
                {c.services.map((s) => (
                  <tr key={s.id}>
                    <td className="td">
                      <p className="font-medium">{s.name}</p>
                      <p className="text-xs text-muted">{s.nameTa}</p>
                    </td>
                    <td className="td">
                      <NumberEdit label={`Price for ${s.name}`} hideLabel value={s.basePrice / 100} prefix="₹" onSave={(v) => patch(`/v1/ops/catalog/services/${s.id}`, { basePrice: Math.round(v * 100) })} />
                    </td>
                    <td className="td">{rupees(s.visitFee)}</td>
                    <td className="td">{s.durationMins} min</td>
                    <td className="td">
                      <label className="inline-flex items-center gap-2">
                        <input type="checkbox" checked={s.active} onChange={(e) => patch(`/v1/ops/catalog/services/${s.id}`, { active: e.target.checked })} />
                        <span className="sr-only">Live</span>
                      </label>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </section>
        ))}
      </div>
    </Shell>
  );
}

function NumberEdit({ label, value, onSave, prefix, hideLabel }: { label: string; value: number; onSave: (v: number) => void; prefix?: string; hideLabel?: boolean }) {
  const [draft, setDraft] = useState(String(value));
  const dirty = Number(draft) !== value;
  const id = `n-${label.replace(/\W+/g, '-')}`;
  return (
    <form
      className="flex items-center gap-2"
      onSubmit={(e) => {
        e.preventDefault();
        const n = Number(draft);
        if (Number.isFinite(n) && n >= 0) onSave(n);
      }}
    >
      <label htmlFor={id} className={hideLabel ? 'sr-only' : 'text-muted'}>
        {label}
      </label>
      {prefix && <span className="text-muted">{prefix}</span>}
      <input id={id} className="input w-24" inputMode="decimal" value={draft} onChange={(e) => setDraft(e.target.value)} />
      {dirty && <button className="btn-primary">Save</button>}
    </form>
  );
}
