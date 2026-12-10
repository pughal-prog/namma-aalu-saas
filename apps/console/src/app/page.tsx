'use client';

import Link from 'next/link';
import { Badge, ErrorNote, Shell, Stat, useData } from '@/components/ui';
import { rupees, when } from '@/lib/api';

interface Dashboard {
  bookingsToday: number;
  byStatus: Record<string, number>;
  gmvToday: number;
  platformRevenueToday: number;
  onlinePartners: number;
  pendingPartners: number;
  unfulfilled: number;
}

interface BookingRow {
  id: string;
  code: string;
  status: string;
  urgent: boolean;
  service: string;
  area: string;
  createdAt: string;
  partner: { name: string } | null;
}

const LIVE = ['SEARCHING', 'ASSIGNED', 'ARRIVED', 'IN_PROGRESS', 'COMPLETED'];

export default function DashboardPage() {
  const dash = useData<Dashboard>('/v1/ops/dashboard', 10_000);
  const recent = useData<BookingRow[]>('/v1/ops/bookings?take=10', 10_000);
  const d = dash.data;
  const live = d ? LIVE.reduce((s, k) => s + (d.byStatus[k] ?? 0), 0) : 0;

  return (
    <Shell title="Today">
      <ErrorNote message={dash.error ?? recent.error} />
      {d && (
        <div className="grid grid-cols-[repeat(auto-fit,minmax(200px,1fr))] gap-4">
          <Stat label="Bookings today" value={d.bookingsToday} />
          <Stat label="Live jobs" value={live} hint="Searching to awaiting payment" />
          <Stat label="Paid today (GMV)" value={rupees(d.gmvToday)} />
          <Stat label="Platform revenue today" value={rupees(d.platformRevenueToday)} hint="Commission + visit fees" />
          <Stat label="Partners online" value={d.onlinePartners} />
        </div>
      )}

      {d && (d.unfulfilled > 0 || d.pendingPartners > 0) && (
        <div className="mt-6 flex flex-wrap gap-3">
          {d.unfulfilled > 0 && (
            <Link href="/bookings?status=UNFULFILLED" className="rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-sm font-medium text-red-800">
              {d.unfulfilled} booking{d.unfulfilled > 1 ? 's' : ''} found no partner: assign by hand
            </Link>
          )}
          {d.pendingPartners > 0 && (
            <Link href="/partners?status=PENDING_REVIEW" className="rounded-xl border border-amber-200 bg-amber-50 px-4 py-3 text-sm font-medium text-amber-900">
              {d.pendingPartners} partner{d.pendingPartners > 1 ? 's' : ''} waiting for approval
            </Link>
          )}
        </div>
      )}

      <section className="card mt-6 overflow-x-auto">
        <div className="flex items-center justify-between px-4 pt-4">
          <h2 className="font-semibold">Latest bookings</h2>
          <Link href="/bookings" className="text-sm font-medium text-teal">
            See all
          </Link>
        </div>
        <table className="mt-2 w-full min-w-[640px]">
          <thead>
            <tr>
              <th className="th">Code</th>
              <th className="th">Service</th>
              <th className="th">Area</th>
              <th className="th">Partner</th>
              <th className="th">Status</th>
              <th className="th">Created</th>
            </tr>
          </thead>
          <tbody>
            {recent.data?.map((b) => (
              <tr key={b.id} className="hover:bg-jasmine">
                <td className="td font-mono whitespace-nowrap">
                  <Link href={`/bookings/${b.id}`} className="text-teal underline-offset-2 hover:underline">
                    {b.code}
                  </Link>
                  {b.urgent && <span className="ml-2 rounded bg-marigold/20 px-1.5 text-xs font-semibold text-ink">urgent</span>}
                </td>
                <td className="td">{b.service}</td>
                <td className="td">{b.area}</td>
                <td className="td">{b.partner?.name ?? '-'}</td>
                <td className="td">
                  <Badge value={b.status} />
                </td>
                <td className="td text-muted">{when(b.createdAt)}</td>
              </tr>
            ))}
            {recent.data?.length === 0 && (
              <tr>
                <td className="td text-muted" colSpan={6}>
                  No bookings yet.
                </td>
              </tr>
            )}
          </tbody>
        </table>
      </section>
    </Shell>
  );
}
