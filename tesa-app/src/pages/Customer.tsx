import { useCallback, useEffect, useMemo, useState } from 'react';
import { Link, Route, Routes, useNavigate, useParams } from 'react-router-dom';
import {
  JOB_COLUMNS, OPEN_STATUSES, rpc, supabase, ugx, useLive, useMenu, useSession, when,
  type Job, type JobItem, type Quote, type Settings,
} from '../lib';
import { ActionButton, ErrorNote, Icon, Loading, Logo, PhoneSignIn, Row, StatusPill, Timeline } from '../ui';

export default function Customer() {
  const session = useSession();
  if (session === undefined) return <Loading />;
  if (!session) return <PhoneSignIn title="Book a vetted technician" intro="Sign in with your phone number. We send you a code by SMS." />;
  return (
    <div className="app">
      <header className="appbar">
        <Logo to="/app" />
        <nav className="tabs">
          <Link to="/app">Book</Link>
          <Link to="/app/jobs">My jobs</Link>
          <button className="linkbtn" onClick={() => supabase.auth.signOut()}>Sign out</button>
        </nav>
      </header>
      <main className="scroll">
        <Routes>
          <Route index element={<Menu />} />
          <Route path="book/:itemId" element={<Book userId={session.user.id} />} />
          <Route path="jobs" element={<MyJobs userId={session.user.id} />} />
          <Route path="jobs/:id" element={<JobPage />} />
        </Routes>
      </main>
    </div>
  );
}

function Menu() {
  const { trades, items } = useMenu();
  const [open, setOpen] = useState<string | null>(null);
  const [q, setQ] = useState('');
  const found = useMemo(() => q.trim().length < 2 ? [] :
    items.filter((i) => i.name.toLowerCase().includes(q.trim().toLowerCase())), [q, items]);
  if (!trades.length) return <Loading />;
  return (
    <div className="stack">
      <section className="hero-card">
        <span className="eyebrow">Kampala · Ntinda pilot</span>
        <h2>What needs fixing?</h2>
        <p>Vetted, police-cleared technicians. Fixed prices for common jobs. Your money is held by Tesa until you confirm the work.</p>
      </section>
      <label className="searchbox"><input placeholder="Try “socket”, “leak” or “battery”" value={q}
        onChange={(e) => setQ(e.target.value)} aria-label="Search jobs" /></label>
      {found.length > 0 && <div className="stack">{found.map((it) => <ItemRow key={it.id} it={it} />)}</div>}
      <div className="cats">
        {trades.map((t) => (
          <button key={t.id} className="cat" aria-pressed={open === t.id} onClick={() => setOpen(open === t.id ? null : t.id)}>
            <span className="ic"><Icon name={t.icon} /></span>{t.name}
          </button>
        ))}
      </div>
      {open && (
        <div className="stack">
          <h3 className="sec-title">{trades.find((t) => t.id === open)?.name}</h3>
          {items.filter((i) => i.trade_id === open).map((it) => <ItemRow key={it.id} it={it} />)}
        </div>
      )}
      <div className="card">
        <div className="promise"><Icon name="shield" /><p>Every technician is ID-checked, police-cleared and trade-tested.</p></div>
        <div className="promise"><Icon name="tag" /><p>Parts are extra and listed with receipts. You approve every part before it is bought.</p></div>
        <div className="promise"><Icon name="wallet" /><p>Pay Tesa, never the technician. We release the money only after you confirm.</p></div>
      </div>
    </div>
  );
}

function ItemRow({ it }: { it: JobItem }) {
  return (
    <Link className="opt" to={'/app/book/' + it.id}>
      <span className="txt"><b>{it.name}</b>
        <small>{it.duration}{it.kind === 'fixed' ? ' · Fixed price' : ' · Site visit, then a quote'}</small></span>
      <span className="price">{it.kind === 'fixed' ? ugx(it.price) : it.range_label}</span>
    </Link>
  );
}

function nextSlots() {
  const out: Date[] = [];
  const now = new Date();
  for (let d = 0; d < 7; d++) {
    for (const h of [8, 10, 12, 14, 16]) {
      const t = new Date(now); t.setDate(now.getDate() + d); t.setHours(h, 0, 0, 0);
      if (t.getTime() > now.getTime() + 60 * 60 * 1000) out.push(t);
    }
  }
  return out;
}

function Book({ userId }: { userId: string }) {
  const { itemId } = useParams();
  const nav = useNavigate();
  const { items, settings } = useMenu();
  const it = items.find((i) => i.id === itemId);
  const slots = useMemo(nextSlots, []);
  const days = useMemo(() => Array.from(new Set(slots.map((s) => s.toDateString()))), [slots]);
  const [day, setDay] = useState<string | null>(null);
  const [f, setF] = useState({ name: '', area: 'Ntinda', plot: '', road: '', landmark: '', note: '', slot: '', urgent: false, forOther: false, forName: '', forPhone: '' });
  const [needName, setNeedName] = useState(false);
  const [err, setErr] = useState<unknown>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    supabase.from('profiles').select('full_name').eq('id', userId).single()
      .then(({ data }) => setNeedName(!data?.full_name));
    supabase.from('addresses').select('*').eq('customer_id', userId).order('created_at', { ascending: false }).limit(1)
      .then(({ data }) => { const a = data?.[0]; if (a) setF((x) => ({ ...x, area: a.area, plot: a.plot || '', road: a.road || '', landmark: a.landmark })); });
  }, [userId]);

  if (!it || !settings) return <Loading />;
  const base = it.kind === 'fixed' ? it.price! : settings.site_visit_fee;
  const urg = f.urgent ? settings.urgent_fee : 0;
  const set = (k: keyof typeof f) => (e: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement>) => setF({ ...f, [k]: e.target.value });
  const shownDay = day || days[0];

  async function submit() {
    setErr(null);
    if (needName && !f.name.trim()) return setErr('Please add your name');
    if (!f.area.trim() || !f.landmark.trim()) return setErr('Please add your area and a landmark the technician can find');
    const slotAt = f.urgent ? new Date(Date.now() + 60 * 60 * 1000).toISOString() : f.slot;
    if (!slotAt) return setErr('Please pick a time');
    setBusy(true);
    try {
      if (needName) await supabase.from('profiles').update({ full_name: f.name.trim() }).eq('id', userId);
      await supabase.from('addresses').insert({ customer_id: userId, area: f.area.trim(), plot: f.plot || null, road: f.road || null, landmark: f.landmark.trim() });
      const res = await rpc<{ id: string }[]>('create_job', {
        p_item: it!.id, p_area: f.area, p_landmark: f.landmark, p_slot: slotAt,
        p_plot: f.plot || null, p_road: f.road || null, p_note: f.note || null, p_urgent: f.urgent,
        p_for_name: f.forOther ? f.forName || null : null, p_for_phone: f.forOther ? f.forPhone || null : null,
        p_channel: 'customer_app',
      });
      nav('/app/jobs/' + res[0].id);
    } catch (e) { setErr(e); } finally { setBusy(false); }
  }

  return (
    <div className="stack">
      <Link to="/app" className="backbtn"><Icon name="back" size={16} /> Menu</Link>
      <div className="card">
        <h2>{it.name}</h2>
        <p className="small muted">{it.duration}</p>
        {it.kind === 'fixed'
          ? <><Row label="Labour, fixed price" value={ugx(it.price)} /><p className="xs muted">Parts are extra, listed with receipts. You approve every part first.</p></>
          : <><Row label="Site visit now" value={ugx(settings.site_visit_fee)} /><Row label="Estimated job" value={it.range_label} />
            <p className="xs muted">The technician inspects and sends a quote. The visit fee is credited to the job if you go ahead.</p></>}
      </div>

      {needName && <label className="field"><span className="label">Your name</span><input value={f.name} onChange={set('name')} autoComplete="name" /></label>}

      <h3 className="sec-title">Where?</h3>
      <div className="grid2f">
        <label className="field"><span className="label">Area</span><input value={f.area} onChange={set('area')} /></label>
        <label className="field"><span className="label">Plot or house</span><input value={f.plot} onChange={set('plot')} /></label>
        <label className="field"><span className="label">Road</span><input value={f.road} onChange={set('road')} /></label>
        <label className="field"><span className="label">Landmark</span><input value={f.landmark} onChange={set('landmark')} placeholder="e.g. opposite Capital Shoppers" /></label>
      </div>

      <h3 className="sec-title">When?</h3>
      <label className="toggle card"><span><b>Urgent: send someone now</b><br /><small className="muted">About 60 minutes · + {ugx(settings.urgent_fee)}</small></span>
        <input type="checkbox" checked={f.urgent} onChange={(e) => setF({ ...f, urgent: e.target.checked })} /></label>
      {!f.urgent && <>
        <div className="days">{days.map((d) => {
          const dt = new Date(d);
          return <button key={d} type="button" className="day" aria-pressed={shownDay === d} onClick={() => setDay(d)}>
            {dt.toLocaleDateString('en-GB', { weekday: 'short' })}<b>{dt.getDate()}</b></button>;
        })}</div>
        <div className="chips">{slots.filter((s) => s.toDateString() === shownDay).map((s) => (
          <button key={s.toISOString()} type="button" className="chip" aria-pressed={f.slot === s.toISOString()}
            onClick={() => setF({ ...f, slot: s.toISOString() })}>{s.toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' })}</button>
        ))}</div>
      </>}

      <label className="field"><span className="label">Anything the technician should know?</span>
        <textarea value={f.note} onChange={set('note')} placeholder="e.g. the socket in the kitchen sparks" /></label>

      <label className="toggle"><span>Booking for someone else (family, tenant)?</span>
        <input type="checkbox" checked={f.forOther} onChange={(e) => setF({ ...f, forOther: e.target.checked })} /></label>
      {f.forOther && <div className="grid2f">
        <label className="field"><span className="label">Their name</span><input value={f.forName} onChange={set('forName')} /></label>
        <label className="field"><span className="label">Their phone</span><input value={f.forPhone} onChange={set('forPhone')} inputMode="tel" /></label>
      </div>}

      <div className="card">
        <Row label={it.kind === 'fixed' ? 'Labour' : 'Site visit, credited to the job'} value={ugx(base)} />
        {urg > 0 && <Row label="Urgent call-out" value={ugx(urg)} />}
        <Row label="Parts" value="You approve each one" />
        <Row label="Pay now" value={ugx(base + urg)} total />
      </div>
      <ErrorNote error={err} />
      <button className="btn" disabled={busy} onClick={submit}>{busy ? 'Booking…' : 'Book · ' + ugx(base + urg)}</button>
    </div>
  );
}

function MyJobs({ userId }: { userId: string }) {
  const [jobs, setJobs] = useState<Job[] | null>(null);
  const load = useCallback(() => {
    supabase.from('jobs').select(JOB_COLUMNS).eq('customer_id', userId).order('created_at', { ascending: false })
      .then(({ data }) => setJobs((data as unknown as Job[]) || []));
  }, [userId]);
  useLive(load, ['jobs'], [userId]);
  if (!jobs) return <Loading />;
  const open = jobs.filter((j) => OPEN_STATUSES.includes(j.status));
  const past = jobs.filter((j) => !OPEN_STATUSES.includes(j.status));
  return (
    <div className="stack">
      <h2>My jobs</h2>
      {!jobs.length && <p className="empty">No jobs yet. <Link to="/app">Book your first one</Link>.</p>}
      {open.map((j) => <JobLink key={j.id} j={j} />)}
      {past.length > 0 && <h3 className="sec-title">Past jobs</h3>}
      {past.map((j) => <JobLink key={j.id} j={j} />)}
    </div>
  );
}

function JobLink({ j }: { j: Job }) {
  return (
    <Link className="opt" to={'/app/jobs/' + j.id}>
      <span className="txt"><b>{j.item_name}</b><small>{j.code} · {when(j.slot_at)}</small></span>
      <StatusPill status={j.status} />
    </Link>
  );
}

function JobPage() {
  const { id } = useParams();
  const [job, setJob] = useState<Job | null>(null);
  const [quotes, setQuotes] = useState<Quote[]>([]);
  const [gate, setGate] = useState<string | null>(null);
  const [people, setPeople] = useState<People | null>(null);
  const { settings } = useMenu();

  const load = useCallback(async () => {
    const { data } = await supabase.from('jobs').select(JOB_COLUMNS).eq('id', id!).single();
    const j = data as unknown as Job;
    setJob(j);
    const q = await supabase.from('quotes').select('*').eq('job_id', id!).order('created_at');
    setQuotes((q.data as Quote[]) || []);
    if (j && ['finding', 'assigned', 'on_the_way', 'at_gate'].includes(j.status)) setGate(await rpc<string>('job_gate_code', { p_job: id }));
    else setGate(null);
    if (j?.technician_id) setPeople((await rpc<People[]>('job_people', { p_job: id }))[0] || null);
  }, [id]);
  useLive(load, ['jobs', 'quotes'], [id], 15000);

  if (!job) return <Loading />;
  const waiting = quotes.filter((q) => q.status === 'waiting');
  return (
    <div className="stack">
      <Link to="/app/jobs" className="backbtn"><Icon name="back" size={16} /> My jobs</Link>
      <div className="card">
        <div className="row"><span className="muted">{job.code}</span><StatusPill status={job.status} /></div>
        <h2>{job.item_name}</h2>
        <p className="small muted"><Icon name="pin" size={14} /> {[job.plot, job.road, job.area].filter(Boolean).join(', ')} · {job.landmark}</p>
        <p className="small muted"><Icon name="clock" size={14} /> {job.urgent ? 'Urgent, about 60 minutes' : when(job.slot_at)}</p>
      </div>

      {job.status === 'awaiting_payment' && settings && <PayCard job={job} settings={settings} />}

      {gate && <div className="code"><div><span className="label">Gate code</span><br /><small>Give it to the technician at your gate. Never share it before.</small></div><b>{gate}</b></div>}

      {people?.tech_code && ['assigned', 'on_the_way', 'at_gate', 'inspecting', 'quote_ready', 'working', 'check_work'].includes(job.status) && (
        <div className="card"><div className="tech"><span className="avatar"><Icon name="user" /></span>
          <span className="who"><b>{people.tech_name || 'Your technician'}</b>
            <small>{people.tech_code} · {people.jobs_done} jobs{people.rating ? ' · ★ ' + people.rating : ''}</small>
            <span className="pill gold"><Icon name="shield" size={13} /> {people.badge} badge · Police-cleared</span></span></div></div>
      )}

      {waiting.map((q) => <QuoteCard key={q.id} q={q} job={job} />)}

      {job.status === 'check_work' && <CheckWork job={job} hours={settings?.auto_release_hours || 48} />}
      {job.status === 'problem' && <div className="card"><b>Problem reported</b><p className="small muted">Your money is on hold. The Tesa team will call you to sort it out.</p></div>}
      {job.status === 'released' && <div className="card"><b>Thank you!</b><p className="small muted">The work is confirmed and the technician has been paid. Your work has a 30-day guarantee.</p></div>}
      {job.status === 'visit_fee_only' && <div className="card"><b>Quote declined</b><p className="small muted">You paid only the site visit fee. No more will be charged.</p></div>}

      <div className="card"><Timeline status={job.status} /></div>

      {['awaiting_payment', 'finding', 'assigned', 'on_the_way'].includes(job.status) && (
        <ActionButton className="btn bad" onClick={async () => {
          const fee = job.status === 'on_the_way' ? ` The technician is already on the way, so ${ugx(settings?.cancel_fee)} goes to them as a call-out fee.` : '';
          if (!confirm('Cancel this job?' + fee)) return;
          await rpc('cancel_job', { p_job: job.id });
        }}>Cancel the job</ActionButton>
      )}
    </div>
  );
}

interface People { tech_name: string | null; tech_code: string | null; badge: string | null; rating: number | null; jobs_done: number | null; customer_name: string | null }

function PayCard({ job, settings }: { job: Job; settings: Settings }) {
  return (
    <div className="card" style={{ borderColor: 'var(--camel)' }}>
      <span className="pill warn">Pay to confirm</span>
      <b>Pay {ugx(job.labour + job.urgent_fee)} to Tesa</b>
      <p className="small muted">{settings.pay_instructions}</p>
      {settings.pay_number && <Row label="Tesa number" value={settings.pay_number} />}
      <Row label="Reason / reference" value={job.code} />
      <p className="xs muted">This page updates by itself once the payment is confirmed.</p>
    </div>
  );
}

function QuoteCard({ q, job }: { q: Quote; job: Job }) {
  const due = q.kind === 'quote' ? Math.max(q.total - job.labour, 0) : q.total;
  return (
    <div className="card" style={{ borderColor: 'var(--camel)' }}>
      <span className="pill warn">Needs your OK</span>
      <b>{q.kind === 'quote' ? 'Your quote is ready' : 'The technician needs parts'}</b>
      {q.lines.map((l, i) => <Row key={i} label={`${l.description} (${l.type})`} value={ugx(l.cost)} />)}
      {q.kind === 'quote' && <Row label="Site visit already paid" value={'− ' + ugx(job.labour)} />}
      <Row label="To pay" value={ugx(due)} total />
      <p className="xs muted">Paid to Tesa and held until you confirm the work. Parts are refunded to the technician at the receipt price.</p>
      <div className="btnrow">
        <ActionButton className="btn sec" onClick={() => rpc('decide_quote', { p_quote: q.id, p_approve: false })}>Decline</ActionButton>
        <ActionButton onClick={() => rpc('decide_quote', { p_quote: q.id, p_approve: true })}>Approve</ActionButton>
      </div>
    </div>
  );
}

function CheckWork({ job, hours }: { job: Job; hours: number }) {
  const [stars, setStars] = useState(5);
  const [comment, setComment] = useState('');
  const [problem, setProblem] = useState(false);
  const [reason, setReason] = useState('');
  return (
    <div className="card" style={{ borderColor: 'var(--camel)' }}>
      <b>The technician says the job is done</b>
      <p className="small muted">Check the work. If you do nothing, the payment is released {hours} hours after the job was marked done.</p>
      {!problem ? <>
        <div className="stars" role="radiogroup" aria-label="Rating">
          {[1, 2, 3, 4, 5].map((n) => <button key={n} type="button" className={n <= stars ? 'on' : ''} aria-label={n + ' stars'} onClick={() => setStars(n)}>★</button>)}
        </div>
        <label className="field"><span className="label">Comment (optional)</span><input value={comment} onChange={(e) => setComment(e.target.value)} /></label>
        <ActionButton className="btn good" onClick={() => rpc('confirm_job', { p_job: job.id, p_stars: stars, p_comment: comment || null })}>All good, release payment</ActionButton>
        <button className="btn bad" onClick={() => setProblem(true)}>Report a problem</button>
      </> : <>
        <label className="field"><span className="label">What is wrong?</span><textarea value={reason} onChange={(e) => setReason(e.target.value)} /></label>
        <ActionButton className="btn bad" onClick={() => rpc('report_problem', { p_job: job.id, p_reason: reason, p_wants: null })}>Send to the Tesa team</ActionButton>
        <button className="linkbtn" onClick={() => setProblem(false)}>Back</button>
      </>}
    </div>
  );
}
