# Maya local batch editor

## `Run Maya AutoEdit`

When Mike says “Run Maya AutoEdit,” run Maya Auto-Edit on the full batch. First check the current GitHub creative brief, Gemini learning log, and this editor guide. Resume from the existing checkpoint and reconcile source and export hashes to avoid repeating completed work.

1. Give every usable clip a short, product-specific opening hook with Maya’s approved typography, timing, and safe placement.
2. Trim 10-second footage to the documented 5–6 second target at normal speed. Keep the strongest natural movement and cut glitches and static endings. Flag clean cuts that need to stay under 5 seconds for review.
3. Check the rendered hooks, framing, product details, and cuts through the end. Export silent vertical MP4s and verify every upload by Drive readback.
4. Preserve the originals and existing Approved files. Deliver one Drive review link with any short-cut exceptions, and wait for Mike’s sign-off before posting.

## Running the local editor

Run from the repository on the Mac with FFmpeg Full, FFprobe and Python 3. Use a JSON array with one object per visually reviewed source. Each object needs `source`, full `sha256`, and a short product-specific `hook`. Optional fields are `style` (standard, seasonal or clean), `hook_y` (vertical fraction, default 0.18), and `hook_seconds` (default 2). Review the complete source for motion, anatomy, face framing and garment integrity. Partial face visibility can pass when incidental. A prominent face can pass an explicit owner review of that take. Record exact reference details when available. For repairable glitches or still stretches, set optional `keep_frames` to ordered, nonoverlapping retained frame ranges. Each range is zero-based and end-exclusive. For example, `[[0, 72], [96, 144]]` keeps frames 0–71 and 96–143 and joins them in order. The option requires a constant-frame-rate source.

```sh
shasum -a 256 /path/to/source.mp4
python3 scripts/maya_batch_edit.py /path/to/manifest.json /path/to/review-exports
```

Inspect an initial export at full size. The default treatment is a single centered white Arial Bold line early in the clip. Seasonal uses Georgia. A clean comparison omits the hook and its placement and timing fields. Move the hook clear of product details and TikTok controls. The render preserves the original and its framing. It creates a silent H.264 MP4 using the entire source timeline or the exact requested retained frames. Overlay timing starts at the opening of the edited timeline. Inspect every export through the end. A stable filename based on source hash prevents overwriting existing exports. Use a separate review directory when revising an edit. The export receipt binds the original, exact spec, font and output SHA-256. Unreceipted exports qualify only through an exact match with a freshly staged intended render. Individual failures leave the remaining manifest entries runnable and result in a nonzero exit. Use the [production supervisor](maya-production-supervisor.md) for queue state, technical screening, and review and delivery gates.

After approval, reconcile the source hash and final asset against Approved and existing posts. Record available garment identification and leave unresolved identity as unknown. Save the exact listing, caption, disclosure and sound evidence before scheduling. Upload only verified edits and confirm the Drive result by readback. Verify the SKU and commercial sound separately before scheduling.

## Mandatory publishing handoff — current contract

Auto-Schedule is a publisher, not an editor. Upload the exact Approved MP4 bytes (verify SHA-256 against Drive download); never invoke FFmpeg, drawtext, automatic disclosure derivatives, hook replacement, or video re-encoding inside Auto-Schedule. Do not reuse stale publishing derivatives. The creative hook belongs to the editor. Keep the original creative hook and required clear affiliate disclosure; verify applicable in-video disclosure requirements, not just caption/native labels. If an Approved clip needs a compliant disclosure or creative repair, route it to a separate creative-preparation review, preserve its master, and hold it from publishing until a compliant approved replacement exists. No automatic overlay in scheduler. Maintain one existing or newly created if absent master posting queue alongside Approved in Drive, keyed by immutable Drive ID and SHA-256; one row per video including existing hook, verified or provisional product identity, unique creative caption, complete disclosure-ready caption, hashtags, commercial sound evidence, exact offer ID, readiness, future America/Los_Angeles slot and native receipt. Assign captions even to held assets using only observed details. Editor populates queue at delivery; scheduler consumes it and checks freshness, exact offer and duplicate status. Reconcile existing posts before each submission. Preserve successful native scheduling sequence and settled receipt requirement. Target seven daily only within actual account limits, prioritize verified sales/commission and rotate creatives. Commands “schedule post” and “Run Maya Auto-Schedule” use this contract. This supersedes any conflicting historical pilot recipes. No scheduled-task changes or additional spending.
