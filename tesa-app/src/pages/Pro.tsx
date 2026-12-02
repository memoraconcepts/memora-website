import { useCallback, useEffect, useState } from 'react';
import { Link, Route, Routes, useParams } from 'react-router-dom';
import {
  JOB_COLUMNS, OPEN_STATUSES, rpc, supabase, ugx, useLive, useSession, when,
  type Job, type Payment, type Quote, type QuoteLine, type Technician,
} from '../lib';
import { ActionButton, ErrorNote, Icon, Loading, Logo, PhoneSignIn, Row, StatusPill } from '../ui';

const TRADES = ['Electrical', 'Plumbing', 'Solar', 'Carpentry', 'Painting'];

export default function Pro() {
  const session = useSession();
  const [tech, setTech] = useState<Technician | null | undefined>(undefined);

  const loadTech = useCallback(async () => {
    if (!session) return;
    const { data } = await supabase.from('technicians').select('*').eq('id', session.user.id).maybeSingle();
    setTech((data as Technician) || null);
  }, [session]);
  useEffect(() => { loadTech(); }, [loadTech]);

  if (session === undefined) return <Loading />;
  if (!session) return <PhoneSignIn dark title="Tesa Pro" intro="For Tesa technicians. Sign in with your phone number to see jobs or to apply." />;
  if (tech === undefined) return <Loading />;

  return (
    <div className="app pro">
      <header className="appbar dark">
        <Logo light to="/pro" />
        {tech && <nav className="tabs">
          <Link to="/pro">Jobs</Link>
          <Link to="/pro/earnings">Earnings</Link>
          <button className="linkbtn" onClick={() => supabase.auth.signOut()}>Sign out</button>
        </nav>}
      </header>
      <main className="scroll">
        {!tech ? <Apply userId={session.user.id} phone={session.user.phone || ''} /> :
          tech.status === 'suspended' ? <div className="card"><b>Your account is paused</b><p className="small muted">Please call the Tesa team.</p></div> :
          <Routes>
            <Route index element={<Jobs tech={tech} reload={loadTech} />} />
            <Route path="job/:id" element={<ProJob />} />
            <Route path="earnings" element={<Earnings tech={tech} reload={loadTech} />} />
          </Routes>}
      </main>
    </div>
  );
}

function Apply({ userId, phone }: { userId: string; phone: string }) {
  const [existing, setExisting] = useState<{ stage: string; trade: string } | null | undefined>(undefined);
  const [f, setF] = useState({ name: '', trade: 'Electrical', years: '1–3 years', areas: 'Ntinda' });
  const [err, setErr] = useState<unknown>(null);
  const load = useCallback(() => {
    supabase.from('applications').select('stage, trade').eq('user_id', userId).order('created_at', { ascending: false }).limit(1)
      .then(({ data }) => setExisting(data?.[0] || null));
  }, [userId]);
  useEffect(load, [load]);
  if (existing === undefined) return <Loading />;
  if (existing) return (
    <div className="card">
      <span className="pill warn">Application received</span>
      <h2>Thank you for applying</h2>
      <p className="small muted">Trade: {existing.trade}. Stage: {existing.stage.replace('_', ' ')}. The Tesa vetting team will call you to check your ID, police clearance and certificates and to book your trade test.</p>
    </div>
  );
  return (
    <div className="stack">
      <section className="hero-card"><span className="eyebrow">Join Tesa Pro</span><h2>Get steady jobs. Get paid on time.</h2>
        <p>Tesa sends you jobs near you with the price agreed up front. You keep 85% of labour and 100% of parts and tips.</p></section>
      <label className="field"><span className="label">Full name</span><input value={f.name} onChange={(e) => setF({ ...f, name: e.target.value })} /></label>
      <label className="field"><span className="label">Trade</span>
        <select value={f.trade} onChange={(e) => setF({ ...f, trade: e.target.value })}>{TRADES.map((t) => <option key={t}>{t}</option>)}</select></label>
      <label className="field"><span className="label">Years of experience</span>
        <select value={f.years} onChange={(e) => setF({ ...f, years: e.target.value })}>{['Under 1 year', '1–3 years', '3–5 years', '5–10 years', 'Over 10 years'].map((t) => <option key={t}>{t}</option>)}</select></label>
      <label className="field"><span className="label">Areas you work in</span><input value={f.areas} onChange={(e) => setF({ ...f, areas: e.target.value })} placeholder="Ntinda, Kyanja, Najjera" /></label>
      <p className="xs muted">You will need your national ID, a police clearance letter and any trade certificates at the vetting visit.</p>
      <ErrorNote error={err} />
      <ActionButton onClick={async () => {
        if (!f.name.trim()) { setErr('Please add your full name'); return; }
        const { error } = await supabase.from('applications').insert({ user_id: userId, full_name: f.name.trim(), phone: phone.replace('+', ''), trade: f.trade, years: f.years, areas: f.areas });
        if (error) throw error;
        load();
      }}>Send my application</ActionButton>
    </div>
  );
}

interface Offer { id: string; code: string; item_name: string; kind: string; area: string; slot_at: string; urgent: boolean; note: string | null; you_earn: number }

function Jobs({ tech, reload }: { tech: Technician; reload: () => void }) {
  const [offers, setOffers] = useState<Offer[]>([]);
  const [mine, setMine] = useState<Job[]>([]);
  const load = useCallback(async () => {
    setOffers(tech.online ? await rpc<Offer[]>('open_jobs') : []);
    const { data } = await supabase.from('jobs').select(JOB_COLUMNS).eq('technician_id', tech.id).order('slot_at');
    setMine((data as unknown as Job[]) || []);
  }, [tech.id, tech.online]);
  useLive(load, ['jobs'], [load], 15000);

  const active = mine.filter((j) => OPEN_STATUSES.includes(j.status));
  return (
    <div className="stack">
      <div className="card toggle">
        <span><b>{tech.online ? 'You are online' : 'You are offline'}</b><br /><small className="muted">{tech.code} · {tech.trade} · {tech.badge} badge</small></span>
        <button className="sw" role="switch" aria-checked={tech.online} aria-label="Online"
          onClick={async () => { await rpc('set_online', { p_online: !tech.online }); reload(); }} />
      </div>
      {tech.police_clearance_expires && new Date(tech.police_clearance_expires) < new Date() &&
        <p className="error">Your police clearance has expired. Renew it to get new jobs.</p>}

      <h3 className="sec-title">New jobs near you</h3>
      {!tech.online && <p className="empty">Go online to see new jobs.</p>}
      {tech.online && !offers.length && <p className="empty">No open jobs right now. We will show them here as they come in.</p>}
      {offers.map((o) => (
        <div key={o.id} className="card offer">
          <div className="row"><span className="muted">{o.code}{o.urgent ? ' · URGENT' : ''}</span><b className="camel">You earn {ugx(o.you_earn)}</b></div>
          <b>{o.item_name}</b>
          <p className="small muted"><Icon name="pin" size={14} /> {o.area} · <Icon name="clock" size={14} /> {o.urgent ? 'Now' : when(o.slot_at)}</p>
          {o.kind === 'site_visit' && <p className="xs muted">Site visit: inspect and send a quote.</p>}
          {o.note && <p className="small">“{o.note}”</p>}
          <ActionButton onClick={async () => { await rpc('accept_job', { p_job: o.id }); load(); }}>Accept job</ActionButton>
        </div>
      ))}

      <h3 className="sec-title">My jobs</h3>
      {!active.length && <p className="empty">No jobs in progress.</p>}
      {active.map((j) => (
        <Link key={j.id} className="opt" to={'/pro/job/' + j.id}>
          <span className="txt"><b>{j.item_name}</b><small>{j.code} · {j.area} · {when(j.slot_at)}</small></span>
          <StatusPill status={j.status} />
        </Link>
      ))}
    </div>
  );
}

function ProJob() {
  const { id } = useParams();
  const [job, setJob] = useState<Job | null>(null);
  const [quotes, setQuotes] = useState<Quote[]>([]);
  const [customer, setCustomer] = useState<string | null>(null);
  const [code, setCode] = useState('');
  const load = useCallback(async () => {
    const { data } = await supabase.from('jobs').select(JOB_COLUMNS).eq('id', id!).single();
    setJob(data as unknown as Job);
    const q = await supabase.from('quotes').select('*').eq('job_id', id!).order('created_at');
    setQuotes((q.data as Quote[]) || []);
    const p = await rpc<{ customer_name: string }[]>('job_people', { p_job: id });
    setCustomer(p[0]?.customer_name || null);
  }, [id]);
  useLive(load, ['jobs', 'quotes'], [id], 15000);
  if (!job) return <Loading />;
  const step = (to: string) => rpc('tech_step', { p_job: job.id, p_to: to });

  return (
    <div className="stack">
      <Link to="/pro" className="backbtn"><Icon name="back" size={16} /> Jobs</Link>
      <div className="card">
        <div className="row"><span className="muted">{job.code}</span><StatusPill status={job.status} /></div>
        <h2>{job.item_name}</h2>
        <p className="small">For {job.booked_for_name || customer || 'the customer'}</p>
        <p className="small muted"><Icon name="pin" size={14} /> {[job.plot, job.road, job.area].filter(Boolean).join(', ')} · {job.landmark}</p>
        <p className="small muted"><Icon name="clock" size={14} /> {job.urgent ? 'Urgent' : when(job.slot_at)}</p>
        {job.note && <p className="small">“{job.note}”</p>}
      </div>

      {job.status === 'assigned' && <ActionButton onClick={() => step('on_the_way')}>Start the trip</ActionButton>}
      {job.status === 'on_the_way' && <ActionButton onClick={() => step('at_gate')}>I have arrived at the gate</ActionButton>}
      {['on_the_way', 'at_gate'].includes(job.status) && (
        <div className="card">
          <b>Gate code</b>
          <p className="small muted">Ask the customer for the 4-digit code in their Tesa app. It proves you are the right technician.</p>
          <input className="otp" inputMode="numeric" maxLength={4} value={code} onChange={(e) => setCode(e.target.value.replace(/\D/g, ''))} aria-label="Gate code" />
          <ActionButton disabled={code.length < 4} onClick={() => rpc('check_gate_code', { p_job: job.id, p_code: code })}>Check code and start</ActionButton>
        </div>
      )}
      {job.status === 'inspecting' && <QuoteBuilder job={job} kind="quote" />}
      {job.status === 'quote_ready' && <div className="card"><b>Quote sent</b><p className="small muted">Waiting for the customer to approve it.</p></div>}
      {job.status === 'working' && <>
        <QuoteBuilder job={job} kind="parts" />
        <ActionButton className="btn good" onClick={() => step('check_work')}>The job is done</ActionButton>
      </>}
      {job.status === 'check_work' && <div className="card"><b>Waiting for the customer to check</b><p className="small muted">You are paid when they confirm, or automatically after 48 hours.</p></div>}
      {job.status === 'problem' && <div className="card"><b>The customer reported a problem</b><p className="small muted">The Tesa team will call you.</p></div>}
      {job.status === 'released' && <div className="card"><b>Paid</b><p className="small muted">Your earnings are in your balance.</p></div>}

      {quotes.length > 0 && <div className="card"><b>Quotes and parts</b>
        {quotes.map((q) => <Row key={q.id} label={`${q.kind === 'quote' ? 'Quote' : 'Parts'} · ${q.status}`} value={ugx(q.total)} />)}</div>}
    </div>
  );
}

function QuoteBuilder({ job, kind }: { job: Job; kind: 'quote' | 'parts' }) {
  const [lines, setLines] = useState<QuoteLine[]>([{ description: '', cost: 0, type: kind === 'quote' ? 'labour' : 'parts' }]);
  const [open, setOpen] = useState(kind === 'quote');
  if (!open) return <button className="btn sec" onClick={() => setOpen(true)}>Ask for parts</button>;
  const total = lines.reduce((a, l) => a + (Number(l.cost) || 0), 0);
  const upd = (i: number, patch: Partial<QuoteLine>) => setLines(lines.map((l, k) => (k === i ? { ...l, ...patch } : l)));
  return (
    <div className="card">
      <b>{kind === 'quote' ? 'Build the quote' : 'Parts request'}</b>
      <p className="xs muted">{kind === 'quote' ? 'List labour and parts separately. The site visit fee is credited to the customer.' : 'Keep the receipt: you are refunded at the receipt price.'}</p>
      {lines.map((l, i) => (
        <div key={i} className="qline">
          <input placeholder="Description" value={l.description} onChange={(e) => upd(i, { description: e.target.value })} aria-label="Description" />
          {kind === 'quote' && <select value={l.type} onChange={(e) => upd(i, { type: e.target.value as QuoteLine['type'] })} aria-label="Type">
            <option value="labour">Labour</option><option value="parts">Parts</option></select>}
          <input inputMode="numeric" placeholder="UGX" value={l.cost || ''} onChange={(e) => upd(i, { cost: Number(e.target.value.replace(/\D/g, '')) })} aria-label="Cost" />
        </div>
      ))}
      <button className="linkbtn" onClick={() => setLines([...lines, { description: '', cost: 0, type: kind === 'quote' ? 'labour' : 'parts' }])}>+ Add a line</button>
      <Row label="Total" value={ugx(total)} total />
      <ActionButton onClick={async () => { await rpc('send_quote', { p_job: job.id, p_kind: kind, p_lines: lines }); if (kind === 'parts') setOpen(false); }}>
        Send to the customer</ActionButton>
    </div>
  );
}

function Earnings({ tech, reload }: { tech: Technician; reload: () => void }) {
  const [pays, setPays] = useState<Payment[]>([]);
  const [num, setNum] = useState(tech.payout_number || '');
  const [amt, setAmt] = useState('');
  const [prov, setProv] = useState('mtn');
  const load = useCallback(() => {
    supabase.from('payments').select('*').eq('technician_id', tech.id).order('created_at', { ascending: false }).limit(50)
      .then(({ data }) => setPays((data as Payment[]) || []));
  }, [tech.id]);
  useEffect(load, [load]);
  return (
    <div className="stack">
      <section className="hero-card"><span className="eyebrow">Your balance</span><h2>{ugx(tech.balance)}</h2>
        <p>{tech.jobs_done} jobs done{tech.rating ? ' · ★ ' + tech.rating : ''}</p></section>
      <div className="card">
        <b>Mobile money number for payouts</b>
        <div className="inrow"><input value={num} onChange={(e) => setNum(e.target.value)} inputMode="tel" aria-label="Payout number" />
          <ActionButton className="btn sm sec" onClick={async () => { await rpc('set_payout_number', { p_number: num }); reload(); }}>Save</ActionButton></div>
      </div>
      <div className="card">
        <b>Withdraw</b>
        <div className="inrow">
          <select value={prov} onChange={(e) => setProv(e.target.value)} aria-label="Network"><option value="mtn">MTN</option><option value="airtel">Airtel</option></select>
          <input inputMode="numeric" placeholder="Amount" value={amt} onChange={(e) => setAmt(e.target.value.replace(/\D/g, ''))} aria-label="Amount" />
        </div>
        <ActionButton disabled={!amt} onClick={async () => { await rpc('request_withdrawal', { p_amount: Number(amt), p_provider: prov }); setAmt(''); reload(); load(); }}>Withdraw to my phone</ActionButton>
        <p className="xs muted">Tesa pays the withdrawal fee. Money arrives once the team sends it.</p>
      </div>
      <h3 className="sec-title">History</h3>
      {!pays.length && <p className="empty">Nothing yet.</p>}
      {pays.map((p) => <Row key={p.id} label={`${p.direction === 'payout' ? 'Earned' : 'Withdrawal'} · ${new Date(p.created_at).toLocaleDateString('en-GB')}${p.status !== 'succeeded' ? ' · ' + p.status : ''}`}
        value={(p.direction === 'withdrawal' ? '− ' : '') + ugx(p.amount)} />)}
    </div>
  );
}
