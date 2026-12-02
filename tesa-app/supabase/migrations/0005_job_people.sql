-- The customer sees who is coming (first name, badge, rating); the
-- technician sees the customer's first name. Phone numbers stay private.
create or replace function public.job_people(p_job uuid)
returns table (tech_name text, tech_code text, badge public.badge_level, rating numeric, jobs_done integer, customer_name text)
language sql stable security definer set search_path = '' as $$
  select split_part(tp.full_name, ' ', 1), t.code, t.badge, t.rating, t.jobs_done, split_part(cp.full_name, ' ', 1)
  from public.jobs j
  join public.profiles cp on cp.id = j.customer_id
  left join public.technicians t on t.id = j.technician_id
  left join public.profiles tp on tp.id = t.id
  where j.id = p_job
    and (j.customer_id = auth.uid() or j.technician_id = auth.uid() or public.is_staff())
$$;
revoke execute on function public.job_people from public, anon;
grant execute on function public.job_people to authenticated;
