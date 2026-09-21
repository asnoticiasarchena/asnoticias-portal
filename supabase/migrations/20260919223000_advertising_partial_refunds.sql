alter table public.advertising_campaigns
  drop constraint if exists advertising_campaigns_payment_status_check;

alter table public.advertising_campaigns
  add constraint advertising_campaigns_payment_status_check
  check (payment_status in ('pending', 'paid', 'manual', 'failed', 'refunded', 'partially_refunded', 'canceled'));
