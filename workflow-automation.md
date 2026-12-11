# Workflow Automation

## Purpose
Organize product shortlist -> reference analysis -> prompt -> generation -> QC -> publishing -> analytics. Keep product research separate from prompt writing. Never claim uploads, posts, or scheduled tasks happened without tool confirmation.

## Execution
1. Confirm available inputs and tools.
2. Deliver the requested output directly.
3. State missing evidence or blockers briefly.
4. Keep work consistent with the user’s latest instructions.

## Gemini batch tracking
- Name the first Gemini conversation of each new Maya production batch `MAYA | YYYY-MM-DD | B01 | START`, using the actual America/Los_Angeles date and sequential batch numbers for that day (B01, B02, etc.). Confirm the title was saved.
- Record each batch ID, its start conversation URL, every processed conversation URL and each processed video identifier or content hash, plus outcome and last successful checkpoint. Never claim an identifier, download, edit, upload, or scheduled post without evidence.
- Reconcile prior records and existing downloads before processing. Resume from the last verified checkpoint, retain original videos, avoid duplicates, and observe the user-specified historical boundary. If the boundary or a prior processing outcome cannot be established, hold ambiguous items for verification.
- Store compact checkpoints in the established production records. Do not record private credentials or share sensitive account information.

## December 10 — supervised production queue (mandatory for download/edit runs)

The supervisor owns the entire requested inventory, not a fixed six-video sample. Do not report COMPLETE while eligible work remains. Use the [local production supervisor](docs/maya-production-supervisor.md) for inventory, checkpointing, screening and qualified renders. Keep the documented browser, visual review and delivery gates in the existing tools.

- Single active run owner: reconcile any in-flight Work run before starting another; do not race downloads, renders, uploads or scheduling.
- Load the latest checkpoint once. Historical boundary for the current recovery: https://gemini.google.com/u/1/app/9e7338de09f81b3b inclusive. Existing checkpoint: https://docs.google.com/document/d/1bPHUCAU7LUxV5Mnxrcj93cGj2AYZHLaP/edit. Preserve newer checkpoints if present.
- Enumerate outstanding conversations and local originals; create a durable queue keyed by conversation URL and source SHA-256, retaining prior processing evidence. Track discovered, download pending, downloaded, source reviewed, held/rejected, render pending, rendered, final reviewed, uploaded verified, publish eligible, scheduled verified. Record exact blocker and next action per held item. Unknown is not success.
- Process all accessible local footage first; reconcile missing Gemini saves afterward. Confirm actual bytes on disk, not download toasts. Use regular authorized Chrome if needed; stop authentication challenges for owner action, never bypass. Continue independent local work.
- Use scripts/maya_batch_edit.py and docs/maya-local-batch-editor.md; absolute FFmpeg Full paths are documented in the editor. Batch approved manifest entries. The editor is a renderer, not an autonomous QC or downloader. Full-duration source and final visual review remain mandatory. Hold frozen or camera-only subjects, visible faces, poor framing, obvious garment distortion and anatomy or continuity defects. The owner checks exact product fidelity during Gemini generation. Existing footage can qualify for creative editing and Approved delivery with unknown product identity, reference, generated image hash or attachment history. Record evidence when available and mark gaps as unknown. Use current creative brief's evidenced hook treatments; do not invent winning formats. Isolate individual render failures and continue remaining entries; reconcile existing exports before reuse.
- Verify each upload in the existing Approved folder; preserve originals, drafts and existing uploads. Publishing eligibility is separate from creative approval. Verify the exact garment-to-listing match, active offer, cleared audio, disclosures, authorization and native confirmation before scheduling; no new live pilot or bulk authorization is implied.
- Persist compact queue/checkpoint after each batch or consequential external action; include counts, stable IDs, verified outputs and pending items. Retry transient failures at most twice with changed approach; ambiguous external actions are reconcile-only. Do not stop at documentation, first success, or one held item.
- End only when all known items have a verified terminal disposition or a genuine execution/tool limit prevents further work. If interrupted, report the exact next queue item and reason; next invocation resumes only unfinished work. Never claim automatic continuation across turns without a verified runner.
- Minimize usage: direct connectors and deterministic scripts first, no full-history rereads, no repeated research, no new infrastructure or generation during recovery. Keep existing schedules and permissions unchanged; spend $0.

## December 10 — production lineage and one-request acceptance

For each new creative, allocate a stable asset ID before generation and keep the strict generation lineage preflight. Persist batch ID, exact approved reference name/ID, product variant, exact affiliate listing ID/link and verification timestamp (or explicit UNKNOWN/HOLD), image ID/hash, Gemini prompt, intended evidence-backed hook/style, and Gemini conversation URL as soon as acknowledged. Record source MP4 hash, local path, full source QC decision, render manifest/version, final hash and full final QC decision, Drive file ID, caption, sound/disclosure status, and native scheduling ID/state as stages complete. Never infer SKU from garment similarity. Keep private records in the approved workspace; no credentials. Reuse existing creative records rather than creating a competing ledger.

The current recovery inventory is owner-reported 27 local files/26 unique hashes; three Approved uploads were independently listed. These are not proof of complete inventory, continuous QC, or publishing eligibility. Reconcile the latest checkpoint, including each unresolved conversation and held item, before any new generation. Review the complete sequence, including early and recurring independent subject motion, before approval. Selected stills cannot establish motion across the whole take.

One-request execution target: one durable queue, one active owner, deterministic inventory/hash/probe/render steps, bounded browser transfers, explicit visual review gates and verified Drive readback. Publishing consumes only eligible reviewed assets and requires existing exact-post authorization and native receipt. A blocked publishing item must not prevent other authorized production. Do not treat a prompt, renderer or synthetic test as a complete supervisor.

Implementation acceptance: build or recover a local executable queue runner around the existing renderer, with durable per-item state, atomic checkpoint writes, isolated item errors, safe restart, deduplication and explicit review/upload/publish gates. Test on copied fixtures without live actions; then test one real outstanding item under existing authorization and verify restart does not duplicate it. Only then widen to remaining eligible inventory. Do not invent automated browser, QC or publisher capabilities; keep unsupported stages as explicit review/owner gates. Do not install software or alter schedules without authorization. Record actual usage when available; no savings claims from missing analytics.

A run is complete only when the requested inventory has been reconciled and every item has a verified terminal disposition (approved/uploaded, rejected, or held with exact blocker); scheduling completion is reported separately. If the platform ends execution, persist exact next item. A single prompt cannot guarantee uninterrupted execution; unattended cross-run continuation requires separately verified runner capability.


## Auto-Edit visual review — December 10 owner decision

Prefer faceless fashion framing. Incidental partial-face visibility is acceptable when the garment stays the focus and movement looks natural. A prominent face can proceed when the owner approves that specific take. For repairable AI movement, brief visual glitches, or a static ending, cut around the affected frames and review the entire retained edit. Hold a clip if the usable remainder is too short or still visibly synthetic, misleading, or broken. An explicit owner rejection stays out of Approved until the owner reverses it.

Record the owner decision and source SHA-256. An owner-approved source still receives cut-by-cut export QA before upload. Preserve the unaltered raw and existing approved renders. This applies to editing; generation preferences and publishing gates continue to apply separately.

## Auto-edit download-first contract — December 10 recovery findings

Command: Run Maya Auto-Edit. Scope is download, deduplicate, technical and visual QA, edit, raw backup and Approved delivery only. No generation or publishing. This section supersedes conflicting ordering and historical reference requirements for auto-edit. Owner checks product fidelity during generation; missing historical lineage does not block editing. Exact affiliate verification remains a separate publishing gate.

Pinned destinations: Raw https://drive.google.com/drive/folders/1khXCCZVhEpu-jeWeMgTtGgR6AqmHnm_r ; Approved https://drive.google.com/drive/folders/1NNuxBGpg0p250bT_KB5sMOn56T12miMc . Use Mike Rantissi Gemini only. Current recovery checkpoint https://drive.google.com/open?id=1bPHUCAU7LUxV5Mnxrcj93cGj2AYZHLaP ; inclusive boundary 9e7338de09f81b3b. Future incremental runs use the last verified boundary, not a full historical scan.

Verified recovery: all 85 conversations in the inclusive range were reconciled, including 80 completed outputs with 79 distinct hashes. Maya Raw also retains one previously backed-up original outside the mapped set. The checkpoint records the exact conversation-to-file joins. Grouped asynchronous Chrome receipts cannot establish source identity.

Inventory all completed outputs (conversation URL plus output ordinal if multiple). Reconcile existing checkpoint and local/Drive hashes first. For unresolved outputs, use existing affirmative evidence where available; otherwise test a serialized download transaction: one active output, snapshot destination before click, wait for completed stable MP4 bytes and no pending partial download, verify decode and hash, bind receipt to that output before advancing. Use an isolated staging directory if supported by authorized browser settings; do not bypass authentication or use private endpoints. If multiple new files appear, mark ambiguous and reconcile before retrying. Persist per-output state immediately. The December 10 reconciliation verified this serialized approach on the bounded inventory. Never bulk-click asynchronous downloads. Duplicate hash is a resolved disposition only with verified output linkage.

Finish inventory and downloads before normal editing; if genuinely blocked, continue independent local processing and report incomplete inventory. Run existing local supervisor in batches, retain rejected portrait originals in Raw, exclude landscape from Approved and move to Trash only within explicit owner authorization. Preserve existing uploads and originals otherwise. Apply full-duration visual QA and evidenced editing treatments. Verify Raw and Approved by exact folder, source/final hashes and file IDs; no duplicate transfers. Use one active owner and atomic checkpoint. No schedule changes, new spending or repeated prompts as a substitute for a runner.

Completion requires each discovered output to have an evidenced saved/duplicate/rejected/no-output disposition, every retained unique original backed up, every qualified edit verified in Approved, and no unexplained pending mappings. Report counts separately. A platform interruption or Google verification is an incomplete run; preserve next exact output. Do not claim unattended continuation or one-command acceptance until real browser-to-Drive test and restart test pass.
