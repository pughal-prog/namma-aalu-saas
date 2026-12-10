'use client';

import Link from 'next/link';
import { usePathname, useRouter } from 'next/navigation';
import { useCallback, useEffect, useState, type ReactNode } from 'react';
import { api, getSession, setSession } from '@/lib/api';

export function Mark({ size = 36 }: { size?: number }) {
  return (
    <svg viewBox="0 0 120 120" width={size} height={size} aria-hidden="true">
      <rect width="120" height="120" rx="28" fill="#0E6E6B" />
      <path d="M30 64L60 32L90 64" fill="none" stroke="#FFF8EC" strokeWidth="10" strokeLinecap="round" strokeLinejoin="round" />
      <path d="M45 56H75" stroke="#FFF8EC" strokeWidth="7" strokeLinecap="round" />
      <path d="M38 80Q60 98 82 80" fill="none" stroke="#F5A524" strokeWidth="9" strokeLinecap="round" />
      <circle cx="36" cy="78" r="8" fill="#F5A524" />
      <circle cx="84" cy="78" r="8" fill="#F5A524" />
      <circle cx="31" cy="73" r="4.5" fill="#0E6E6B" />
      <circle cx="89" cy="73" r="4.5" fill="#0E6E6B" />
    </svg>
  );
}

const NAV = [
  { href: '/', label: 'Dashboard' },
  { href: '/bookings', label: 'Bookings' },
  { href: '/partners', label: 'Partners' },
  { href: '/catalog', label: 'Catalogue' },
  { href: '/payouts', label: 'Payouts and ledger' },
];

export function Shell({ title, actions, children }: { title: string; actions?: ReactNode; children: ReactNode }) {
  const router = useRouter();
  const pathname = usePathname();
  const [ready, setReady] = useState(false);

  useEffect(() => {
    if (!getSession()) router.replace('/login');
    else setReady(true);
  }, [router]);

  if (!ready) return null;
  return (
    <div className="flex min-h-screen flex-wrap">
      <aside className="w-full border-b border-line bg-white p-4 md:min-h-screen md:w-60 md:border-r md:border-b-0">
        <div className="mb-6 flex items-center gap-3">
          <Mark />
          <div>
            <p className="text-lg leading-tight font-semibold">
              namma <span className="font-bold text-teal">aalu</span>
            </p>
            <p className="text-xs text-muted">Operations</p>
          </div>
        </div>
        <nav className="flex flex-wrap gap-1 md:flex-col" aria-label="Main">
          {NAV.map((n) => {
            const active = n.href === '/' ? pathname === '/' : pathname.startsWith(n.href);
            return (
              <Link
                key={n.href}
                href={n.href}
                className={`rounded-xl px-3 py-2 text-sm font-medium ${active ? 'bg-teal-soft text-teal-dark' : 'text-ink hover:bg-jasmine'}`}
              >
                {n.label}
              </Link>
            );
          })}
        </nav>
        <button
          className="btn-ghost mt-6 w-full"
          onClick={() => {
            const s = getSession();
            if (s) void api('/v1/auth/logout', { method: 'POST', body: { refreshToken: s.refreshToken } }).catch(() => undefined);
            setSession(null);
            router.replace('/login');
          }}
        >
          Log out
        </button>
      </aside>
      <main className="min-w-0 flex-[999_1_560px] p-4 md:p-8">
        <div className="mb-6 flex flex-wrap items-center justify-between gap-3">
          <h1 className="text-2xl font-bold">{title}</h1>
          {actions}
        </div>
        {children}
      </main>
    </div>
  );
}

/** Loads data, re-polls every `pollMs`, and exposes a reload for after actions. */
export function useData<T>(path: string | null, pollMs = 0) {
  const [data, setData] = useState<T | null>(null);
  const [error, setError] = useState<string | null>(null);
  const load = useCallback(async () => {
    if (!path) return;
    try {
      setData(await api<T>(path));
      setError(null);
    } catch (e) {
      setError((e as Error).message);
    }
  }, [path]);
  useEffect(() => {
    void load();
    if (!pollMs) return;
    const t = setInterval(() => void load(), pollMs);
    return () => clearInterval(t);
  }, [load, pollMs]);
  return { data, error, reload: load };
}

const STATUS_STYLE: Record<string, string> = {
  SEARCHING: 'bg-amber-50 text-amber-800 border-amber-200',
  ASSIGNED: 'bg-sky-50 text-sky-800 border-sky-200',
  ARRIVED: 'bg-sky-50 text-sky-800 border-sky-200',
  IN_PROGRESS: 'bg-indigo-50 text-indigo-800 border-indigo-200',
  COMPLETED: 'bg-violet-50 text-violet-800 border-violet-200',
  PAID: 'bg-emerald-50 text-emerald-800 border-emerald-200',
  CANCELLED: 'bg-stone-100 text-stone-700 border-stone-200',
  UNFULFILLED: 'bg-red-50 text-red-800 border-red-200',
  APPROVED: 'bg-emerald-50 text-emerald-800 border-emerald-200',
  PENDING_REVIEW: 'bg-amber-50 text-amber-800 border-amber-200',
  ONBOARDING: 'bg-stone-100 text-stone-700 border-stone-200',
  SUSPENDED: 'bg-red-50 text-red-800 border-red-200',
  PROCESSED: 'bg-emerald-50 text-emerald-800 border-emerald-200',
  CAPTURED: 'bg-emerald-50 text-emerald-800 border-emerald-200',
  REFUNDED: 'bg-stone-100 text-stone-700 border-stone-200',
  FAILED: 'bg-red-50 text-red-800 border-red-200',
};

export function Badge({ value }: { value: string }) {
  return (
    <span className={`inline-flex rounded-full border px-2.5 py-0.5 text-xs font-semibold ${STATUS_STYLE[value] ?? 'border-line bg-white'}`}>
      {value.replace(/_/g, ' ').toLowerCase()}
    </span>
  );
}

export function ErrorNote({ message }: { message: string | null }) {
  if (!message) return null;
  return (
    <p role="alert" className="mb-4 rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-800">
      {message}
    </p>
  );
}

export function Stat({ label, value, hint }: { label: string; value: ReactNode; hint?: string }) {
  return (
    <div className="card p-5">
      <p className="text-sm text-muted">{label}</p>
      <p className="mt-1 text-3xl font-bold">{value}</p>
      {hint && <p className="mt-1 text-xs text-muted">{hint}</p>}
    </div>
  );
}
