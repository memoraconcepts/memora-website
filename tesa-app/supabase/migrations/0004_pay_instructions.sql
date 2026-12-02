-- Until mobile money is connected, customers pay by hand and the team records it.
alter table public.settings add column pay_instructions text not null default
  'Send the amount by MTN or Airtel Mobile Money to the Tesa number below and put your job number as the reason. The Tesa team confirms it within a few minutes, then we find your technician.';
alter table public.settings add column pay_number text;
alter table public.settings add column support_phone text;
