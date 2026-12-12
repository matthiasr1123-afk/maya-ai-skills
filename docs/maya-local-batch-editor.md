# Maya local batch editor

## Run Maya Auto-Edit

Check the [current creative brief](maya-creative-brief.md#mandatory-auto-edit-hook-and-caption--december-11-2026), the [production supervisor checkpoint](maya-production-supervisor.md) and the Master Posting Queue. The owner approved both exact December 11 test exports. Use the outlined and serif profiles for future edits. The approval is recorded in the Master Posting Queue’s Auto-Edit Review tab. The test assets remain in their review folder.

Process only unfinished footage. Reconcile local and Drive source and export SHA-256 hashes, prior receipts and scheduler reservations before downloading or rendering. Exclude assets in use by the scheduler. Batch eligible local work first and preserve raw and existing Approved files.

**Creative change boundary.** Never add “Ad · I may earn a commission” or any other unapproved overlay, whether rendered into the MP4 or added with Studio Text. Keep the approved two-line hook, saved caption, and required native Paid partnership and AI-generated disclosures. Put the draft on HOLD when compliant disclosure is insufficient or unverified. Get approval for the exact wording, placement, and duration of any additional required treatment before applying it across videos.

1. Use the creative brief's `serif` or `outlined` profile. Write two short product-specific lines and display the hook from the first through the last frame. Inspect the hook at full size over the actual garment.
2. Keep the best natural movement and cut glitches and unnecessary static endings. Target 5–6 seconds at normal speed where appropriate. Record the reason for a different duration. Keep the established runtime for a hook-only review unless the review calls for a new cut.
3. Review the source and final timeline for motion, framing, garment accuracy, cuts and legibility. Export a silent vertical H.264 MP4 and its paired UTF-8 caption. Reuse the exact individual caption when one exists.
4. Reconcile delivery by file ID, filename, parent folder, size and SHA-256. Record the export and caption together in the Master Posting Queue with the source ID and hash and the exact product reference and offer ID when known.

## Running the local editor

Use the Mac's existing FFmpeg Full, FFprobe and Python 3. For the December 11 review renderer, the manifest is a JSON array. Each entry binds `source` and full `sha256` to `style` (`serif` or `outlined`), `hook`, `hook_subtitle` and `caption`. Use the fixed placement in the creative brief. Optional `keep_frames` contains ordered, nonoverlapping, zero-based, end-exclusive frame ranges and requires a constant-frame-rate source. Keep cuts at source speed. Review complete source and final timelines.

Use renderer version 3 and the matching supervisor from this repository. Verify both deployed Mac files against the same revision. Run a three-video production acceptance batch with unfinished, unreserved sources before marking the workflow ready for routine use. Record verified export, caption, Drive and queue receipts for all three. Existing approved tests serve as typography references.

A stable source-hash filename and matching receipt allow safe reuse. The receipt binds the original, edit and caption spec, fonts and output hash. Use a distinct review output directory to revise an edit. Leave existing scheduler assets and active posting rows in place.

## Mandatory publishing handoff — current contract

Deliver the exact reviewed export and its caption to the existing queue with the Drive ID and SHA-256. Preserve the original and all reservations. Use the [native Work scheduling and disclosure standard](../workflow-automation.md#native-disclosure-standard) for publishing eligibility and format-level evidence. Keep approved footage and captions exact and preserve required native labels. Keep unresolved formats on Publishing HOLD with the draft unchanged. For scheduling use the [consolidated batch approval procedure](../workflow-automation.md#consolidated-batch-approval), the current dated HQ slots and the verified native Studio receipt before moving inventory.
