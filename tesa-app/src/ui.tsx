import { useState, type ReactNode } from 'react';
import { Link } from 'react-router-dom';
import { STATUS_LABEL, errorText, normalisePhone, statusTone, supabase, type JobStatus } from './lib';

const PATHS: Record<string, string> = {
  bolt: '<path d="M13 2L4 14h7l-1 8 9-12h-7l1-8z"/>',
  drop: '<path d="M12 3s-6 7-6 11a6 6 0 0012 0c0-4-6-11-6-11z"/>',
  sun: '<circle cx="12" cy="12" r="4"/><path d="M12 2v2M12 20v2M2 12h2M20 12h2M4.9 4.9l1.4 1.4M17.7 17.7l1.4 1.4M4.9 19.1l1.4-1.4M17.7 6.3l1.4-1.4"/>',
  plug: '<path d="M9 2v6M15 2v6M6 8h12v3a6 6 0 01-12 0zM12 17v5"/>',
  hammer: '<path d="M14 6l4 4M3 21l9-9M12.5 4.5l7 7-2.5 2.5-7-7z"/>',
  brush: '<path d="M18 3l3 3-9 9-3-3zM9 12l-4 4a2 2 0 102.8 2.8l4-4"/>',
  cctv: '<path d="M3 7l12 4-2 5L1 12zM15 11l4 1.5M16 16l3 1v4"/>',
  back: '<path d="M15 18l-6-6 6-6"/>',
  chev: '<path d="M9 6l6 6-6 6"/>',
  check: '<path d="M20 6L9 17l-5-5"/>',
  shield: '<path d="M12 2l7 4v6c0 5-3 8-7 10-4-2-7-5-7-10V6l7-4z"/><path d="M9 12l2 2 4-4"/>',
  pin: '<path d="M12 21s-7-6-7-11a7 7 0 0114 0c0 5-7 11-7 11z"/><circle cx="12" cy="10" r="2.5"/>',
  wallet: '<rect x="3" y="6" width="18" height="14" rx="2"/><path d="M16 13h2M3 10h18"/>',
  list: '<path d="M8 6h13M8 12h13M8 18h13M3 6h.01M3 12h.01M3 18h.01"/>',
  home: '<path d="M3 11l9-7 9 7v9a1 1 0 01-1 1h-5v-6H9v6H4a1 1 0 01-1-1z"/>',
  user: '<circle cx="12" cy="8" r="4"/><path d="M4 21c1-4 4-6 8-6s7 2 8 6"/>',
  tag: '<path d="M3 12V3h9l9 9-9 9z"/><circle cx="7.5" cy="7.5" r="1.5"/>',
  clock: '<circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/>',
  alert: '<path d="M12 3l10 18H2z"/><path d="M12 10v4M12 18h.01"/>',
};

export function Icon({ name, size = 20 }: { name: string; size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={1.8}
      strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"
      dangerouslySetInnerHTML={{ __html: PATHS[name] || PATHS.tag }} />
  );
}

export function Logo({ light = false, to = '/' }: { light?: boolean; to?: string }) {
  return (
    <Link to={to} className="logo" aria-label="Tesa home">
      <img src={light ? '/logo-camel.png' : '/logo-navy.png'} alt="Tesa" />
    </Link>
  );
}

export function StatusPill({ status }: { status: JobStatus }) {
  return <span className={'pill ' + statusTone(status)}>{STATUS_LABEL[status]}</span>;
}

export function Row({ label, value, total = false }: { label: ReactNode; value: ReactNode; total?: boolean }) {
  return <div className={'row' + (total ? ' total' : '')}><span>{label}</span><b>{value}</b></div>;
}

export function ErrorNote({ error }: { error: unknown }) {
  if (!error) return null;
  return <p className="error" role="alert">{errorText(error)}</p>;
}

/** A button that shows "Please wait" while its async action runs and reports errors. */
export function ActionButton({ onClick, children, className = 'btn', disabled }: {
  onClick: () => Promise<unknown>; children: ReactNode; className?: string; disabled?: boolean;
}) {
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<unknown>(null);
  return (
    <>
      <button type="button" className={className} disabled={busy || disabled} onClick={async () => {
        setBusy(true); setErr(null);
        try { await onClick(); } catch (e) { setErr(e); } finally { setBusy(false); }
      }}>{busy ? 'Please wait…' : children}</button>
      <ErrorNote error={err} />
    </>
  );
}

/** Phone number, then the 6-digit SMS code. */
export function PhoneSignIn({ title, intro, dark = false }: { title: string; intro: string; dark?: boolean }) {
  const [phone, setPhone] = useState('');
  const [sentTo, setSentTo] = useState<string | null>(null);
  const [code, setCode] = useState('');
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<unknown>(null);

  async function send() {
    const p = normalisePhone(phone);
    if (!p) { setErr('Enter a Ugandan mobile number, like 0772 123456'); return; }
    setBusy(true); setErr(null);
    const { error } = await supabase.auth.signInWithOtp({ phone: p });
    setBusy(false);
    if (error) setErr(error); else setSentTo(p);
  }
  async function verify() {
    if (!sentTo) return;
    setBusy(true); setErr(null);
    const { error } = await supabase.auth.verifyOtp({ phone: sentTo, token: code.trim(), type: 'sms' });
    setBusy(false);
    if (error) setErr(error);
  }

  return (
    <div className={'signin' + (dark ? ' dark' : '')}>
      <div className="card signin-card">
        <h1>{title}</h1>
        <p className="muted">{intro}</p>
        {!sentTo ? (
          <form onSubmit={(e) => { e.preventDefault(); send(); }} className="stack">
            <label className="field"><span className="label">Mobile number</span>
              <div className="prefix"><span>+256</span>
                <input inputMode="tel" autoComplete="tel" placeholder="772 123456" value={phone}
                  onChange={(e) => setPhone(e.target.value)} aria-label="Mobile number" /></div>
            </label>
            <button className="btn" disabled={busy}>{busy ? 'Sending…' : 'Send me a code'}</button>
          </form>
        ) : (
          <form onSubmit={(e) => { e.preventDefault(); verify(); }} className="stack">
            <p className="small">We sent a 6-digit code to <b>{sentTo}</b>.</p>
            <label className="field"><span className="label">Code</span>
              <input className="otp" inputMode="numeric" autoComplete="one-time-code" maxLength={6}
                value={code} onChange={(e) => setCode(e.target.value.replace(/\D/g, ''))} aria-label="SMS code" />
            </label>
            <button className="btn" disabled={busy || code.length < 6}>{busy ? 'Checking…' : 'Sign in'}</button>
            <button type="button" className="linkbtn" onClick={() => { setSentTo(null); setCode(''); }}>Use a different number</button>
          </form>
        )}
        <ErrorNote error={err} />
        <p className="xs muted">By signing in you agree to the Tesa terms and privacy notice.</p>
      </div>
    </div>
  );
}

export function Loading() {
  return <div className="center pad"><div className="spinner" aria-label="Loading" /></div>;
}

const CUSTOMER_STEPS: { s: JobStatus[]; t: string }[] = [
  { s: ['awaiting_payment'], t: 'Booked' },
  { s: ['finding'], t: 'Paid, finding a technician' },
  { s: ['assigned'], t: 'Technician assigned' },
  { s: ['on_the_way'], t: 'On the way' },
  { s: ['at_gate', 'inspecting', 'quote_ready'], t: 'At your gate' },
  { s: ['working'], t: 'Work in progress' },
  { s: ['check_work', 'problem'], t: 'Check the work' },
  { s: ['released', 'completed'], t: 'Done and paid' },
];

export function Timeline({ status }: { status: JobStatus }) {
  if (['cancelled', 'refunded', 'visit_fee_only'].includes(status)) return null;
  const now = CUSTOMER_STEPS.findIndex((x) => x.s.includes(status));
  return (
    <ol className="timeline">
      {CUSTOMER_STEPS.map((x, i) => (
        <li key={x.t} className={i < now || status === 'released' ? 'done' : i === now ? 'now' : ''}>
          <span className="dot">{(i < now || status === 'released') && <Icon name="check" size={12} />}</span>
          <span>{x.t}</span>
        </li>
      ))}
    </ol>
  );
}
