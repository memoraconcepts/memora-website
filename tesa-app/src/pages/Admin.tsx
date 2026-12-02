import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  JOB_COLUMNS, OPEN_STATUSES, STATUS_LABEL, rpc, supabase, ugx, useLive, useSession, when,
  type Job, type JobItem, type JobStatus, type LogEntry, type Payment, type Settings, type StaffRole, type Technician,
} from '../lib';
import { ActionButton, ErrorNote, Loading, PhoneSignIn, StatusPill } from '../ui';

type Page = 'overview' | 'jobs' | 'problems' | 'money' | 'technicians' | 'prices' | 'team' | 'log';
const ALL: StaffRole[] = ['owner', 'operations', 'dispatcher', 'support', 'finance', 'vetting', 'viewer'];
const PAGES: { id: Page; name: string; roles: StaffRole[] }[] = [
  { id: 'overview', name: 'Overview', roles: ALL },
  { id: 'jobs', name: 'Jobs and dispatch', roles: ['owner', 'operations', 'dispatcher', 'support'] },
  { id: 'problems', name: 'Problems', roles: ['owner', 'operations', 'support', 'finance'] },
  { id: 'money', name: 'Money', roles: ['owner', 'operations', 'finance'] },
  { id: 'technicians', name: 'Technicians', roles: ['owner', 'operations', 'dispatcher', 'vetting'] },
  { id: 'prices', name: 'Prices', roles: ['owner', 'finance'] },
  { id: 'team', name: 'Team and access', roles: ['owner'] },
  { id: 'log', name: 'Activity log', roles: ['owner', 'operations'] },
];
const ROLE_NAME: Record<StaffRole, string> = {
  owner: 'Owner', operations: 'Operations manager', dispatcher: 'Dispatcher', support: 'Customer support',
  finance: 'Finance', vetting: 'Vetting officer', viewer: 'Viewer',
};

/** Signs the team out after 30 minutes without use, as the brief asks. */
function useIdleSignOut(minutes = 30) {
  useEffect(() => {
    let t: ReturnType<typeof setTimeout>;
    const reset = () => { clearTimeout(t); t = setTimeout(() => supabase.auth.signOut(), minutes * 60 * 1000); };
    const evs = ['mousemove', 'keydown', 'touchstart', 'scroll'];
    evs.forEach((e) => window.addEventListener(e, reset, { passive: true }));
    reset();
    return () => { clearTimeout(t); evs.forEach((e) => window.removeEventListener(e, reset)); };
  }, [minutes]);
}

export default function Admin() {
  const session = useSession();
  const [role, setRole] = useState<StaffRole | null | undefined>(undefined);
  const [page, setPage] = useState<Page>('overview');
  useIdleSignOut();
  useEffect(() => {
    if (!session) { setRole(undefined); return; }
    rpc<StaffRole | null>('my_staff_role').then((r) => setRole(r || null));
  }, [session]);

  if (session === undefined) return <Loading />;
  if (!session) return <PhoneSignIn dark title="Tesa team" intro="For the Tesa team only. Sign in with your work phone number." />;
  if (role === undefined) return <Loading />;
  if (!role) return (
    <div className="signin dark"><div className="card signin-card">
      <h1>No team access yet</h1>
      <p className="muted">You are signed in as {session.user.phone}. Ask the Owner to add this number under Team and access.</p>
      <button className="btn sec" onClick={() => supabase.auth.signOut()}>Sign out</button>
    </div></div>
  );
  const pages = PAGES.filter((p) => p.roles.includes(role));
  return (
    <div className="desk">
      <aside className="side">
        <div className="sidebrand"><img src="/logo-camel.png" alt="Tesa" /></div>
        <div className="who">+{session.user.phone}<small>{ROLE_NAME[role]}</small></div>
        {pages.map((p) => <button key={p.id} aria-current={page === p.id ? 'page' : undefined} onClick={() => setPage(p.id)}>{p.name}</button>)}
        <button onClick={() => supabase.auth.signOut()}>Sign out</button>
      </aside>
      <main className="main">
        {page === 'overview' && <Overview />}
        {page === 'jobs' && <Jobs role={role} />}
        {page === 'problems' && <Problems role={role} />}
        {page === 'money' && <Money />}
        {page === 'technicians' && <Technicians role={role} />}
        {page === 'prices' && <Prices canEdit={role === 'owner'} />}
        {page === 'team' && <Team />}
        {page === 'log' && <Log />}
      </main>
    </div>
  );
}

function useJobs() {
  const [jobs, setJobs] = useState<Job[] | null>(null);
  const load = useCallback(() => {
    supabase.from('jobs').select(JOB_COLUMNS).order('created_at', { ascending: false }).limit(500)
      .then(({ data }) => setJobs((data as unknown as Job[]) || []));
  }, []);
  useLive(load, ['jobs'], []);
  return { jobs, reload: load };
}

function Overview() {
  const { jobs } = useJobs();
  if (!jobs) return <Loading />;
  const today = new Date().toDateString();
  const count = (s: JobStatus[]) => jobs.filter((j) => s.includes(j.status)).length;
  const held = jobs.reduce((a, j) => a + j.amount_held, 0);
  return (
    <>
      <div className="mhead"><h2>Overview</h2></div>
      <div className="kpis">
        <div className="kpi"><small>Booked today</small><b>{jobs.filter((j) => new Date(j.created_at).toDateString() === today).length}</b></div>
        <div className="kpi"><small>Waiting for payment</small><b>{count(['awaiting_payment'])}</b></div>
        <div className="kpi"><small>Finding a technician</small><b>{count(['finding'])}</b></div>
        <div className="kpi"><small>Live jobs</small><b>{count(['assigned', 'on_the_way', 'at_gate', 'inspecting', 'quote_ready', 'working', 'check_work'])}</b></div>
        <div className="kpi"><small>Problems open</small><b>{count(['problem'])}</b></div>
        <div className="kpi"><small>Money held in escrow</small><b>{ugx(held)}</b></div>
      </div>
      <JobTable jobs={jobs.filter((j) => OPEN_STATUSES.includes(j.status)).slice(0, 15)} />
    </>
  );
}

function JobTable({ jobs, onPick }: { jobs: Job[]; onPick?: (j: Job) => void }) {
  if (!jobs.length) return <p className="empty">No jobs here.</p>;
  return (
    <div className="tblwrap"><table>
      <thead><tr><th>Job</th><th>What</th><th>Area</th><th>When</th><th>Status</th><th className="r">Held</th></tr></thead>
      <tbody>{jobs.map((j) => (
        <tr key={j.id} className={onPick ? 'click' : ''} onClick={() => onPick?.(j)}>
          <td>{j.code}</td><td>{j.item_name}{j.urgent ? ' · urgent' : ''}</td><td>{j.area}</td>
          <td>{when(j.slot_at)}</td><td><StatusPill status={j.status} /></td><td className="r">{ugx(j.amount_held)}</td>
        </tr>))}</tbody>
    </table></div>
  );
}

function Jobs({ role }: { role: StaffRole }) {
  const { jobs, reload } = useJobs();
  const [filter, setFilter] = useState<'open' | JobStatus | 'all'>('open');
  const [pick, setPick] = useState<Job | null>(null);
  if (!jobs) return <Loading />;
  const shown = jobs.filter((j) => filter === 'all' ? true : filter === 'open' ? OPEN_STATUSES.includes(j.status) : j.status === filter);
  const current = pick && jobs.find((j) => j.id === pick.id);
  return (
    <>
      <div className="mhead"><h2>Jobs and dispatch</h2>
        <select value={filter} onChange={(e) => setFilter(e.target.value as typeof filter)} aria-label="Filter">
          <option value="open">Open jobs</option><option value="all">All jobs</option>
          {Object.entries(STATUS_LABEL).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
        </select></div>
      {current && <JobPanel job={current} role={role} onDone={() => { reload(); }} onClose={() => setPick(null)} />}
      <JobTable jobs={shown} onPick={setPick} />
    </>
  );
}

function JobPanel({ job, role, onDone, onClose }: { job: Job; role: StaffRole; onDone: () => void; onClose: () => void }) {
  const [techs, setTechs] = useState<(Technician & { name: string })[]>([]);
  const [log, setLog] = useState<LogEntry[]>([]);
  const [ref, setRef] = useState('');
  const [provider, setProvider] = useState('mtn');
  const [techId, setTechId] = useState('');
  useEffect(() => {
    supabase.from('technicians').select('*, profiles(full_name)').eq('status', 'active').eq('trade', job.trade)
      .then(({ data }) => setTechs(((data as unknown as (Technician & { profiles: { full_name: string } })[]) || [])
        .map((t) => ({ ...t, name: t.profiles?.full_name || t.code }))));
    supabase.from('activity_log').select('*').eq('job_id', job.id).order('at')
      .then(({ data }) => setLog((data as LogEntry[]) || []));
  }, [job.id, job.trade, job.status]);
  const money = ['owner', 'operations', 'finance'].includes(role);
  const dispatch = ['owner', 'operations', 'dispatcher'].includes(role);
  return (
    <div className="card ops">
      <div className="row"><b>{job.code} · {job.item_name}</b><button className="linkbtn" onClick={onClose}>Close</button></div>
      <p className="small muted">{[job.plot, job.road, job.area].filter(Boolean).join(', ')} · {job.landmark} · {when(job.slot_at)} · via {job.created_via.replace('_', ' ')}</p>
      {job.booked_for_name && <p className="small">Booked for {job.booked_for_name} {job.booked_for_phone}</p>}
      {job.note && <p className="small">“{job.note}”</p>}
      <div className="row"><span>Status</span><StatusPill status={job.status} /></div>

      {job.status === 'awaiting_payment' && money && (
        <div className="stack">
          <b>Record the payment of {ugx(job.labour + job.urgent_fee)}</b>
          <div className="inrow">
            <select value={provider} onChange={(e) => setProvider(e.target.value)} aria-label="Paid by"><option value="mtn">MTN MoMo</option><option value="airtel">Airtel Money</option><option value="cash_pilot">Cash (pilot)</option></select>
            <input placeholder="Transaction ID" value={ref} onChange={(e) => setRef(e.target.value)} aria-label="Transaction ID" />
          </div>
          <ActionButton disabled={!ref} onClick={async () => { await rpc('record_payment', { p_job: job.id, p_amount: job.labour + job.urgent_fee, p_provider: provider, p_ref: ref }); setRef(''); onDone(); }}>Payment received</ActionButton>
        </div>
      )}

      {['finding', 'assigned'].includes(job.status) && dispatch && (
        <div className="stack">
          <b>{job.status === 'finding' ? 'Assign a technician' : 'Reassign'} ({job.trade})</b>
          <div className="inrow">
            <select value={techId} onChange={(e) => setTechId(e.target.value)} aria-label="Technician">
              <option value="">Choose…</option>
              {techs.map((t) => <option key={t.id} value={t.id}>{t.name} · {t.code} · {t.online ? 'online' : 'offline'}{t.rating ? ' · ★' + t.rating : ''}</option>)}
            </select>
            <ActionButton className="btn sm" disabled={!techId} onClick={async () => { await rpc('assign_job', { p_job: job.id, p_tech: techId }); onDone(); }}>Assign</ActionButton>
          </div>
          {!techs.length && <p className="xs muted">No active {job.trade} technicians yet. Approve one under Technicians.</p>}
        </div>
      )}

      {['awaiting_payment', 'finding', 'assigned', 'on_the_way'].includes(job.status) && ['owner', 'operations', 'support'].includes(role) && (
        <ActionButton className="btn bad sm" onClick={async () => { if (confirm('Cancel ' + job.code + '? Any money held is set up as a refund.')) { await rpc('cancel_job', { p_job: job.id }); onDone(); } }}>Cancel job</ActionButton>
      )}

      <b>History</b>
      <ul className="loglist">{log.map((l) => <li key={l.id}><small>{when(l.at)} · {l.actor_role}</small> {l.action}</li>)}</ul>
    </div>
  );
}

interface Dispute { id: string; code: string; job_id: string; reason: string; wants: string | null; status: string; decision: string | null; created_at: string }

function Problems({ role }: { role: StaffRole }) {
  const [rows, setRows] = useState<(Dispute & { jobs: Pick<Job, 'code' | 'item_name' | 'amount_held'> })[] | null>(null);
  const load = useCallback(() => {
    supabase.from('disputes').select('*, jobs(code, item_name, amount_held)').order('created_at', { ascending: false })
      .then(({ data }) => setRows((data as never) || []));
  }, []);
  useLive(load, ['jobs'], []);
  if (!rows) return <Loading />;
  const canRedo = ['owner', 'operations', 'support'].includes(role);
  const canMoney = ['owner', 'operations', 'finance'].includes(role);
  return (
    <>
      <div className="mhead"><h2>Problems</h2></div>
      {!rows.length && <p className="empty">No problems reported.</p>}
      {rows.map((d) => (
        <div key={d.id} className={'card' + (d.status === 'open' ? ' ops' : '')}>
          <div className="row"><b>{d.code} · {d.jobs.code} · {d.jobs.item_name}</b><span className={'pill ' + (d.status === 'open' ? 'bad' : 'good')}>{d.status}</span></div>
          <p className="small">“{d.reason}”</p>
          {d.status === 'open' ? <>
            <p className="xs muted">Money on hold: {ugx(d.jobs.amount_held)}</p>
            <div className="btnrow">
              {canRedo && <ActionButton className="btn sec sm" onClick={async () => { await rpc('decide_problem', { p_dispute: d.id, p_decision: 'redo' }); load(); }}>Free redo</ActionButton>}
              {canMoney && <ActionButton className="btn sec sm" onClick={async () => { if (confirm('Refund the customer in full?')) { await rpc('decide_problem', { p_dispute: d.id, p_decision: 'refund' }); load(); } }}>Refund customer</ActionButton>}
              {canMoney && <ActionButton className="btn sm" onClick={async () => { if (confirm('Pay the technician?')) { await rpc('decide_problem', { p_dispute: d.id, p_decision: 'pay' }); load(); } }}>Pay technician</ActionButton>}
            </div>
          </> : <p className="xs muted">Decision: {d.decision}</p>}
        </div>
      ))}
    </>
  );
}

function Money() {
  const [pays, setPays] = useState<Payment[] | null>(null);
  const [refs, setRefs] = useState<Record<string, string>>({});
  const load = useCallback(() => {
    supabase.from('payments').select('*').order('created_at', { ascending: false }).limit(300)
      .then(({ data }) => setPays((data as Payment[]) || []));
  }, []);
  useLive(load, ['jobs'], []);
  if (!pays) return <Loading />;
  const pending = pays.filter((p) => p.status === 'pending');
  const label = (p: Payment) => ({ in: 'Collect from customer', refund: 'Refund to customer', withdrawal: 'Send to technician (' + p.provider.toUpperCase() + ')', payout: 'Technician earnings' }[p.direction]);
  return (
    <>
      <div className="mhead"><h2>Money</h2></div>
      <p className="small muted">Until mobile money is connected, send or collect each amount by MoMo, then enter the transaction ID here. Every shilling keeps its reference for reconciliation.</p>
      <h3 className="sec-title">To do ({pending.length})</h3>
      {!pending.length && <p className="empty">Nothing waiting.</p>}
      {pending.map((p) => (
        <div key={p.id} className="card">
          <div className="row"><b>{label(p)}</b><b>{ugx(p.amount)}</b></div>
          <p className="xs muted">{when(p.created_at)}</p>
          <div className="inrow"><input placeholder="Transaction ID" value={refs[p.id] || ''} onChange={(e) => setRefs({ ...refs, [p.id]: e.target.value })} aria-label="Transaction ID" />
            <ActionButton className="btn sm" disabled={!refs[p.id]} onClick={async () => { await rpc('settle_payment', { p_payment: p.id, p_ref: refs[p.id], p_ok: true }); load(); }}>Done</ActionButton></div>
        </div>
      ))}
      <h3 className="sec-title">All money movements</h3>
      <div className="tblwrap"><table>
        <thead><tr><th>When</th><th>Type</th><th>Provider</th><th>Reference</th><th>Status</th><th className="r">Amount</th></tr></thead>
        <tbody>{pays.map((p) => <tr key={p.id}><td>{when(p.created_at)}</td><td>{p.direction}</td><td>{p.provider}</td><td>{p.provider_ref || '—'}</td><td>{p.status}</td><td className="r">{ugx(p.amount)}</td></tr>)}</tbody>
      </table></div>
    </>
  );
}

interface Application { id: string; full_name: string; phone: string; trade: string; years: string | null; areas: string | null; stage: string; user_id: string | null; created_at: string }

function Technicians({ role }: { role: StaffRole }) {
  const [techs, setTechs] = useState<(Technician & { profiles: { full_name: string | null; phone: string } })[] | null>(null);
  const [apps, setApps] = useState<Application[]>([]);
  const [badge, setBadge] = useState<Record<string, string>>({});
  const [police, setPolice] = useState<Record<string, string>>({});
  const load = useCallback(() => {
    supabase.from('technicians').select('*, profiles(full_name, phone)').order('created_at')
      .then(({ data }) => setTechs((data as never) || []));
    supabase.from('applications').select('*').neq('stage', 'badged').order('created_at', { ascending: false })
      .then(({ data }) => setApps((data as Application[]) || []));
  }, []);
  useEffect(load, [load]);
  if (!techs) return <Loading />;
  const vet = ['owner', 'operations', 'vetting'].includes(role);
  return (
    <>
      <div className="mhead"><h2>Technicians</h2></div>
      <div className="tblwrap"><table>
        <thead><tr><th>Code</th><th>Name</th><th>Trade</th><th>Badge</th><th>Online</th><th className="r">Jobs</th><th className="r">Rating</th><th>Police clearance</th><th>Status</th>{vet && <th />}</tr></thead>
        <tbody>{techs.map((t) => <tr key={t.id}>
          <td>{t.code}</td><td>{t.profiles?.full_name}</td><td>{t.trade}</td><td>{t.badge}</td><td>{t.online ? 'yes' : 'no'}</td>
          <td className="r">{t.jobs_done}</td><td className="r">{t.rating ?? '—'}</td><td>{t.police_clearance_expires || '—'}</td><td>{t.status}</td>
          {vet && <td><ActionButton className="btn sm sec" onClick={async () => { await rpc('set_technician_status', { p_tech: t.id, p_status: t.status === 'active' ? 'suspended' : 'active' }); load(); }}>{t.status === 'active' ? 'Suspend' : 'Reactivate'}</ActionButton></td>}
        </tr>)}</tbody>
      </table></div>
      {!techs.length && <p className="empty">No technicians yet. They apply in Tesa Pro, then appear below.</p>}

      <h3 className="sec-title">Applications ({apps.length})</h3>
      {apps.map((a) => (
        <div key={a.id} className="card">
          <div className="row"><b>{a.full_name} · {a.trade}</b><span className="pill">{a.stage.replace('_', ' ')}</span></div>
          <p className="small muted">+{a.phone} · {a.years} · {a.areas}</p>
          {vet && <div className="stack">
            <div className="inrow">
              <select value={a.stage} onChange={async (e) => { await rpc('set_application_stage', { p_app: a.id, p_stage: e.target.value }); load(); }} aria-label="Stage">
                {['applied', 'documents_checked', 'trade_test', 'trained', 'rejected'].map((s) => <option key={s} value={s}>{s.replace('_', ' ')}</option>)}
              </select>
              <select value={badge[a.id] || 'bronze'} onChange={(e) => setBadge({ ...badge, [a.id]: e.target.value })} aria-label="Badge">
                <option value="bronze">Bronze</option><option value="silver">Silver</option><option value="gold">Gold</option></select>
              <input type="date" value={police[a.id] || ''} onChange={(e) => setPolice({ ...police, [a.id]: e.target.value })} aria-label="Police clearance valid until" />
            </div>
            <ActionButton className="btn sm" disabled={!police[a.id]} onClick={async () => { await rpc('approve_application', { p_app: a.id, p_badge: badge[a.id] || 'bronze', p_police_expires: police[a.id] }); load(); }}>
              Approve and badge</ActionButton>
            <p className="xs muted">Enter the police clearance expiry date first. Approve only after the ID, police clearance and trade test are checked.</p>
          </div>}
        </div>
      ))}
    </>
  );
}

function Prices({ canEdit }: { canEdit: boolean }) {
  const [items, setItems] = useState<JobItem[] | null>(null);
  const [s, setS] = useState<Settings | null>(null);
  const [edits, setEdits] = useState<Record<string, string>>({});
  const [err, setErr] = useState<unknown>(null);
  const load = useCallback(() => {
    supabase.from('job_items').select('*').order('trade_id').order('sort').then(({ data }) => setItems((data as JobItem[]) || []));
    supabase.from('settings').select('*').single().then(({ data }) => setS(data as Settings));
  }, []);
  useEffect(load, [load]);
  const byTrade = useMemo(() => items || [], [items]);
  if (!items || !s) return <Loading />;
  return (
    <>
      <div className="mhead"><h2>Prices</h2></div>
      <div className="card">
        <b>Payment instructions shown to customers</b>
        <label className="field"><span className="label">Tesa mobile money number or merchant code</span>
          <input disabled={!canEdit} defaultValue={s.pay_number || ''} onBlur={async (e) => { const { error } = await supabase.from('settings').update({ pay_number: e.target.value || null }).eq('id', true); setErr(error); }} /></label>
        <label className="field"><span className="label">Instructions</span>
          <textarea disabled={!canEdit} defaultValue={s.pay_instructions} onBlur={async (e) => { const { error } = await supabase.from('settings').update({ pay_instructions: e.target.value }).eq('id', true); setErr(error); }} /></label>
        <p className="xs muted">Site visit {ugx(s.site_visit_fee)} · urgent call-out {ugx(s.urgent_fee)} · late cancellation {ugx(s.cancel_fee)} · Tesa fee {Math.round(s.commission * 100)}% · auto-release after {s.auto_release_hours} hours</p>
        <ErrorNote error={err} />
      </div>
      <div className="tblwrap"><table>
        <thead><tr><th>Trade</th><th>Job</th><th>Type</th><th>Status</th><th className="r">Price</th>{canEdit && <th />}</tr></thead>
        <tbody>{byTrade.map((it) => <tr key={it.id}>
          <td>{it.trade_id}</td><td>{it.name}</td><td>{it.kind === 'fixed' ? 'Fixed' : 'Site visit'}</td>
          <td>{it.pilot ? 'Pilot' : 'Draft'}{it.active ? '' : ' · hidden'}</td>
          <td className="r">{it.kind === 'fixed'
            ? (canEdit ? <input className="price" inputMode="numeric" value={edits[it.id] ?? String(it.price)} onChange={(e) => setEdits({ ...edits, [it.id]: e.target.value.replace(/\D/g, '') })} aria-label={'Price of ' + it.name} /> : ugx(it.price))
            : it.range_label}</td>
          {canEdit && <td>
            {edits[it.id] !== undefined && edits[it.id] !== String(it.price) &&
              <ActionButton className="btn sm" onClick={async () => { const { error } = await supabase.from('job_items').update({ price: Number(edits[it.id]) }).eq('id', it.id); if (error) throw error; setEdits({ ...edits, [it.id]: undefined as never }); load(); }}>Save</ActionButton>}
            <ActionButton className="btn sm sec" onClick={async () => { const { error } = await supabase.from('job_items').update({ active: !it.active }).eq('id', it.id); if (error) throw error; load(); }}>{it.active ? 'Hide' : 'Show'}</ActionButton>
          </td>}
        </tr>)}</tbody>
      </table></div>
    </>
  );
}

function Team() {
  const [rows, setRows] = useState<{ user_id: string; role: StaffRole; active: boolean; profiles: { full_name: string | null; phone: string } }[]>([]);
  const [phone, setPhone] = useState('');
  const [role, setRole] = useState<StaffRole>('dispatcher');
  const load = useCallback(() => {
    supabase.from('staff_members').select('user_id, role, active, profiles(full_name, phone)').then(({ data }) => setRows((data as never) || []));
  }, []);
  useEffect(load, [load]);
  return (
    <>
      <div className="mhead"><h2>Team and access</h2></div>
      <div className="card">
        <b>Add or change a team member</b>
        <p className="xs muted">They must sign in to this admin page once with their phone, then you give them a role here.</p>
        <div className="inrow">
          <input placeholder="0772 123456" value={phone} onChange={(e) => setPhone(e.target.value)} inputMode="tel" aria-label="Phone" />
          <select value={role} onChange={(e) => setRole(e.target.value as StaffRole)} aria-label="Role">{ALL.map((r) => <option key={r} value={r}>{ROLE_NAME[r]}</option>)}</select>
          <ActionButton className="btn sm" disabled={!phone} onClick={async () => { await rpc('set_staff', { p_phone: phone, p_role: role, p_active: true }); setPhone(''); load(); }}>Save</ActionButton>
        </div>
      </div>
      <div className="tblwrap"><table>
        <thead><tr><th>Name</th><th>Phone</th><th>Role</th><th>Access</th><th /></tr></thead>
        <tbody>{rows.map((r) => <tr key={r.user_id}>
          <td>{r.profiles?.full_name || '—'}</td><td>+{r.profiles?.phone}</td><td>{ROLE_NAME[r.role]}</td><td>{r.active ? 'Active' : 'Removed'}</td>
          <td>{r.role !== 'owner' && <ActionButton className="btn sm sec" onClick={async () => { await rpc('set_staff', { p_phone: r.profiles.phone, p_role: r.role, p_active: !r.active }); load(); }}>{r.active ? 'Remove access' : 'Restore'}</ActionButton>}</td>
        </tr>)}</tbody>
      </table></div>
    </>
  );
}

function Log() {
  const [rows, setRows] = useState<(LogEntry & { jobs: { code: string } | null })[] | null>(null);
  const load = useCallback(() => {
    supabase.from('activity_log').select('*, jobs(code)').order('at', { ascending: false }).limit(300).then(({ data }) => setRows((data as never) || []));
  }, []);
  useLive(load, ['jobs'], []);
  if (!rows) return <Loading />;
  return (
    <>
      <div className="mhead"><h2>Activity log</h2><span className="xs muted">Never edited or deleted</span></div>
      <div className="tblwrap"><table>
        <thead><tr><th>When</th><th>Who</th><th>Channel</th><th>Job</th><th>What happened</th></tr></thead>
        <tbody>{rows.map((l) => <tr key={l.id}><td>{when(l.at)}</td><td>{l.actor_role}</td><td>{l.channel.replace('_', ' ')}</td><td>{l.jobs?.code || '—'}</td><td>{l.action}</td></tr>)}</tbody>
      </table></div>
    </>
  );
}
