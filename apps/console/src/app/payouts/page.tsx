'use client';

import { useState } from 'react';
import { Badge, ErrorNote, Shell, useData } from '@/components/ui';
import { api, rupees, when } from '@/lib/api';

interface Payout {
  id: string;
  amount: number;
  status: string;
  providerRef: string | null;
  createdAt: string;
  partner: { displayName: string; upiId: string | null };
}

interface TrialBalance {
  accounts: { account: string; debit: number; credit: number }[];
  totalDebit: number;
  totalCredit: number;
  balanced: boolean;
}

export default function PayoutsPage() {
  const payouts = useData<Payout[]>('/v1/ops/payouts');
  const tb = useData<TrialBalance>('/v1/ops/ledger/trial-balance');
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  async function run() {
    if (!window.confirm('Pay every partner what the ledger says they are owed?')) return;
    setBusy(true);
    setError(null);
    try {
      const r = await api<{ count: number }>('/v1/ops/payouts/run', { method: 'POST', body: {} });
      setMessage(r.count ? `Paid ${r.count} partner${r.count > 1 ? 's' : ''}.` : 'Nobody is owed anything right now.');
      await Promise.all([payouts.reload(), tb.reload()]);
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <Shell
      title="Payouts and ledger"
      actions={
        <button className="btn-primary" onClick={run} disabled={busy}>
          Run payouts now
        </button>
      }
    >
      <p className="mb-4 max-w-2xl text-sm text-muted">Payouts also run automatically every day at 9 pm IST. Partners paid through Razorpay Route at payment time are not paid twice.</p>
      <ErrorNote message={error ?? payouts.error ?? tb.error} />
      {message && <p className="mb-4 rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-3 text-sm text-emerald-900">{message}</p>}
      <div className="grid gap-6 xl:grid-cols-2">
        <section className="card overflow-x-auto">
          <h2 className="px-5 pt-4 font-semibold">Recent payouts</h2>
          <table className="mt-2 w-full min-w-[520px]">
            <thead>
              <tr>
                <th className="th">Partner</th>
                <th className="th">Amount</th>
                <th className="th">When</th>
                <th className="th">Status</th>
              </tr>
            </thead>
            <tbody>
              {payouts.data?.map((p) => (
                <tr key={p.id}>
                  <td className="td">
                    {p.partner.displayName}
                    <p className="text-xs text-muted">{p.partner.upiId}</p>
                  </td>
                  <td className="td">{rupees(p.amount)}</td>
                  <td className="td text-muted">{when(p.createdAt)}</td>
                  <td className="td">
                    <Badge value={p.status} />
                  </td>
                </tr>
              ))}
              {payouts.data?.length === 0 && (
                <tr>
                  <td className="td text-muted" colSpan={4}>
                    No payouts yet.
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </section>
        <section className="card overflow-x-auto">
          <div className="flex items-center justify-between px-5 pt-4">
            <h2 className="font-semibold">Trial balance</h2>
            {tb.data && (
              <span className={`text-sm font-semibold ${tb.data.balanced ? 'text-emerald-700' : 'text-red-700'}`}>
                {tb.data.balanced ? 'Balanced' : 'NOT balanced'}
              </span>
            )}
          </div>
          <table className="mt-2 w-full min-w-[520px]">
            <thead>
              <tr>
                <th className="th">Account</th>
                <th className="th">Debit</th>
                <th className="th">Credit</th>
              </tr>
            </thead>
            <tbody>
              {tb.data?.accounts.map((a) => (
                <tr key={a.account}>
                  <td className="td font-mono text-xs">{a.account}</td>
                  <td className="td">{rupees(a.debit)}</td>
                  <td className="td">{rupees(a.credit)}</td>
                </tr>
              ))}
              {tb.data && (
                <tr className="font-semibold">
                  <td className="td">Total</td>
                  <td className="td">{rupees(tb.data.totalDebit)}</td>
                  <td className="td">{rupees(tb.data.totalCredit)}</td>
                </tr>
              )}
            </tbody>
          </table>
        </section>
      </div>
    </Shell>
  );
}
