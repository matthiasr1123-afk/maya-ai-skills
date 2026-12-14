# Maya local production supervisor

## Offline production / publishing separation — December 14, 2026
Owner-authorized repair: offline still/prompt generation, separately authorized Gemini generation and unfinished-source editing do not require a live creator offer/stock/attachability check. Require actual approved seller reference, exact known listing ID and visually evidenced variant, prior validated product identity (new tests may use exact owner-supplied seller/listing reference), and distinct source/asset lineage. Record current creator eligibility as UNKNOWN/PUBLISHING HOLD when stale or unavailable; never represent historical evidence as current. Known retired/ineligible products remain excluded. Current offer, variant, stock, health, disclosures and exact owner authorization remain mandatory before any submission. No TikTok writes or hold release. Do not repeat known blocked browser checks. For five new assets use 3 proven / 2 new when qualified, log shortfalls; existing Approved inventory first. At current inventory of 82 approved videos (Dec 14 morning observation), cap this repair to one actual unresolved-capability pilot; subsequent scheduled production is demand-led, not a mandatory stock build. Reuse already finished footage, reserve consumed identities, and do not count concepts as images. Require native reference-bound image output and measured 9:16 fidelity before animation. Gemini only on separately authorized included Mike Rantissi account, one portrait pilot then stop if capability fails; no external spending. Edit only unfinished unreserved sources, with approved opening hook, individual lowercase caption and five relevant lowercase tags, exact product mapping, full source/final QC and verified Drive readback. Keep existing approved assets unchanged. Record actual output hashes/links, permissions, installed versions and blockers; repository docs alone do not prove local installation. Preserve existing schedule, analytics/support, incident controls and all disclosure requirements.

Run from a checkout on the existing Mac with Python 3.11+, FFmpeg Full, FFprobe and the existing fonts. Choose a private workspace outside the repository. On this Mac the recovery workspace is the `maya-production` folder inside the Maya project. Its queue includes the December 10 recovery records, the inclusive Gemini boundary, and the three historical Approved receipts. Publish code and tests only. Keep queue evidence, images, commerce records and video files private.

The owner approved both December 11 hook profiles. The repository includes renderer version 3 and its matching supervisor. Confirm both Mac executables match the same revision before invoking the installed path. For production acceptance, use `--only` for each of three unfinished, unreserved sources. Expand to routine use only after all three exports, captions, Drive receipts and queue entries verify.

**Creative check before handoff.** Never add “Ad · I may earn a commission” or any other unapproved overlay, whether rendered into the MP4 or added with Studio Text. Keep the approved two-line hook, saved caption, and required native Paid partnership and AI-generated disclosures. Put the draft on HOLD when compliant disclosure is insufficient or unverified. Get approval for the exact wording, placement, and duration of any additional required treatment before applying it across videos. Record the approved visible text against the export and the reopened private draft before issuing a publishing handoff.

Exact launch command for the prepared Mac workspace:

```sh
python3 -B "$HOME/Documents/ChatGPT/Maya TikTok Shop _ UGC Studio/maya-production/bin/maya_supervisor.py" --workspace "$HOME/Documents/ChatGPT/Maya TikTok Shop _ UGC Studio/maya-production"
```

From another checkout, run:

```sh
python3 -B scripts/maya_supervisor.py --workspace "/absolute/path/to/maya-production"
```

For a new workspace or an import of newly verified evidence, run:

```sh
python3 -B scripts/maya_supervisor.py \
  --workspace "/absolute/path/to/maya-production" \
  --sources "$HOME/Downloads" \
  --intake "/absolute/path/to/private-intake.json"
```

Later runs use the same command without `--sources` or `--intake` unless the originals directory or evidence changes. `--only ASSET_ID_OR_SHA256` limits processing for acceptance. After production acceptance, batch only unfinished, eligible sources that have cleared duplicate checks and are outside active scheduler inventory. One workspace lock prevents concurrent runs. The command saves `queue.json` before rendering and after each item. A nonzero exit indicates a recorded processing error or invalid invocation. Inspect `summary.production_complete`, stages and next actions separately from the exit code. Browser inventory remains open until there is affirmative evidence of complete traversal through the specified boundary.

## Existing footage

The owner checks product fidelity during Gemini generation. Editing and Approved delivery use the visible quality of the existing video. Preserve any verified reference or garment identification and record unknowns when the reference, generated image or attachment history is missing. Use only visual descriptions and evidenced treatments when the seller identity is unknown. Existing footage still needs full source and final visual QA. The separate preflight for future generation retains the approved reference, exact variant and image-to-Gemini lineage.

## Private intake

Supply a JSON object with `records` and optionally `source_dir`, `approved_folder_id` and `scope`. A scope records the inclusive Gemini `boundary`, `browser_reconciled`, `evidence` and `next_browser_action`. Each record patch names a stable `asset_id` and replaces only the top-level fields it supplies. Supply complete nested evidence objects when updating them. Update the existing creative record for the same asset and carry its locator in `creative_record`. Keep superseded evidence in the checkpoint. Treat the checked-in fixture records as synthetic data.

| Stage | Evidence fields in the per-asset record |
|---|---|
| New generation identity | `asset_id`, `creative_record`, `batch_id`, `reference` with `id`, `name`, `variant`, `evidence`, `approved: true`. Inspect the exact seller imagery and use the actual approved reference asset. |
| New generation image and Gemini | `image` with `id`, `sha256`, `input_reference_id`, `evidence`, `checked_at`, `approved: true` and optional local `path`. Record `conversation_url` and `gemini` with exact `prompt`, `attached_image_sha256` and observed attachment evidence. Use `conversation_aliases` only for confirmed duplicate output. |
| Original | `source_sha256` and optional absolute `source`. The scanner discovers all `gemini_generated_video_*.mp4` in the originals directory. Pin the SHA-256 after checking the completed save. Retain confirmed conversation links and record unresolved links as unknown. Unmapped files retain provisional records by full hash. Use `legacy: true` for already generated footage recovered from existing records. |
| Creative specification | `edit` binds `format`, `evidence`, `brief_revision`, `style` (`serif` or `outlined`), `hook`, `hook_subtitle` and the individual `caption`. Use the fixed two-line profile and exact product wording described in the [current creative brief](maya-creative-brief.md#mandatory-auto-edit-hook-and-caption--december-11-2026). Carry the exact garment reference and offer ID when verified. |
| Full source and final QA | `source_review` and `final_review` each include `decision: "pass"`, `sha256` of the reviewed file, `binding`, `full_playback: true`, `reviewer`, `checked_at`, and specific `evidence`. Copy `source_review_binding` or `final_review_binding` from the queue. The `checks` object must set `movement`, `anatomy`, `framing`, `face_framing`, and `garment_integrity` to true. Existing receipts with `faceless: true` remain valid. Final reviews also set `edit` to true. Review the complete timeline in playback or in consecutive frame order. Include `freeze_resolution` for technical flags and document early and recurring subject motion, visible defects, and the final two-line hook and individual caption. |
| Optional garment identification | `product` may record `name`, `variant` and observed `evidence` without an approved reference. A description is sufficient for organizing a creative. Scheduling also requires `affiliate_product_id` and `affiliate_match_evidence` tying the exact garment to the verified offer, in either `product` or `reference`. |
| Held or rejected | `disposition` with `status: "held"` or `"rejected"`, full source `sha256` and `evidence`. Holds also require `next_action`. Clear the disposition when the asset is ready to proceed. For a checked conversation with no usable video, use `status: "browser_resolved"` and observed evidence. |
| Drive | Copy the `drive_handoff` from the queue. First reconcile Approved and check for an existing file by expected filename and SHA-256. Save a `drive_attempt` with the handoff hash, timestamp and attempt evidence before an authorized transfer. Once uploaded or located, add `drive` with authenticated readback `id`, `title`, `parent_ids`, `mime_type`, `size`, `sha256_checksum`, `checked_at` and `evidence`. Use the existing connector and exact Approved folder. If the transfer outcome is unclear, reconcile the existing attempt before any retry. |
| Affiliate | `affiliate` takes the [existing signed-in creator verification record](maya-affiliate-integration.md) plus `listing_url` containing the exact product ID and the exact `variant`. The shared eligibility gate checks current account evidence. A new creative also needs this evidence before generation. Existing recovered footage may be creatively reviewed while the offer remains unresolved. |
| Publishing | `publishing` records `account`, `caption`, `target_at` with timezone, `sound_id`, `sound_evidence`, `commercial_sound_cleared: true`, `ai_disclosure: true`, `affiliate_disclosure: true`, `disclosure_evidence`, and observed `native_reconciliation`. The command writes a hashed `publishing_handoff` only after QA, verified Drive and the exact offer. `authorization` requires that handoff's `handoff_sha256`, `checked_at` and evidence of exact-post authorization. Use the existing native workflow only after `publish_eligible`. |
| Native attempt or receipt | Save `native` with `handoff_sha256`, `account`, `checked_at`, `evidence` and state `attempt_pending` before the external operation. An ambiguous attempt requires reconciliation. Only a read-back native `id` and confirmed state `scheduled` or `published` on the authorized handoff qualify as verified. |

Use timezone-aware timestamps for observations. The local runner accepts evidence from operators and existing tools. It performs local hashing, screening, rendering and evidence matching. Browser access, generation, full-video review, Drive transfer and native publishing are external gates. If Google requests identity verification, leave the browser item pending for the owner and continue independent local steps.

## Export and restart behavior

An export receipt ties the content SHA-256 to the original SHA-256, renderer version, both hook lines, fixed visual treatment, font hashes, retained frames and caption SHA-256. The renderer checks decoded frames and duration, source dimensions, H.264, pixel format, portrait layout and absence of audio. After a crash between writing the export and its receipt, or for a legacy export, it builds the intended export in a staging directory and adopts the existing file only if the bytes match. On disagreement, preserve both the original and existing export, and record the blocker. Use a separate review output location for a revised spec after reconciling the prior export and uploads.

FFmpeg screens the full timeline for decode errors and near-static segments of at least half a second. This detector measures frame differences. Review the entire source to identify usable motion and repairable glitches or static passages. Record approved retained ranges in `edit.keep_frames`, using zero-based, end-exclusive frame bounds. Target a 5–6 second edit at normal speed where appropriate. Record exceptions such as hook-only review. The final binding includes the ranges and the new export must pass visual review across every retained segment and cut. Prefer faceless framing and accept incidental partial faces. Use prominent face footage only after clip-specific owner approval. Preserve the owner’s explicit rejection and hold a repair that still looks conspicuously synthetic. Preserve prior Approved uploads and their readbacks. Requalify them through the same visual QA before any new publishing handoff.

Run the local tests:

```sh
python3 -B -m unittest discover -s scripts -p 'test_maya*.py' -v
```
