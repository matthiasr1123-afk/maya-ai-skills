# Maya local batch editor

## Run Maya Auto-Edit

Check the [current creative brief](maya-creative-brief.md#mandatory-auto-edit-hook-and-caption--december-11-2026), the [production supervisor checkpoint](maya-production-supervisor.md) and the Master Posting Queue. Verify the template against the exact review exports and record the owner's decision. While approval is pending, limit work to the two existing tests. Reuse their verified render and Drive receipt when available. Keep review assets in the Auto-Edit Review tab and folder until approved.

After template approval, process only unfinished footage. Reconcile local and Drive source and export SHA-256 hashes, prior receipts and scheduler reservations before downloading or rendering. Exclude assets in use by the scheduler. Batch eligible local work first and preserve raw and existing Approved files.

1. Use the creative brief's `serif` or `outlined` profile. Write two short product-specific lines and display the hook from the first through the last frame. Inspect the hook at full size over the actual garment.
2. Keep the best natural movement and cut glitches and unnecessary static endings. Target 5–6 seconds at normal speed where appropriate. Record the reason for a different duration. Keep the established runtime for a hook-only review unless the review calls for a new cut.
3. Review the source and final timeline for motion, framing, garment accuracy, cuts and legibility. Export a silent vertical H.264 MP4 and its paired UTF-8 caption. Reuse the exact individual caption when one exists.
4. Reconcile delivery by file ID, filename, parent folder, size and SHA-256. Record the export and caption together in the Master Posting Queue with the source ID and hash and the exact product reference and offer ID when known.

## Running the local editor

Use the Mac's existing FFmpeg Full, FFprobe and Python 3. For the December 11 review renderer, the manifest is a JSON array. Each entry binds `source` and full `sha256` to `style` (`serif` or `outlined`), `hook`, `hook_subtitle` and `caption`. Use the fixed placement in the creative brief. Optional `keep_frames` contains ordered, nonoverlapping, zero-based, end-exclusive frame ranges and requires a constant-frame-rate source. Keep cuts at source speed. Review complete source and final timelines.

Verify the renderer revision before use. The older single-line renderer on main and in the existing Mac production installation predates the two-line profile. The December 11 review copies use renderer version 3. Keep production behind the test approval gate and verify the matching renderer and supervisor revision before the first production batch.

A stable source-hash filename and matching receipt allow safe reuse. The receipt binds the original, edit and caption spec, fonts and output hash. Use a distinct review output directory to revise an edit. Leave existing scheduler assets and active posting rows in place.

## Mandatory publishing handoff — current contract

Auto-Schedule is a publisher, not an editor. Upload the exact Approved MP4 bytes (verify SHA-256 against Drive download); never invoke FFmpeg, drawtext, automatic disclosure derivatives, hook replacement, or video re-encoding inside Auto-Schedule. Do not reuse stale publishing derivatives. The creative hook belongs to the editor. Keep the original creative hook and required clear affiliate disclosure; verify applicable in-video disclosure requirements, not just caption/native labels. If an Approved clip needs a compliant disclosure or creative repair, route it to a separate creative-preparation review, preserve its master, and hold it from publishing until a compliant approved replacement exists. No automatic overlay in scheduler. Maintain one existing or newly created if absent master posting queue alongside Approved in Drive, keyed by immutable Drive ID and SHA-256; one row per video including existing hook, verified or provisional product identity, unique creative caption, complete disclosure-ready caption, hashtags, commercial sound evidence, exact offer ID, readiness, future America/Los_Angeles slot and native receipt. Assign captions even to held assets using only observed details. Editor populates queue at delivery; scheduler consumes it and checks freshness, exact offer and duplicate status. Reconcile existing posts before each submission. Preserve successful native scheduling sequence and settled receipt requirement. Target seven daily only within actual account limits, prioritize verified sales/commission and rotate creatives. Commands “schedule post” and “Run Maya Auto-Schedule” use this contract. This supersedes any conflicting historical pilot recipes. No scheduled-task changes or additional spending.
