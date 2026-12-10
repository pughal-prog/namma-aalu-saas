'use client';

import { useSearchParams } from 'next/navigation';
import { Suspense, useState } from 'react';
import { Badge, ErrorNote, Shell, useData } from '@/components/ui';
import { api } from '@/lib/api';

interface Partner {
  id: string;
  name: string;
  phone: string;
  city: string;
  status: string;
  kycVerified: boolean;
  online: boolean;
  rating: number;
  jobsDone: number;
  acceptRate: number | null;
  skills: string[];
  upiId: string | null;
}

const FILTERS = ['', 'PENDING_REVIEW', 'APPROVED', 'ONBOARDING', 'SUSPENDED'];

function PartnersList() {
  const params = useSearchParams();
  const [status, setStatus] = useState(params.get('status') ?? '');
  const { data, error, reload } = useData<Partner[]>(`/v1/ops/partners${status ? `?status=${status}` : ''}`, 15_000);
  const [actionError, setActionError] = useState<string | null>(null);

  async function act(id: string, action: 'approve' | 'suspend') {
    if (action === 'suspend' && !window.confirm('Suspend this partner? They go offline and stop getting jobs.')) return;
    setActionError(null);
    try {
      await api(`/v1/ops/partners/${id}/${action}`, { method: 'POST', body: {} });
      await reload();
    } catch (e) {
      setActionError((e as Error).message);
    }
  }

  return (
    <Shell title="Partners">
      <div className="mb-4 flex flex-wrap gap-2" role="group" aria-label="Filter by status">
        {FILTERS.map((f) => (
          <button key={f} className={status === f ? 'btn-primary' : 'btn-ghost'} onClick={() => setStatus(f)}>
            {f ? f.replace(/_/g, ' ').toLowerCase() : 'All'}
          </button>
        ))}
      </div>
      <ErrorNote message={error ?? actionError} />
      <div className="card overflow-x-auto">
        <table className="w-full min-w-[900px]">
          <thead>
            <tr>
              <th className="th">Name</th>
              <th className="th">Phone</th>
              <th className="th">Skills</th>
              <th className="th">Rating</th>
              <th className="th">Jobs</th>
              <th className="th">Accepts</th>
              <th className="th">Status</th>
              <th className="th">Actions</th>
            </tr>
          </thead>
          <tbody>
            {data?.map((p) => (
              <tr key={p.id}>
                <td className="td">
                  <p className="font-medium">{p.name}</p>
                  <p className="text-xs text-muted">
                    {p.city} · {p.upiId ?? 'no UPI'} · {p.kycVerified ? 'KYC done' : 'KYC pending'}
                  </p>
                </td>
                <td className="td">{p.phone}</td>
                <td className="td">{p.skills.join(', ') || '-'}</td>
                <td className="td">★ {p.rating.toFixed(1)}</td>
                <td className="td">{p.jobsDone}</td>
                <td className="td">{p.acceptRate === null ? '-' : `${p.acceptRate}%`}</td>
                <td className="td">
                  <div className="flex flex-wrap items-center gap-2">
                    <Badge value={p.status} />
                    {p.online && <span className="text-xs font-semibold text-emerald-700">online</span>}
                  </div>
                </td>
                <td className="td">
                  <div className="flex gap-2">
                    {p.status !== 'APPROVED' && (
                      <button className="btn-primary" onClick={() => act(p.id, 'approve')} disabled={!p.kycVerified}>
                        Approve
                      </button>
                    )}
                    {p.status !== 'SUSPENDED' && (
                      <button className="btn-danger" onClick={() => act(p.id, 'suspend')}>
                        Suspend
                      </button>
                    )}
                  </div>
                </td>
              </tr>
            ))}
            {data?.length === 0 && (
              <tr>
                <td className="td text-muted" colSpan={8}>
                  No partners here.
                </td>
              </tr>
            )}
          </tbody>
        </table>
      </div>
    </Shell>
  );
}

export default function PartnersPage() {
  return (
    <Suspense>
      <PartnersList />
    </Suspense>
  );
}
