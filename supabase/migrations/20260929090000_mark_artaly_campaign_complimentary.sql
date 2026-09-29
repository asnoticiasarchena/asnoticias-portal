-- Artaly Energy is an active complimentary placement, not billable advertising revenue.
with complimentary_campaign as (
  update public.advertising_campaigns campaign
  set price_cents = 0,
      metadata = coalesce(campaign.metadata, '{}'::jsonb) || jsonb_build_object(
        'complimentary', true,
        'billingExempt', true,
        'billingNote', 'Campaña de cortesía: sin importe ni factura.'
      )
  from public.advertising_sponsors sponsor
  where campaign.sponsor_id = sponsor.id
    and sponsor.company_name = 'Artaly Energy'
    and campaign.metadata->>'seed' = 'artaly_initial'
  returning campaign.id
)
update public.advertising_contract_acceptances contract
set price_cents = 0,
    metadata = coalesce(contract.metadata, '{}'::jsonb) || jsonb_build_object('complimentary', true)
where contract.campaign_id in (select id from complimentary_campaign);
