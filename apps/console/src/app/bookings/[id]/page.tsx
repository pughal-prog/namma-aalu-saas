'use client';

import { use, useState } from 'react';
import { Badge, ErrorNote, Shell, useData } from '@/components/ui';
import { api, rupees, when } from '@/lib/api';

interface Detail {
  id: string;
  code: string;
  status: string;
  urgent: boolean;
  slotStart: string | null;
  notes: string | null;
  createdAt: string;
  warrantyUntil: string | null;
  service: { name: string; category: string };
  address: { line1: string; area: string; city: string; pincode: string };
  customer: { phone: string; name: string | null };
  partner: { id: string; name: string; phone: string; rating: number } | null;
  price: { labour: number; parts: number; visitFee: number; tax: number; total: number; commission: number; partnerShare: number };
  addons: { id: string; title: string; amount: number; isPart: boolean; status: string }[];
  events: { id: string; type: string; actor: string; createdAt: string; data: unknown }[];
  payments: { id: string; provider: string; amount: number; status: string; providerPaymentId: string | null }[];
  rating: { stars: number; comment: string | null } | null;
  offers: { id: string; partner: string; round: number; score: number; distanceKm: number; status: string }[];
}

interface PartnerRow {
  id: string;
  name: string;
  status: string;
  online: boolean;
  skills: string[];
}

export default function BookingDetailPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = use(params);
  const { data: b, error, reload } = useData<Detail>(`/v1/ops/bookings/${id}`, 10_000);
  const partners = useData<PartnerRow[]>('/v1/ops/partners?status=APPROVED');
  const [partnerId, setPartnerId] = useState('');
  const [actionError, setActionError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  async function act(path: string, body: unknown, confirmText?: string) {
    if (confirmText && !window.confirm(confirmText)) return;
    setBusy(true);
    setActionError(null);
    try {
      await api(path, { method: 'POST', body });
      await reload();
    } catch (e) {
      setActionError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }

  const canAssign = b && (b.status === 'SEARCHING' || b.status === 'UNFULFILLED');
  const canCancel = b && ['SEARCHING', 'ASSIGNED', 'ARRIVED', 'UNFULFILLED'].includes(b.status);
  const canRefund = b?.payments.some((p) => p.status === 'CAPTURED');

  return (
    <Shell title={b ? `Booking ${b.code}` : 'Booking'} actions={b && <Badge value={b.status} />}>
      <ErrorNote message={error ?? actionError} />
      {b && (
        <div className="grid gap-6 lg:grid-cols-[minmax(0,2fr)_minmax(0,1fr)]">
          <div className="flex flex-col gap-6">
            <section className="card grid gap-4 p-5 sm:grid-cols-2">
              <Field label="Service" value={`${b.service.name} (${b.service.category})`} />
              <Field label="When" value={b.urgent ? 'Urgent' : when(b.slotStart)} />
              <Field label="Customer" value={`${b.customer.name ?? 'Customer'} · ${b.customer.phone}`} />
              <Field label="Partner" value={b.partner ? `${b.partner.name} · ${b.partner.phone} · ★ ${b.partner.rating.toFixed(1)}` : 'Not assigned'} />
              <Field label="Address" value={`${b.address.line1}, ${b.address.area}, ${b.address.city} ${b.address.pincode}`} />
              <Field label="Notes" value={b.notes ?? '-'} />
              {b.warrantyUntil && <Field label="Warranty until" value={when(b.warrantyUntil)} />}
              {b.rating && <Field label="Rating" value={`${'★'.repeat(b.rating.stars)} ${b.rating.comment ?? ''}`} />}
            </section>

            <section className="card overflow-x-auto">
              <h2 className="px-5 pt-4 font-semibold">Dispatch offers</h2>
              <table className="mt-2 w-full min-w-[520px]">
                <thead>
                  <tr>
                    <th className="th">Round</th>
                    <th className="th">Partner</th>
                    <th className="th">Distance</th>
                    <th className="th">Score</th>
                    <th className="th">Result</th>
                  </tr>
                </thead>
                <tbody>
                  {b.offers.map((o) => (
                    <tr key={o.id}>
                      <td className="td">{o.round}</td>
                      <td className="td">{o.partner}</td>
                      <td className="td">{o.distanceKm} km</td>
                      <td className="td">{o.score}</td>
                      <td className="td text-muted">{o.status.toLowerCase()}</td>
                    </tr>
                  ))}
                  {b.offers.length === 0 && (
                    <tr>
                      <td className="td text-muted" colSpan={5}>
                        No offers sent.
                      </td>
                    </tr>
                  )}
                </tbody>
              </table>
            </section>

            <section className="card p-5">
              <h2 className="mb-3 font-semibold">Timeline</h2>
              <ol className="flex flex-col gap-2">
                {b.events.map((e) => (
                  <li key={e.id} className="flex flex-wrap gap-x-3 text-sm">
                    <span className="w-32 text-muted">{when(e.createdAt)}</span>
                    <span className="font-medium">{e.type.replace(/_/g, ' ').toLowerCase()}</span>
                    <span className="text-muted">by {e.actor.toLowerCase()}</span>
                  </li>
                ))}
              </ol>
            </section>
          </div>

          <div className="flex flex-col gap-6">
            <section className="card p-5">
              <h2 className="mb-3 font-semibold">Money</h2>
              <dl className="flex flex-col gap-1.5 text-sm">
                <Row k="Labour" v={rupees(b.price.labour)} />
                <Row k="Parts" v={rupees(b.price.parts)} />
                <Row k="Visit fee" v={rupees(b.price.visitFee)} />
                <Row k="Tax" v={rupees(b.price.tax)} />
                <Row k="Customer pays" v={rupees(b.price.total)} strong />
                <Row k="Partner gets" v={rupees(b.price.partnerShare)} />
                <Row k="Commission" v={rupees(b.price.commission)} />
              </dl>
              {b.addons.length > 0 && (
                <>
                  <h3 className="mt-4 mb-2 text-sm font-semibold">Extras</h3>
                  <ul className="flex flex-col gap-1 text-sm">
                    {b.addons.map((a) => (
                      <li key={a.id} className="flex justify-between gap-2">
                        <span>
                          {a.title} {a.isPart && <span className="text-muted">(part)</span>}
                        </span>
                        <span className="text-muted">
                          {rupees(a.amount)} · {a.status.toLowerCase()}
                        </span>
                      </li>
                    ))}
                  </ul>
                </>
              )}
              {b.payments.map((p) => (
                <p key={p.id} className="mt-3 flex items-center justify-between text-sm">
                  <span>
                    {p.provider} {rupees(p.amount)}
                  </span>
                  <Badge value={p.status} />
                </p>
              ))}
            </section>

            {(canAssign || canCancel || canRefund) && (
              <section className="card flex flex-col gap-3 p-5">
                <h2 className="font-semibold">Actions</h2>
                {canAssign && (
                  <div className="flex flex-col gap-2">
                    <label htmlFor="assign" className="text-sm font-medium">
                      Assign a partner by hand
                    </label>
                    <select id="assign" className="input" value={partnerId} onChange={(e) => setPartnerId(e.target.value)}>
                      <option value="">Choose partner</option>
                      {partners.data?.map((p) => (
                        <option key={p.id} value={p.id}>
                          {p.name} · {p.skills.join(', ')} {p.online ? '· online' : ''}
                        </option>
                      ))}
                    </select>
                    <button className="btn-primary" disabled={!partnerId || busy} onClick={() => act(`/v1/ops/bookings/${id}/assign`, { partnerId })}>
                      Assign
                    </button>
                  </div>
                )}
                {canCancel && (
                  <button
                    className="btn-danger"
                    disabled={busy}
                    onClick={() => act(`/v1/ops/bookings/${id}/cancel`, { reason: 'Cancelled by operations' }, 'Cancel this booking?')}
                  >
                    Cancel booking
                  </button>
                )}
                {canRefund && (
                  <button
                    className="btn-danger"
                    disabled={busy}
                    onClick={() => {
                      const reason = window.prompt('Reason for the full refund?');
                      if (reason) void act(`/v1/ops/bookings/${id}/refund`, { reason });
                    }}
                  >
                    Refund in full
                  </button>
                )}
              </section>
            )}
          </div>
        </div>
      )}
    </Shell>
  );
}

function Field({ label, value }: { label: string; value: string }) {
  return (
    <div>
      <p className="text-xs font-semibold tracking-wide text-muted uppercase">{label}</p>
      <p className="mt-0.5 text-sm">{value}</p>
    </div>
  );
}

function Row({ k, v, strong }: { k: string; v: string; strong?: boolean }) {
  return (
    <div className={`flex justify-between ${strong ? 'border-t border-line pt-1.5 font-semibold' : ''}`}>
      <dt className={strong ? '' : 'text-muted'}>{k}</dt>
      <dd>{v}</dd>
    </div>
  );
}
