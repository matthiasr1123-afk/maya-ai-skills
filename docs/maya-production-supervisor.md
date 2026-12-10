# Maya local production supervisor

Run from a checkout on the existing Mac with Python 3.11+, FFmpeg Full, FFprobe and the existing fonts. Choose a private workspace outside the repository. On this Mac the recovery workspace is the `maya-production` folder inside the Maya project. Its queue includes the December 10 recovery records, the inclusive Gemini boundary, and the three historical Approved receipts. Publish code and tests only. Keep queue evidence, images, commerce records and video files private.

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

Later runs use the same command without `--sources` or `--intake` unless the originals directory or evidence changes. `--only ASSET_ID_OR_SHA256` limits processing for acceptance. Run without it to advance the full known queue. One workspace lock prevents concurrent runs. The command saves `queue.json` before rendering and after each item. A nonzero exit indicates a recorded processing error or invalid invocation. Inspect `summary.production_complete`, stages and next actions separately from the exit code. Browser inventory remains open until there is affirmative evidence of complete traversal through the specified boundary.

## Private intake

Supply a JSON object with `records` and optionally `source_dir`, `approved_folder_id` and `scope`. A scope records the inclusive Gemini `boundary`, `browser_reconciled`, `evidence` and `next_browser_action`. Each record patch names a stable `asset_id` and replaces only the top-level fields it supplies. Supply complete nested evidence objects when updating them. Update the existing creative record for the same asset and carry its locator in `creative_record`. Keep superseded evidence in the checkpoint. Treat the checked-in fixture records as synthetic data.

| Stage | Evidence fields in the per-asset record |
|---|---|
| Production identity | `asset_id`, `creative_record`, `batch_id`, `reference` with `id`, `name`, `variant`, `evidence`, `approved: true`. Inspect the exact seller imagery and use the actual approved reference asset. |
| Image and Gemini | `image` with `id`, `sha256`, `input_reference_id`, `evidence`, `checked_at`, `approved: true` and optional local `path`. Record `conversation_url` and `gemini` with exact `prompt`, `attached_image_sha256` and observed attachment evidence. Use `conversation_aliases` only for confirmed duplicate output. |
| Original | `source_sha256` and optional absolute `source`. The scanner discovers all `gemini_generated_video_*.mp4` in the originals directory. Pin the SHA-256 only after checking the completed save and its conversation. Unmapped files retain provisional records by full hash. Use `legacy: true` for already generated footage recovered from existing records. |
| Creative specification | `edit` with `format`, `evidence`, `brief_revision` and the renderer fields. Use the matching format and hook from the current [creative brief](maya-creative-brief.md). Cite the observed post or brief section and carry the approved variant. Standard is a short white Arial Bold line in safe space, seasonal uses Georgia, and `style: "clean"` supports the documented clean comparison. For the documented dark leopard car-seat treatment, use `leopard set` only when the product and format match. |
| Full source and final QA | `source_review` and `final_review` each include `decision: "pass"`, `sha256` of the reviewed file, `binding`, `full_playback: true`, `reviewer`, `checked_at` and `evidence`. Copy the source binding from `lineage_sha256` and the final binding from `final_review_binding` in the queue item. Include `freeze_resolution` when screened flags are reviewed. Look for exact product fidelity, early and recurring independent movement, anatomy, continuity, and overlay placement throughout full playback. |
| Held or rejected | `disposition` with `status: "held"` or `"rejected"`, full source `sha256` and `evidence`. Holds also require `next_action`. Clear the disposition when the asset is ready to proceed. For a checked conversation with no usable video, use `status: "browser_resolved"` and observed evidence. |
| Drive | Copy the `drive_handoff` from the queue. First reconcile Approved and check for an existing file by expected filename and SHA-256. Save a `drive_attempt` with the handoff hash, timestamp and attempt evidence before an authorized transfer. Once uploaded or located, add `drive` with authenticated readback `id`, `title`, `parent_ids`, `mime_type`, `size`, `sha256_checksum`, `checked_at` and `evidence`. Use the existing connector and exact Approved folder. If the transfer outcome is unclear, reconcile the existing attempt before any retry. |
| Affiliate | `affiliate` takes the [existing signed-in creator verification record](maya-affiliate-integration.md) plus `listing_url` containing the exact product ID and the exact `variant`. The shared eligibility gate checks current account evidence. A new creative also needs this evidence before generation. Existing recovered footage may be creatively reviewed while the offer remains unresolved. |
| Publishing | `publishing` records `account`, `caption`, `target_at` with timezone, `sound_id`, `sound_evidence`, `commercial_sound_cleared: true`, `ai_disclosure: true`, `affiliate_disclosure: true`, `disclosure_evidence`, and observed `native_reconciliation`. The command writes a hashed `publishing_handoff` only after QA, verified Drive and the exact offer. `authorization` requires that handoff's `handoff_sha256`, `checked_at` and evidence of exact-post authorization. Use the existing native workflow only after `publish_eligible`. |
| Native attempt or receipt | Save `native` with `handoff_sha256`, `account`, `checked_at`, `evidence` and state `attempt_pending` before the external operation. An ambiguous attempt requires reconciliation. Only a read-back native `id` and confirmed state `scheduled` or `published` on the authorized handoff qualify as verified. |

Use timezone-aware timestamps for observations. The local runner accepts evidence from operators and existing tools. It performs local hashing, screening, rendering and evidence matching. Browser access, generation, full-video review, Drive transfer and native publishing are external gates. If Google requests identity verification, leave the browser item pending for the owner and continue independent local steps.

## Export and restart behavior

An export receipt ties the content SHA-256 to the original SHA-256, renderer version, exact hook text, treatment, font hash, vertical placement and timing. The renderer checks decoded frames and duration, source dimensions, H.264, pixel format, portrait layout and absence of audio. After a crash between writing the export and its receipt, or for a legacy export, it builds the intended export in a staging directory and adopts the existing file only if the bytes match. On disagreement, preserve both the original and existing export, and record the blocker. Use a separate review output location for a revised spec after reconciling the prior export and uploads.

FFmpeg screens the full timeline for decode errors and near-static segments of at least half a second. This detector measures frame differences. Full playback and comparison with the exact reference remain mandatory for subject motion and fidelity. Existing historical uploads can be verified against local archived bytes before complete lineage is recovered. They remain ineligible for further handoff until requalified.

Run the local tests:

```sh
python3 -B -m unittest discover -s scripts -p 'test_maya*.py' -v
```
