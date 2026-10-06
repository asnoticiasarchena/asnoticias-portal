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
| Basic | Useful local agenda or limited practical information | No | No | No |
| Normal (legacy basic) | Concrete municipal/regional usefulness or consequence | No | No | No |
| Featured | Exceptional, new public-interest impact in its territory | Yes | Yes | No |
| Breaking | Fresh, ongoing event with an immediate concrete effect | Yes | No | Yes |
| Silent | Legitimate but residual or very narrow interest | No | No | No |
| Archive | Duplicate, unsubstantiated, irrelevant or invalid information | No | No | No |

Basic and normal use only static Stories, WhatsApp and Threads. Featured adds
Instagram Feed, Facebook Feed, LinkedIn, email and push. Breaking has maximum
reach plus automatic video; its managed video supplies the video feed destinations
without duplicate static feed posts. No level enables X automatically. Video
preparation is independent of publication: scheduled breaking waits until the
article is published and due. Database delivery functions enforce this final
boundary; they do not reclassify editorial importance.

Today means the current calendar day in Europe/Madrid. Score 50 is inclusive.
Real source photographs are preferred. First check the source's photographs and
gallery at their original resolution. If a relevant photograph needs a different
aspect ratio, moderate quality improvement or removal of overlaid promotional
text/logos, attempt a faithful AI edit before Pexels. Inspect the complete source
photo before deciding whether it is relevant; a premature center crop must not
make it appear headless. Every relevant recoverable candidate gets at most two
attempts, the second correcting the explicit crop-QA defect. There is no global
two-photo quota that can consume all attempts before public-search photos arrive.
Pass the original failed crop's reason to the first edit too. All direct source
references, including OG and article visual references, precede broader searches.
Apply the same recovery step after each public-search stage before proceeding:
position, framing, aspect ratio, color, exposure, moderate resolution and removable
graphic clutter are repair reasons, not reasons to jump to stock. Discovery and
edit-input preparation retain imperfect photos; visual QA rejects irrelevant or
irrecoverable content. Quota exhaustion disables further edit calls for that
article but does not stop trying other genuine photographs.
Off-center but otherwise good source photos also enter the editing step: reframe
and centrally position the existing subject before falling back to stock. Final
QA inspects actual 16:9, 4:5 and 9:16 crops, not just a hypothetical crop description.
Edits require both original-versus-output identity QA and final framing QA. Preserve
people, action, actual signs, uniforms, physical branding, architecture, evidence
and photographer/agency watermarks; never reconstruct absent faces or turn a
graphic poster into a fabricated photograph. Save the original URL and edit
provenance. A failed repair may continue to other real photos or Pexels. Stock
must show a concrete relationship to the main reported fact, not merely match
a secondary keyword or beneficiary. Recognizable stock people cannot represent
news participants. For a municipal pact, real flags of the countries involved
are eligible context; unrelated young people are not evidence of an exchange.
The shared policy enforces structured visual evidence and rejects incomplete
or contradictory approvals. Record source, crop, repair and fallback decisions
in `coverSelectionTrace`; no suitable real photograph means image review. AI
creation is never a cover fallback. Source corroboration is a factual issue, not
a stock-photo heuristic.

## Verification

A cover must contain a filled photograph, not just a 16:9 canvas. Before visual
crop approval, inspect exact dimensions and image pixels for embedded paired
black/white sidebars or letterboxing. Reject padding and route the original
photograph to faithful editing; model approval cannot bypass the pixel guard.
Visual assessment uses `requiresRepair` separately from relevance and repairability.
A relevant photo requiring correction is not a publishable photo yet.

Alert subscription territories are hints, not evidence. Resolve the primary
source's headline/lead first and retain a local intake label only when supported
by article evidence. Publisher names, URLs and email labels cannot establish
where the reported event took place.

Run `npm run test:editorial` before deployment; the production deployment workflow
enforces the same suite. Test harnesses run in CI, not in each scheduled news cycle.
Actual source, duplicate, image and publication guards remain in the generator.
Tests cover the Cieza
and tourism regressions, missing-cover continuation, midnight/score boundaries,
review/schedule preservation, feed/video separation and classifier examples.
The workflow summary distinguishes a technical success from an article outcome.

## Schedules

Supabase cron dispatches radar discovery every 30 minutes and editorial generation
every two hours. Email ingestion dispatches an arrival-only run when it inserts
new Google Alerts or official newsletter leads. Official-source monitoring remains
separate. Every generated automatic article starts silent with a pending reach
audit; classification enables only its chosen destinations. Never replay the
archive or publish a recovery backlog in bulk.
# Intake And Outage Recovery

Intake priority is not publication eligibility or reach. `discoveryPriority` in the shared policy orders covered territories without publisher-name or keyword penalties. Both email intake and radar use it. Automatic email items receive the same full-source AI triage as radar before writing. A publication still needs source, date, duplicate, text and real-image validation.

Topic comparisons use title, subtitle and summary. Article bodies and contextual internal links must never make unrelated stories duplicates. Exact primary-source and database topic guards remain enabled.

The Studio generator includes email leads and initially shows all states for the selected source date, including failures. Its visible/total count is not a count of publishable stories or incoming email messages.

Historical recovery is an individual editorial action, not an automatic replay. A `recoveryReview` records `decision: recover`, `sourceUrl`, `reviewedAt`, `validUntil` and a substantive reason. It only permits a matching explicit suggestion run in review mode, within 24 hours of verification, to pass an outside-today date check. Missing/future dates, duplicate checks, source checks and real-cover guards remain enforced. Recovery creates a review draft, never an immediate publication. Only after reviewing that draft should the editor assign reach and a separated publication slot. Preserve the true source/event date; do not label delayed news breaking without a new urgent development.
# Studio: Sugerencias

Sugerencias contiene solo descubrimientos pendientes del radar. No es un historial de publicaciones ni una bandeja de emails. Se excluyen emails, monitor oficial independiente, pautas manuales, hallazgos externos sin procedencia del radar y registros que ya tienen artículo o vídeo generado. Los errores del radar siguen visibles para su revisión. La búsqueda histórica y los filtros no pueden saltarse esta separación. El productor del radar registra `generation_options.source = radar`; los registros antiguos se reconocen por su marcador de procedencia, no por el nombre del medio.
# Comparación Con La Cobertura Existente

El histórico de la ventana editorial se consulta por asunto, no solo por orden de publicación. La selección y la auditoría de alcance utilizan `relatedCoverage`, `COVERAGE_REVIEW_INSTRUCTIONS` y `assessCoverageReview` de la política compartida. Los antecedentes incluyen id, título, fecha, resumen y pasajes del cuerpo pertinentes.

Una nueva URL o fecha de comunicado no acredita novedad. La comparación devuelve `new` para hechos independientes o cambios materiales; `update` para avances operativos del mismo proyecto que corresponden a la noticia existente; y `duplicate` para repeticiones sin hechos nuevos. Compartir municipio o temática no basta para impedir una publicación.

Las actualizaciones se registran en la pauta con el id del antecedente y `needs_editorial_update`; no generan un segundo artículo ni distribución. Una comparación inválida o no disponible se conserva para reintento, sin detener candidatos sin antecedentes relacionados. La auditoría anterior a la distribución aplica la misma decisión y retiene para revisión una actualización que haya llegado a generar un artículo. No se modifican automáticamente artículos antiguos ni se reenvían sus canales.

Regresión: `node scripts/test-editorial-coverage-policy.mjs`.
