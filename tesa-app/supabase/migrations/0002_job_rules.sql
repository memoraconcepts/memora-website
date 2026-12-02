-- Tesa job rules: every move a job makes goes through one of these
-- functions. Each checks who is asking and what state the job is in,
-- applies the money rules from the developer brief, and writes the log.

create or replace function public._me() returns uuid
language plpgsql stable set search_path = '' as $$
begin
  if auth.uid() is null then raise exception 'Please sign in first' using errcode = '28000'; end if;
  return auth.uid();
end $$;

create or replace function public._job_for_update(p_job uuid) returns public.jobs
language plpgsql set search_path = '' as $$
declare j public.jobs;
begin
  select * into j from public.jobs where id = p_job for update;
  if not found then raise exception 'Job not found'; end if;
  return j;
end $$;

create or replace function public._staff_role_name() returns text
language sql stable security definer set search_path = '' as $$
  select coalesce(public.my_staff_role()::text, 'staff')
$$;

-- ---------------------------------------------------------------- booking
create or replace function public.create_job(
  p_item text, p_area text, p_landmark text, p_slot timestamptz,
  p_plot text default null, p_road text default null, p_note text default null,
  p_urgent boolean default false, p_for_name text default null, p_for_phone text default null,
  p_channel public.channel default 'customer_app')
returns table (id uuid, code text, pay_now integer)
language plpgsql security definer set search_path = '' as $$
declare
  me uuid := public._me();
  it public.job_items; tr public.trades; s public.settings;
  v_labour integer; v_urg integer; j public.jobs;
begin
  select * into it from public.job_items i where i.id = p_item and i.active;
  if not found then raise exception 'That job is not on the menu'; end if;
  select * into tr from public.trades t where t.id = it.trade_id;
  select * into s from public.settings;
  if coalesce(trim(p_area), '') = '' or coalesce(trim(p_landmark), '') = '' then
    raise exception 'Please add the area and a landmark';
  end if;
  if p_slot < now() - interval '15 minutes' then raise exception 'Please pick a time in the future'; end if;
  if p_channel not in ('customer_app', 'website', 'portal') then raise exception 'Bad channel'; end if;

  v_labour := case when it.kind = 'fixed' then it.price else s.site_visit_fee end;
  v_urg := case when p_urgent then s.urgent_fee else 0 end;

  insert into public.jobs (customer_id, item_id, item_name, kind, trade, area, plot, road, landmark,
    slot_at, note, urgent, booked_for_name, booked_for_phone, labour, urgent_fee, created_via)
  values (me, it.id, it.name, it.kind, tr.tech_trade, trim(p_area), p_plot, p_road, trim(p_landmark),
    p_slot, p_note, p_urgent, p_for_name, p_for_phone, v_labour, v_urg, p_channel)
  returning * into j;
  insert into public.job_secrets (job_id) values (j.id);

  perform public.log_event(j.id, 'Booked ' || it.name, p_channel, 'customer');
  return query select j.id, j.code, (j.labour + j.urgent_fee);
end $$;

create or replace function public.job_gate_code(p_job uuid) returns text
language sql stable security definer set search_path = '' as $$
  select s.gate_code from public.jobs j join public.job_secrets s on s.job_id = j.id
  where j.id = p_job and j.customer_id = auth.uid()
    and j.status in ('finding', 'assigned', 'on_the_way', 'at_gate')
$$;

-- Records money received for a job. Until mobile money is connected the
-- Tesa team records it by hand (provider 'cash_pilot' or the MoMo reference);
-- later the payment webhook calls this with the provider's reference.
create or replace function public.record_payment(p_job uuid, p_amount integer, p_provider text, p_ref text)
returns void language plpgsql security definer set search_path = '' as $$
declare j public.jobs;
begin
  if not public.is_staff(array['operations', 'finance']::public.staff_role[]) then
    raise exception 'Only Finance or Operations can record payments';
  end if;
  if coalesce(trim(p_ref), '') = '' then raise exception 'Every payment needs a reference'; end if;
  j := public._job_for_update(p_job);
  insert into public.payments (job_id, direction, amount, provider, provider_ref)
  values (j.id, 'in', p_amount, p_provider, trim(p_ref));
  update public.jobs set amount_held = amount_held + p_amount,
    status = case when status = 'awaiting_payment' then 'finding'::public.job_status else status end
  where id = j.id;
  perform public.log_event(j.id, 'Payment of UGX ' || p_amount || ' recorded (' || p_provider || ' ' || p_ref || ')', 'admin', public._staff_role_name());
end $$;

-- ---------------------------------------------------------------- dispatch
create or replace function public.open_jobs()
returns table (id uuid, code text, item_name text, kind public.item_kind, area text,
  slot_at timestamptz, urgent boolean, note text, you_earn integer)
language sql stable security definer set search_path = '' as $$
  select j.id, j.code, j.item_name, j.kind, j.area, j.slot_at, j.urgent, j.note,
    round((j.labour + j.urgent_fee) * (1 - s.commission))::integer
  from public.jobs j, public.settings s, public.technicians t
  where t.id = auth.uid() and t.status = 'active' and t.online
    and j.status = 'finding' and j.trade = t.trade
    and (t.police_clearance_expires is null or t.police_clearance_expires >= current_date)
  order by j.urgent desc, j.slot_at
$$;

create or replace function public.accept_job(p_job uuid) returns void
language plpgsql security definer set search_path = '' as $$
declare me uuid := public._me(); j public.jobs; t public.technicians;
begin
  select * into t from public.technicians where id = me;
  if not found or t.status <> 'active' then raise exception 'Your Tesa Pro account is not active'; end if;
  if t.police_clearance_expires < current_date then raise exception 'Your police clearance has expired'; end if;
  j := public._job_for_update(p_job);
  if j.status <> 'finding' then raise exception 'Sorry, another technician took this job'; end if;
  if j.trade <> t.trade then raise exception 'This job is for a different trade'; end if;
  update public.jobs set status = 'assigned', technician_id = me where id = j.id;
  perform public.log_event(j.id, 'Accepted the job', 'tesa_pro', 'technician');
end $$;

create or replace function public.assign_job(p_job uuid, p_tech uuid) returns void
language plpgsql security definer set search_path = '' as $$
declare j public.jobs; t public.technicians;
begin
  if not public.is_staff(array['operations', 'dispatcher']::public.staff_role[]) then
    raise exception 'Only Dispatch or Operations can assign jobs';
  end if;
  select * into t from public.technicians where id = p_tech and status = 'active';
  if not found then raise exception 'That technician is not active'; end if;
  j := public._job_for_update(p_job);
  if j.status not in ('finding', 'assigned') then raise exception 'This job cannot be reassigned now'; end if;
  update public.jobs set status = 'assigned', technician_id = p_tech where id = j.id;
  perform public.log_event(j.id, 'Assigned to ' || t.code, 'admin', public._staff_role_name());
end $$;

create or replace function public.set_online(p_online boolean) returns void
language plpgsql security definer set search_path = '' as $$
begin
  update public.technicians set online = p_online where id = public._me() and status = 'active';
end $$;

-- ---------------------------------------------------------------- job steps
create or replace function public.tech_step(p_job uuid, p_to public.job_status) returns void
language plpgsql security definer set search_path = '' as $$
declare me uuid := public._me(); j public.jobs;
begin
  j := public._job_for_update(p_job);
  if j.technician_id is distinct from me then raise exception 'This is not your job'; end if;
  if (j.status, p_to) in (('assigned'::public.job_status, 'on_the_way'::public.job_status),
                          ('on_the_way'::public.job_status, 'at_gate'::public.job_status)) then
    update public.jobs set status = p_to where id = j.id;
  elsif j.status = 'working' and p_to = 'check_work' then
    if exists (select 1 from public.quotes q where q.job_id = j.id and q.status = 'waiting') then
      raise exception 'The customer still has to answer your parts request';
    end if;
    update public.jobs set status = 'check_work', done_at = now() where id = j.id;
  else
    raise exception 'That step is not allowed now';
  end if;
  perform public.log_event(j.id, case p_to when 'on_the_way' then 'Started the trip'
    when 'at_gate' then 'Arrived at the gate' else 'Marked the job done' end, 'tesa_pro', 'technician');
end $$;

create or replace function public.check_gate_code(p_job uuid, p_code text) returns void
language plpgsql security definer set search_path = '' as $$
declare me uuid := public._me(); j public.jobs;
begin
  j := public._job_for_update(p_job);
  if j.technician_id is distinct from me then raise exception 'This is not your job'; end if;
  if j.status not in ('on_the_way', 'at_gate') then raise exception 'That step is not allowed now'; end if;
  if (select gate_code from public.job_secrets where job_id = j.id) <> trim(p_code) then
    perform public.log_event(j.id, 'Entered a wrong gate code', 'tesa_pro', 'technician');
    raise exception 'That gate code is wrong. Ask the customer for the code in their app.';
  end if;
  update public.jobs set status = case when j.kind = 'fixed' then 'working'::public.job_status
    else 'inspecting'::public.job_status end where id = j.id;
  perform public.log_event(j.id, 'Gate code checked, ' || case when j.kind = 'fixed' then 'work started' else 'inspection started' end, 'tesa_pro', 'technician');
end $$;

-- p_lines: [{"description": "...", "cost": 50000, "type": "labour" | "parts"}]
create or replace function public.send_quote(p_job uuid, p_kind text, p_lines jsonb) returns void
language plpgsql security definer set search_path = '' as $$
declare me uuid := public._me(); j public.jobs; v_total integer;
begin
  j := public._job_for_update(p_job);
  if j.technician_id is distinct from me then raise exception 'This is not your job'; end if;
  if p_kind = 'quote' and j.status <> 'inspecting' then raise exception 'A quote is sent after the inspection'; end if;
  if p_kind = 'parts' and j.status <> 'working' then raise exception 'Parts are requested while working'; end if;
  if p_kind not in ('quote', 'parts') then raise exception 'Bad quote type'; end if;
  if jsonb_typeof(p_lines) <> 'array' or jsonb_array_length(p_lines) = 0 then raise exception 'Add at least one line'; end if;
  if exists (select 1 from jsonb_array_elements(p_lines) l
             where (l ->> 'cost')::integer <= 0 or coalesce(l ->> 'description', '') = ''
                or (l ->> 'type') not in ('labour', 'parts')
                or (p_kind = 'parts' and l ->> 'type' <> 'parts')) then
    raise exception 'Each line needs a description, a type and a cost above zero';
  end if;
  select sum((l ->> 'cost')::integer) into v_total from jsonb_array_elements(p_lines) l;
  insert into public.quotes (job_id, kind, lines, total) values (j.id, p_kind, p_lines, v_total);
  if p_kind = 'quote' then update public.jobs set status = 'quote_ready' where id = j.id; end if;
  perform public.log_event(j.id, case when p_kind = 'quote' then 'Sent a quote for UGX ' else 'Asked for parts worth UGX ' end || v_total, 'tesa_pro', 'technician');
end $$;

-- How much the customer still owes on approval: a quote is credited with
-- the site visit fee already paid; parts are paid in full.
create or replace function public.decide_quote(p_quote uuid, p_approve boolean)
returns integer language plpgsql security definer set search_path = '' as $$
declare me uuid := public._me(); q public.quotes; j public.jobs; s public.settings; v_due integer := 0; v_keep integer;
begin
  select * into q from public.quotes where id = p_quote for update;
  if not found or q.status <> 'waiting' then raise exception 'This quote has already been answered'; end if;
  j := public._job_for_update(q.job_id);
  if j.customer_id is distinct from me then raise exception 'This is not your job'; end if;
  select * into s from public.settings;

  if p_approve then
    v_due := case when q.kind = 'quote' then greatest(q.total - j.labour, 0) else q.total end;
    update public.quotes set status = 'approved' where id = q.id;
    if q.kind = 'quote' then update public.jobs set status = 'working' where id = j.id; end if;
    if v_due > 0 then
      -- money owed for the approved quote, to be collected by mobile money;
      -- stays 'pending' until Finance (or the payment webhook) confirms it
      insert into public.payments (job_id, direction, amount, provider, status)
      values (j.id, 'in', v_due, 'awaiting_momo', 'pending');
    end if;
    perform public.log_event(j.id, 'Approved ' || q.kind || ' of UGX ' || q.total, 'customer_app', 'customer');
  else
    update public.quotes set status = 'declined' where id = q.id;
    if q.kind = 'quote' then
      v_keep := round(j.labour * (1 - s.commission));
      update public.jobs set status = 'visit_fee_only', amount_held = 0 where id = j.id;
      update public.technicians set balance = balance + v_keep where id = j.technician_id;
      insert into public.payments (job_id, technician_id, direction, amount, provider, provider_ref)
      values (j.id, j.technician_id, 'payout', v_keep, 'tesa_balance', 'visit-' || j.code);
    end if;
    perform public.log_event(j.id, 'Declined ' || q.kind, 'customer_app', 'customer');
  end if;
  return v_due;
end $$;

-- ---------------------------------------------------------------- release and problems
create or replace function public._release(p_job uuid, p_channel public.channel, p_role text, p_why text)
returns void language plpgsql security definer set search_path = '' as $$
declare j public.jobs; s public.settings; v_labour integer; v_parts integer; v_earn integer;
begin
  select * into j from public.jobs where id = p_job for update;
  select * into s from public.settings;
  select coalesce(sum((l ->> 'cost')::integer) filter (where l ->> 'type' = 'labour'), 0),
         coalesce(sum((l ->> 'cost')::integer) filter (where l ->> 'type' = 'parts'), 0)
    into v_labour, v_parts
  from public.quotes q, jsonb_array_elements(q.lines) l
  where q.job_id = j.id and q.status = 'approved';
  if j.kind = 'fixed' or v_labour = 0 then v_labour := v_labour + j.labour; end if;
  v_earn := round((v_labour + j.urgent_fee) * (1 - s.commission)) + v_parts;

  update public.jobs set status = 'released', amount_held = 0 where id = j.id;
  update public.technicians set balance = balance + v_earn, jobs_done = jobs_done + 1 where id = j.technician_id;
  insert into public.payments (job_id, technician_id, direction, amount, provider, provider_ref)
  values (j.id, j.technician_id, 'payout', v_earn, 'tesa_balance', 'release-' || j.code);
  perform public.log_event(j.id, p_why || '. UGX ' || v_earn || ' released to the technician', p_channel, p_role);
end $$;
revoke execute on function public._release from public, anon, authenticated;

create or replace function public.confirm_job(p_job uuid, p_stars integer, p_comment text default null)
returns void language plpgsql security definer set search_path = '' as $$
declare me uuid := public._me(); j public.jobs;
begin
  j := public._job_for_update(p_job);
  if j.customer_id is distinct from me then raise exception 'This is not your job'; end if;
  if j.status <> 'check_work' then raise exception 'This job is not waiting for your check'; end if;
  insert into public.ratings (job_id, stars, comment) values (j.id, p_stars, p_comment);
  update public.technicians t set rating = (
    select round(avg(r.stars), 1) from public.ratings r join public.jobs jj on jj.id = r.job_id
    where jj.technician_id = j.technician_id) where t.id = j.technician_id;
  perform public._release(j.id, 'customer_app', 'customer', 'Confirmed the work');
end $$;

create or replace function public.auto_release() returns integer
language plpgsql security definer set search_path = '' as $$
declare r record; n integer := 0; h integer;
begin
  select auto_release_hours into h from public.settings;
  for r in select id from public.jobs where status = 'check_work' and done_at < now() - make_interval(hours => h) loop
    perform public._release(r.id, 'system', 'system', 'No problem reported in ' || h || ' hours');
    n := n + 1;
  end loop;
  return n;
end $$;
revoke execute on function public.auto_release from public, anon, authenticated;
select cron.schedule('tesa-auto-release', '*/15 * * * *', 'select public.auto_release()');

create or replace function public.report_problem(p_job uuid, p_reason text, p_wants text default null)
returns text language plpgsql security definer set search_path = '' as $$
declare me uuid := public._me(); j public.jobs; d public.disputes;
begin
  j := public._job_for_update(p_job);
  if j.customer_id is distinct from me then raise exception 'This is not your job'; end if;
  if j.status <> 'check_work' then raise exception 'Problems are reported while checking the work'; end if;
  if coalesce(trim(p_reason), '') = '' then raise exception 'Please say what is wrong'; end if;
  insert into public.disputes (job_id, reason, wants) values (j.id, p_reason, p_wants) returning * into d;
  update public.jobs set status = 'problem' where id = j.id;
  perform public.log_event(j.id, 'Reported a problem (' || d.code || '). Payment on hold', 'customer_app', 'customer');
  return d.code;
end $$;

-- p_decision: 'redo' (free redo), 'refund' (refund the customer), 'pay' (pay the technician)
create or replace function public.decide_problem(p_dispute uuid, p_decision text, p_note text default null)
returns void language plpgsql security definer set search_path = '' as $$
declare d public.disputes; j public.jobs; v_role text := public._staff_role_name();
begin
  if p_decision = 'redo' and not public.is_staff(array['operations', 'support']::public.staff_role[]) then
    raise exception 'Only Support or Operations can send a job back';
  elsif p_decision in ('refund', 'pay') and not public.is_staff(array['operations', 'finance']::public.staff_role[]) then
    raise exception 'Only Finance or Operations can move money';
  elsif p_decision not in ('redo', 'refund', 'pay') then
    raise exception 'Bad decision';
  end if;
  select * into d from public.disputes where id = p_dispute for update;
  if not found or d.status <> 'open' then raise exception 'This case is already decided'; end if;
  j := public._job_for_update(d.job_id);
  update public.disputes set status = 'decided', decision = p_decision || coalesce(': ' || p_note, ''),
    decided_by = auth.uid() where id = d.id;
  if p_decision = 'redo' then
    update public.jobs set status = 'working', done_at = null where id = j.id;
    perform public.log_event(j.id, d.code || ': sent back for a free redo', 'admin', v_role);
  elsif p_decision = 'refund' then
    if j.amount_held > 0 then
      insert into public.payments (job_id, direction, amount, provider, status)
      values (j.id, 'refund', j.amount_held, 'awaiting_momo', 'pending');
    end if;
    update public.jobs set status = 'refunded', amount_held = 0 where id = j.id;
    perform public.log_event(j.id, d.code || ': customer refunded UGX ' || j.amount_held, 'admin', v_role);
  else
    perform public._release(j.id, 'admin', v_role, d.code || ': decided for the technician');
  end if;
end $$;

create or replace function public.cancel_job(p_job uuid) returns void
language plpgsql security definer set search_path = '' as $$
declare me uuid := public._me(); j public.jobs; s public.settings; v_fee integer := 0;
begin
  j := public._job_for_update(p_job);
  if j.customer_id is distinct from me and not public.is_staff(array['operations', 'support']::public.staff_role[]) then
    raise exception 'This is not your job';
  end if;
  if j.status not in ('awaiting_payment', 'finding', 'assigned', 'on_the_way') then
    raise exception 'This job can no longer be cancelled. Please report a problem instead.';
  end if;
  select * into s from public.settings;
  if j.status = 'on_the_way' then
    v_fee := least(s.cancel_fee, j.amount_held);
    update public.technicians set balance = balance + v_fee where id = j.technician_id;
    if v_fee > 0 then
      insert into public.payments (job_id, technician_id, direction, amount, provider, provider_ref)
      values (j.id, j.technician_id, 'payout', v_fee, 'tesa_balance', 'callout-' || j.code);
    end if;
  end if;
  if j.amount_held - v_fee > 0 then
    insert into public.payments (job_id, direction, amount, provider, status)
    values (j.id, 'refund', j.amount_held - v_fee, 'awaiting_momo', 'pending');
  end if;
  update public.jobs set status = 'cancelled', amount_held = 0 where id = j.id;
  perform public.log_event(j.id, 'Cancelled' || case when v_fee > 0 then ', UGX ' || v_fee || ' call-out fee to the technician' else '' end,
    case when j.customer_id = me then 'customer_app'::public.channel else 'admin'::public.channel end,
    case when j.customer_id = me then 'customer' else public._staff_role_name() end);
end $$;

-- ---------------------------------------------------------------- technicians and money out
create or replace function public.request_withdrawal(p_amount integer, p_provider text) returns void
language plpgsql security definer set search_path = '' as $$
declare me uuid := public._me(); t public.technicians;
begin
  select * into t from public.technicians where id = me for update;
  if not found then raise exception 'Not a technician'; end if;
  if p_amount <= 0 or p_amount > t.balance then raise exception 'You can withdraw up to UGX %', t.balance; end if;
  if t.payout_number is null then raise exception 'Add your mobile money number first'; end if;
  if p_provider not in ('mtn', 'airtel') then raise exception 'Choose MTN or Airtel'; end if;
  update public.technicians set balance = balance - p_amount where id = me;
  insert into public.payments (technician_id, direction, amount, provider, status)
  values (me, 'withdrawal', p_amount, p_provider, 'pending');
end $$;

create or replace function public.set_payout_number(p_number text) returns void
language plpgsql security definer set search_path = '' as $$
begin
  update public.technicians set payout_number = trim(p_number) where id = public._me();
end $$;

-- Finance marks a pending refund, withdrawal or quote payment as done, with
-- the mobile money reference (later the payment webhook does this).
create or replace function public.settle_payment(p_payment uuid, p_ref text, p_ok boolean default true)
returns void language plpgsql security definer set search_path = '' as $$
declare p public.payments;
begin
  if not public.is_staff(array['operations', 'finance']::public.staff_role[]) then
    raise exception 'Only Finance or Operations can settle payments';
  end if;
  if coalesce(trim(p_ref), '') = '' then raise exception 'Every payment needs a reference'; end if;
  select * into p from public.payments where id = p_payment and status = 'pending' for update;
  if not found then raise exception 'Payment not found or already settled'; end if;
  update public.payments set status = case when p_ok then 'succeeded'::public.pay_status else 'failed'::public.pay_status end,
    provider_ref = trim(p_ref), provider = case when provider = 'awaiting_momo' then 'momo' else provider end
  where id = p.id;
  if p_ok and p.direction = 'in' then
    update public.jobs set amount_held = amount_held + p.amount where id = p.job_id;
  elsif not p_ok and p.direction = 'withdrawal' then
    update public.technicians set balance = balance + p.amount where id = p.technician_id;
  end if;
  if p.job_id is not null then
    perform public.log_event(p.job_id, initcap(p.direction::text) || ' of UGX ' || p.amount || case when p_ok then ' settled (' else ' failed (' end || trim(p_ref) || ')', 'admin', public._staff_role_name());
  end if;
end $$;

-- ---------------------------------------------------------------- vetting and team
create or replace function public.approve_application(p_app uuid, p_badge public.badge_level default 'bronze',
  p_police_expires date default null) returns void
language plpgsql security definer set search_path = '' as $$
declare a public.applications;
begin
  if not public.is_staff(array['operations', 'vetting']::public.staff_role[]) then
    raise exception 'Only Vetting or Operations can approve technicians';
  end if;
  select * into a from public.applications where id = p_app for update;
  if not found then raise exception 'Application not found'; end if;
  if a.user_id is null then raise exception 'The applicant must first sign in to Tesa Pro with %', a.phone; end if;
  insert into public.technicians (id, trade, badge, zones, police_clearance_expires)
  values (a.user_id, a.trade, p_badge, string_to_array(coalesce(a.areas, ''), ','), p_police_expires)
  on conflict (id) do update set status = 'active', badge = excluded.badge, trade = excluded.trade;
  update public.profiles set kind = 'technician', full_name = coalesce(full_name, a.full_name) where id = a.user_id;
  update public.applications set stage = 'badged' where id = a.id;
  insert into public.activity_log (actor_id, actor_role, channel, action)
  values (auth.uid(), public._staff_role_name(), 'admin', 'Approved technician ' || a.full_name || ' (' || a.trade || ')');
end $$;

create or replace function public.set_application_stage(p_app uuid, p_stage public.app_stage) returns void
language plpgsql security definer set search_path = '' as $$
begin
  if not public.is_staff(array['operations', 'vetting']::public.staff_role[]) then raise exception 'Not allowed'; end if;
  if p_stage = 'badged' then raise exception 'Use approve to badge a technician'; end if;
  update public.applications set stage = p_stage where id = p_app;
end $$;

create or replace function public.set_technician_status(p_tech uuid, p_status public.tech_status) returns void
language plpgsql security definer set search_path = '' as $$
begin
  if not public.is_staff(array['operations', 'vetting']::public.staff_role[]) then raise exception 'Not allowed'; end if;
  update public.technicians set status = p_status, online = false where id = p_tech;
  insert into public.activity_log (actor_id, actor_role, channel, action)
  values (auth.uid(), public._staff_role_name(), 'admin', initcap(p_status::text) || ' technician ' || (select code from public.technicians where id = p_tech));
end $$;

-- Owner adds or changes a team member by the phone they signed in with.
create or replace function public.set_staff(p_phone text, p_role public.staff_role, p_active boolean default true)
returns void language plpgsql security definer set search_path = '' as $$
declare v_id uuid; v_phone text := regexp_replace(p_phone, '\D', '', 'g');
begin
  if not public.is_staff(array['owner']::public.staff_role[]) then raise exception 'Only the Owner can manage the team'; end if;
  if left(v_phone, 1) = '0' then v_phone := '256' || substr(v_phone, 2); end if;
  select id into v_id from public.profiles where phone = v_phone;
  if not found then raise exception 'No one has signed in with % yet. Ask them to sign in to the admin page once.', p_phone; end if;
  if v_id = auth.uid() and not p_active then raise exception 'You cannot remove yourself'; end if;
  insert into public.staff_members (user_id, role, active) values (v_id, p_role, p_active)
  on conflict (user_id) do update set role = excluded.role, active = excluded.active;
  update public.profiles set kind = 'staff' where id = v_id;
  insert into public.activity_log (actor_id, actor_role, channel, action)
  values (auth.uid(), 'owner', 'admin', case when p_active then 'Gave ' || v_phone || ' the ' || p_role || ' role' else 'Removed access for ' || v_phone end);
end $$;

-- ---------------------------------------------------------------- lock down
revoke execute on all functions in schema public from public, anon;
grant execute on all functions in schema public to authenticated;
revoke execute on function public._me, public._job_for_update, public._staff_role_name,
  public._release, public.auto_release, public.log_event, public.handle_new_user from authenticated;
-- used inside row level security checks, so anonymous visitors need them too
grant execute on function public.is_staff, public.my_staff_role, public.is_technician to anon;
