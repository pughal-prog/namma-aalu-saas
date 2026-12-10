'use client';

import Link from 'next/link';
import { useSearchParams } from 'next/navigation';
import { Suspense, useState } from 'react';
import { Badge, ErrorNote, Shell, useData } from '@/components/ui';
import { when } from '@/lib/api';

const STATUSES = ['', 'SEARCHING', 'ASSIGNED', 'ARRIVED', 'IN_PROGRESS', 'COMPLETED', 'PAID', 'UNFULFILLED', 'CANCELLED'];

interface Row {
  id: string;
  code: string;
  status: string;
  urgent: boolean;
  slotStart: string | null;
  createdAt: string;
  service: string;
  area: string;
  customerPhone: string;
  partner: { name: string } | null;
}

function BookingsList() {
  const params = useSearchParams();
  const [status, setStatus] = useState(params.get('status') ?? '');
  const [q, setQ] = useState('');
  const [search, setSearch] = useState('');
  const qs = new URLSearchParams({ take: '100', ...(status ? { status } : {}), ...(search ? { q: search } : {}) });
  const { data, error } = useData<Row[]>(`/v1/ops/bookings?${qs}`, 10_000);

  return (
    <Shell title="Bookings">
      <form
        className="mb-4 flex flex-wrap gap-3"
        onSubmit={(e) => {
          e.preventDefault();
          setSearch(q.trim());
        }}
      >
        <label className="sr-only" htmlFor="status">
          Status
        </label>
        <select id="status" className="input w-auto" value={status} onChange={(e) => setStatus(e.target.value)}>
          {STATUSES.map((s) => (
            <option key={s} value={s}>
              {s ? s.replace(/_/g, ' ').toLowerCase() : 'All statuses'}
            </option>
          ))}
        </select>
        <label className="sr-only" htmlFor="q">
          Search by code or phone
        </label>
        <input id="q" className="input max-w-xs" placeholder="Booking code or phone" value={q} onChange={(e) => setQ(e.target.value)} />
        <button className="btn-ghost">Search</button>
      </form>
      <ErrorNote message={error} />
      <div className="card overflow-x-auto">
        <table className="w-full min-w-[760px]">
          <thead>
            <tr>
              <th className="th">Code</th>
              <th className="th">Service</th>
              <th className="th">Area</th>
              <th className="th">Customer</th>
              <th className="th">Partner</th>
              <th className="th">When</th>
              <th className="th">Status</th>
            </tr>
          </thead>
          <tbody>
            {data?.map((b) => (
              <tr key={b.id} className="hover:bg-jasmine">
                <td className="td font-mono whitespace-nowrap">
                  <Link href={`/bookings/${b.id}`} className="text-teal hover:underline">
                    {b.code}
                  </Link>
                </td>
                <td className="td">{b.service}</td>
                <td className="td">{b.area}</td>
                <td className="td">{b.customerPhone}</td>
                <td className="td">{b.partner?.name ?? '-'}</td>
                <td className="td text-muted">{b.urgent ? 'Urgent' : when(b.slotStart)}</td>
                <td className="td">
                  <Badge value={b.status} />
                </td>
              </tr>
            ))}
            {data?.length === 0 && (
              <tr>
                <td className="td text-muted" colSpan={7}>
                  No bookings match.
                </td>
              </tr>
            )}
          </tbody>
        </table>
      </div>
    </Shell>
  );
}

export default function BookingsPage() {
  return (
    <Suspense>
      <BookingsList />
    </Suspense>
  );
}
