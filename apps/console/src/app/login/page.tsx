'use client';

import { useRouter } from 'next/navigation';
import { useState, type FormEvent } from 'react';
import { Mark } from '@/components/ui';
import { api, setSession } from '@/lib/api';

export default function LoginPage() {
  const router = useRouter();
  const [phone, setPhone] = useState('+91');
  const [code, setCode] = useState('');
  const [step, setStep] = useState<'phone' | 'code'>('phone');
  const [devOtp, setDevOtp] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  async function submit(e: FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      if (step === 'phone') {
        const r = await api<{ devOtp?: string }>('/v1/auth/otp/request', { method: 'POST', body: { phone, role: 'ADMIN' } });
        setDevOtp(r.devOtp ?? null);
        setStep('code');
      } else {
        const r = await api<{ accessToken: string; refreshToken: string }>('/v1/auth/otp/verify', {
          method: 'POST',
          body: { phone, role: 'ADMIN', code },
        });
        setSession({ accessToken: r.accessToken, refreshToken: r.refreshToken, phone });
        router.replace('/');
      }
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <main className="flex min-h-screen items-center justify-center p-4">
      <form onSubmit={submit} className="card w-full max-w-sm p-8">
        <div className="mb-6 flex items-center gap-3">
          <Mark size={44} />
          <div>
            <p className="text-xl font-semibold">
              namma <span className="font-bold text-teal">aalu</span>
            </p>
            <p className="text-sm text-muted">Operations console</p>
          </div>
        </div>
        {step === 'phone' ? (
          <>
            <label htmlFor="phone" className="mb-1 block text-sm font-medium">
              Admin mobile number
            </label>
            <input id="phone" className="input" value={phone} onChange={(e) => setPhone(e.target.value.trim())} inputMode="tel" autoFocus />
          </>
        ) : (
          <>
            <label htmlFor="code" className="mb-1 block text-sm font-medium">
              6-digit OTP sent to {phone}
            </label>
            <input id="code" className="input tracking-[0.4em]" value={code} onChange={(e) => setCode(e.target.value.replace(/\D/g, '').slice(0, 6))} inputMode="numeric" autoFocus />
            {devOtp && <p className="mt-2 text-xs text-muted">Dev mode OTP: {devOtp}</p>}
          </>
        )}
        {error && (
          <p role="alert" className="mt-3 text-sm text-red-700">
            {error}
          </p>
        )}
        <button className="btn-primary mt-5 w-full" disabled={busy}>
          {step === 'phone' ? 'Send OTP' : 'Log in'}
        </button>
        {step === 'code' && (
          <button type="button" className="btn-ghost mt-2 w-full" onClick={() => setStep('phone')}>
            Change number
          </button>
        )}
      </form>
    </main>
  );
}
