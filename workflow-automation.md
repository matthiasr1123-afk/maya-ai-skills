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

The supervisor owns the entire requested inventory, not a fixed six-video sample. Do not report COMPLETE while eligible work remains. This is an operating contract, not evidence that an unattended executable orchestrator exists.

- Single active run owner: reconcile any in-flight Work run before starting another; do not race downloads, renders, uploads or scheduling.
- Load the latest checkpoint once. Historical boundary for the current recovery: https://gemini.google.com/u/1/app/9e7338de09f81b3b inclusive. Existing checkpoint: https://docs.google.com/document/d/1bPHUCAU7LUxV5Mnxrcj93cGj2AYZHLaP/edit. Preserve newer checkpoints if present.
- Enumerate outstanding conversations and local originals; create a durable queue keyed by conversation URL and source SHA-256, retaining prior processing evidence. Track discovered, download pending, downloaded, source reviewed, held/rejected, render pending, rendered, final reviewed, uploaded verified, publish eligible, scheduled verified. Record exact blocker and next action per held item. Unknown is not success.
- Process all accessible local footage first; reconcile missing Gemini saves afterward. Confirm actual bytes on disk, not download toasts. Use regular authorized Chrome if needed; stop authentication challenges for owner action, never bypass. Continue independent local work.
- Use scripts/maya_batch_edit.py and docs/maya-local-batch-editor.md; absolute FFmpeg Full paths are documented in the editor. Batch approved manifest entries. The editor is a renderer, not an autonomous QC or downloader. Full-duration source and final review, exact reference fidelity and recurring subject movement remain mandatory. Use current creative brief's evidenced hook treatments; do not invent winning formats. Isolate individual render failures and continue remaining entries; reconcile existing exports before reuse.
- Verify each upload in the existing Approved folder; preserve originals, drafts and existing uploads. Publishing eligibility is separate from creative approval. Exact offer, cleared audio, disclosures, authorization and native confirmation remain mandatory; no new live pilot or bulk authorization is implied.
- Persist compact queue/checkpoint after each batch or consequential external action; include counts, stable IDs, verified outputs and pending items. Retry transient failures at most twice with changed approach; ambiguous external actions are reconcile-only. Do not stop at documentation, first success, or one held item.
- End only when all known items have a verified terminal disposition or a genuine execution/tool limit prevents further work. If interrupted, report the exact next queue item and reason; next invocation resumes only unfinished work. Never claim automatic continuation across turns without a verified runner.
- Minimize usage: direct connectors and deterministic scripts first, no full-history rereads, no repeated research, no new infrastructure or generation during recovery. Keep existing schedules and permissions unchanged; spend $0.
