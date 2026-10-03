# Editorial Publication Policy

The executable source of truth for editorial eligibility and reach is
`supabase/functions/_shared/editorial-policy.mjs`. Node Actions and Deno Edge
Functions import this file directly. Do not copy its constants, prompts, channel
maps or thresholds into another caller.

## Responsibilities

- Radar and ingestion discover candidates. They do not publish or award prominence.
- Source extraction, visual QA and duplicate lookup collect evidence. Keep image
  identity/crop checks and factual verification; these are not reach classifiers.
- The shared publication guard decides whether the completed article can use its
  requested state. Missing/forbidden covers remain failed leads, not invalid review
  rows. Other factual holds record `publicationGuard.reasons` and `editorialReview`.
- A candidate failure does not authorize lower quality or stop the next candidate.
- Explicit review and future schedules remain unchanged. The publisher never
  publishes review/scheduled content as a shortcut.
- The reach auditor asks for factual dimensions using `REACH_RUBRIC`; the shared
  classifier maps this evidence to a level. No keyword overrides or duplicate
  downgrade lists. Every decision saves its evidence and policy version.

## Reach

| Level | Criterion | Email/Push | Static Feed | Automatic Video |
| --- | --- | --- | --- | --- |
| Basic | Useful local agenda or limited practical information | Yes | No | No |
| Normal | Concrete municipal/regional usefulness or consequence | Yes | No | No |
| Featured | Exceptional, new public-interest impact in its territory | Yes | Yes | No |
| Breaking | Fresh, ongoing event with an immediate concrete effect | Yes | No | Yes |
| Silent | Legitimate but residual or very narrow interest | No | No | No |
| Archive | Duplicate, unsubstantiated, irrelevant or invalid information | No | No | No |

Basic and normal retain ordinary Stories/WhatsApp/X/Threads distribution. Video
preparation is independent of publication: scheduled breaking waits until the
article is published and due. Database delivery functions enforce this final
boundary; they do not reclassify editorial importance.

Today means the current calendar day in Europe/Madrid. Score 50 is inclusive.
Real source photographs are preferred; Pexels is the real-photo fallback. AI
creation is never a cover fallback. Only approved edits of existing real images
are allowed. Source corroboration is a factual issue, not a stock-photo heuristic.

## Verification

Run `node scripts/test-editorial-safety-policy.mjs` and
`node scripts/test-editorial-pipeline.mjs` before deployment. Tests cover the Cieza
and tourism regressions, missing-cover continuation, midnight/score boundaries,
review/schedule preservation, feed/video separation and classifier examples.
The workflow summary distinguishes a technical success from an article outcome.
