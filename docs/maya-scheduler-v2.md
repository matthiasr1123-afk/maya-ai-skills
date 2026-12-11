# Maya Scheduler V2

The scheduler is a subcommand of the existing production supervisor. Its batch state lives in `scope.scheduling.execution_v2` in the existing private `queue.json`. It uses the existing supervisor lock and durable JSON writer. Rendering, generation, creative approval, and the established Approved Drive folder remain upstream.

## Evidence

Historical Studio sessions demonstrated private draft reopening, keyboard time entry, settled scheduled receipts and a consolidated batch confirmation. Other attempts reached Studio and failed with a generic error. Account-specific failure causes and unattended scheduling remain unverified.

## Run the offline checks

From the directory containing `bin` and `tests` in the local production workspace:

```sh
PYTHONDONTWRITEBYTECODE=1 python3 -m unittest discover -s tests -v
node --test tests/test_studio.js
python3 bin/maya_supervisor.py schedule --help
```

In the GitHub checkout, replace `bin` with `scripts`. Python 3.11 or later and Node are sufficient for these checks. The tests use disposable queues, fake media and mock browser/connector responses. The implementation run also validated current Sheet and local queue reads. No new submission, retry, draft write, calendar change, Drive move, render, or spending was performed.

## Stage protocol

Use the current private production workspace as `--workspace`. Keep inputs, receipts, confirmations and local paths in that workspace. A preview reads the queue without reserving any item:

```sh
python3 bin/maya_supervisor.py schedule --workspace /path/to/maya-production plan --event request.json
python3 bin/maya_supervisor.py schedule --workspace /path/to/maya-production reserve BATCH-ID --event request.json
python3 bin/maya_supervisor.py schedule --workspace /path/to/maya-production status BATCH-ID
```

The request contains `batch_id`, the exact authorized `count`, `hq`, `snapshot`, and `candidates`. The planner uses the dated HQ source, inclusive `first_day` and `last_day`, `max_per_day`, product-group `mix` counts and explicit `slots` with `target_at` and the existing `calendar_row`. Slots can specify conditional gates and allowed angle or product groups. Use the Los Angeles offset in every slot. With `snapshot.sheet_queue` and `snapshot.sheet_calendar`, pass formatted range values beginning at row 5, with tab headers. Include fresh native scheduled, published, pending, failed, private-draft and slot observations in `snapshot.records`. Normalize stable IDs and occupied slots before considering a candidate. Unknown and unrelated reservations stay occupied. Use verified capacity and mark conditional gates true only when supported by current native and HQ evidence.

Each candidate carries the exact media revision and Drive ID, stable asset and source hash, local path, queue row, caption, garment reference, offer and variant, product grouping, angle and hook, saved sound with artist and evidence, target audience, paid partnership and AI labels, original ad setting, displayed terms and the required approval mode. Use current eligible and blocked evidence. The rank vector stores comparable evidence in descending priority as commission, orders, GMV and age-matched views. Encode money in cents. Use a zero ranking contribution when that evidence is unavailable, while keeping the missing metric documented in the HQ source. The ready private-draft candidate includes its native ID and target. The planner accounts for occupied slots, takes the earliest eligible gaps, uses the day’s existing mix and surrounding offers and angles, and reports each shortfall explicitly. A shortfall leaves verified drafts private. A new, smaller request may adopt those exact drafts after a fresh queue and native check.

| Supervisor stage | Authorized caller action |
| --- | --- |
| `begin_prepare` | Check the same account, Approved parent and bytes, exact active offer and variant, slot and duplicate state. Pass the manifest hash and a fresh `checked_at` timestamp with `slot_open`, `duplicate_clear`, `offer_active`, `variant_purchasable` and `approved_parent_and_hash_verified`. An existing draft reservation is available only to that exact draft. Consume the newly returned `prepare_draft` or `reopen_draft` intent once. |
| `recover_draft` | Resolve the exact saved draft and reopen it by native ID. Use an existing verified composer or hold the item if the save outcome is unclear. Record an `observe` event with `kind: draft`, item index, intent, timestamp and structured native readback. The manifest must match the reopened composer, description and preview, saved timeline, product, disclosures, audience, selected slot with closed picker and draft ID. |
| `request_qc` | Reopen the exact private draft and independently review the complete video before approval. Verify an approved on-screen hook and typography, the entire retained edit, first-second movement, correct garment and purchasable variant, exact caption, audible and commercially cleared saved track, correct disclosure labels, duplicate/angle checks, and rotation against adjacent posts. Record a structured `observe` event with `kind: qc`, matching draft ID, account, manifest SHA, media SHA, an independent reviewer, source URL, all required booleans and specific evidence. The engine stops the batch on `HOLD`; `PASS` is bound to the exact draft and media hash. Do not self-certify unobserved video playback or treat a native saved-fields check as proof of actual hook quality. Multi-post batches must have distinct songs, with no repeated track in adjacent slots. |
| `request_approval` | Present the exact ordered batch once where supported. Record the actual confirmation reference, time and `batch_sha256` with `approve`. Scope approval to the displayed terms and listed drafts. Use `per_item` when the host requires item-specific action-time acceptance. |
| `begin_submit` | Reopen the exact draft and recheck Approved hash, duplicate and slot clearance, current offer, caption, product, timeline, labels and timezone. Supply the newly observed draft readback, visible native post IDs, and required item confirmation. Consume the newly returned `submit_once` intent once through the authorized browser. |
| `observe_receipt` | The submit token is already checkpointed. Inspect the exact Posts row, refresh, and confirm the same native ID, caption and slot, or record a definite Failed state for the same native ID. Submit the `receipt` observation. Processing, missing IDs and ambiguous results remain read-only recovery. Definite failure stops the batch and keeps the file in Approved. |
| `reconcile_inventory` | Read the exact row/file plan from `reconciliation` using the item index. Apply it through the existing Sheets and Drive connectors. Write and verify the receipt in the same queue and calendar rows, then update the existing file’s parents and verify original Drive ID, hash and destination. Return a `reconciled` observation with the full readback. On partial failure, repeat reconciliation with the same receipt. |
| `complete` | All requested items have settled and their inventory and both Sheet rows were read back. |

Use `begin`, `approve`, `observe` and `reconciliation` with `--event FILE`, exactly as `status` directs. Item indexes are zero-based. The fixture definitions in `tests/test_schedule.py` provide the event schemas and a full end-to-end offline example. Never replay a mutation token from terminal output or a prior tool call. On interruption query `status` and follow its recovery action. If an external actor is scheduling, wait for that actor to finish before reserving a batch.

## Live integration status and known QC blocker (December 11)

- The connector-backed Posting Queue and Posting Calendar were read in this chat without mutation, and the white striped quarter-zip Approved file's Drive metadata was verified: name `maya-0a8dd51ebcbe8ea94641.mp4`, ID `1AZziBrLnkffNFuxy7o4aHIfTWWs1iXCd`, checksum `309a06e3a2be77e825ce2efb6e412eb5f23095be9052efd5aba65987a787eb63`, under the Approved folder. This establishes read-only Drive and Sheets access, not the local supervisor's cross-process adapter or TikTok Studio readback.
- The queue explicitly says **No on-screen hook** for the white striped quarter-zip draft `1627930026246`; the corresponding calendar says "no overlay on exact inventory revision". Under the new mandatory QC gate this draft cannot PASS until actual playback confirms an approved on-screen hook or an authorized corrected revision is separately prepared and verified. Do not overwrite or modify the current reserved draft during V2 implementation.
- Read-only local Chrome inspection was attempted but unavailable in this Chat session: the Browser connection requires the originating browser context. To complete the missing Studio and native controls verification, use an authorized Work browser session with the relevant connected tab and execute exactly one existing private draft read-only after any active QC/scheduler session ends. No login bypass, editing or submission.
- All new QC and sound-rotation checks on this branch are code changes with regression tests committed, **not independently executed against local binaries or live TikTok** in this Chat session. The earlier 14 offline tests predate the added QC gate and must be rerun by Codex before production cutover. The installed skill remains unchanged until its editor is available.

## Rollout and acceptance

The supervisor, snapshot checks and lifecycle are executable. `maya_studio.js` implements the repeatable authorized file-picker, caption, draft-open and final-click sequences, with native readback assertions and settled lookup. The live client still needs bindings for dedicated-window routing, native Showcase and variant readback, saved Favorite controls, labels, the focused clock picker, and exact Studio row extraction. `maya_reconcile.py` implements idempotent queue/calendar and Drive orchestration through a connector interface. Live Sheets and Drive bindings and their cross-writer behavior still need acceptance. No unattended runner or production trigger is installed.

First bind the Work computer-use and connected services in an isolated session after the current scheduling run finishes. The smallest non-publishing validation is reopening one already verified private draft read-only and comparing the caption, exact offer, timeline, labels, account and closed scheduled time with the manifest. Historical browser traces already cover normal preparation and private draft reopening, so no owner recording is required now. End-to-end acceptance later requires a separately requested exact batch and any real action-time confirmation that applies, a settled same-ID Studio receipt after refresh, and readback of the queue, calendar and unchanged MP4 at the scheduled folder. Preserve all current drafts and scheduled posts during development.

### Installed scheduler routing

Keep the current skill and append this routing paragraph when its editor is available:

> Use the existing Maya production supervisor's scheduler runbook for read-only planning from the current dated HQ policy, Master Posting Queue and native Studio snapshot. Keep V2 live actions disabled until the browser and connector acceptance checks pass. Preserve the verified Studio procedure, standing owner scope, and any action-time confirmations. For an interrupted V2 stage, read its durable status and reconcile the existing draft or receipt before considering any further action.
