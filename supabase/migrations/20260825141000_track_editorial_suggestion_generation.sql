alter table public.editorial_suggestions
  add column if not exists generation_status text not null default 'idle',
  add column if not exists generation_started_at timestamptz,
  add column if not exists generation_finished_at timestamptz,
  add column if not exists generation_error text,
  add column if not exists generated_post_id uuid references public.posts(id) on delete set null;

alter table public.editorial_suggestions
  drop constraint if exists editorial_suggestions_generation_status_check;

alter table public.editorial_suggestions
  add constraint editorial_suggestions_generation_status_check
  check (generation_status in ('idle', 'running', 'draft_ready', 'completed', 'failed'));

create index if not exists editorial_suggestions_generation_idx
  on public.editorial_suggestions (generation_status, generation_started_at desc);

create index if not exists editorial_suggestions_generated_post_idx
  on public.editorial_suggestions (generated_post_id)
  where generated_post_id is not null;

update public.editorial_suggestions suggestion
set generated_post_id = post.id,
    generation_status = case
      when post.status = 'published'::public.post_status then 'completed'
      else 'draft_ready'
    end,
    generation_finished_at = coalesce(post.published_at, post.created_at, now())
from public.posts post
where suggestion.generated_post_id is null
  and post.editorial_meta->>'generatedFromSuggestionId' = suggestion.id::text;
