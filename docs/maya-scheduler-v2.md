# Maya Scheduler V2

Apply the [creative integrity contract](maya-creative-integrity.md) to every new manifest and upload. Exact native creative proof is also required before final submission.

The scheduler is a subcommand of the existing production supervisor. Its batch state lives in `scope.scheduling.execution_v2` in the existing private `queue.json`. It uses the existing supervisor lock and durable JSON writer. Rendering, generation, creative approval, and the established Approved Drive folder remain upstream.

## Evidence

Historical Studio sessions demonstrated private draft reopening, keyboard time entry, settled scheduled receipts and consolidated confirmation. Other attempts reached Studio and failed with a generic error. The cause of those failures remains unverified.

## Run the offline checks

From the directory containing `bin` and `tests` in the local production workspace:

```sh
PYTHONDONTWRITEBYTECODE=1 python3 -m unittest discover -s tests -v
node --test tests/*.js
python3 bin/maya_supervisor.py schedule --help
```

In the GitHub checkout, replace `bin` with `scripts`. Use Python 3.11 or later, Node, and the existing FFmpeg Full installation. The technical QC test decodes a disposable portrait MP4 and rejects a corrupted export. The tests use disposable queues, fake media and mock browser/connector responses. In the integration run, the authorized Sheets and Drive connectors confirmed the exact draft reservation, Approved parent and SHA-256 read-only. No submission, retry, draft write, calendar change, Drive move or spending occurred.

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
| `final_qc` | Record the independent review with `qc`. Bind it to the reopened draft, immutable manifest and Approved hash. The supervisor decodes the actual export through the end with FFmpeg and requires evidence of the exact two-line hook, approved serif or outlined profile, full independent visual playback and clean motion, complete caption, fitting audible Favorite and music rotation, exact garment/offer/variant, native labels, HQ slot and rotation, and no duplicates or near-duplicates. A HOLD or missing evidence blocks approval. A corrected revision must pass the same checks. Whole-batch approval also requires soundtrack variety, including different tracks on adjacent drafts. Sync the bound review to the existing Independent QC cells through the Google connector and read it back. |
| `request_approval` | Present the exact ordered batch once where supported. Record the actual confirmation reference, time and `batch_sha256` with `approve`, together with the fresh `queue_qc` readbacks in batch order. Scope approval to the displayed terms and listed drafts. Use `per_item` when the host requires item-specific action-time acceptance. |
| `begin_submit` | Reopen the exact draft and recheck Approved hash, duplicate and slot clearance, current offer, caption, product, timeline, labels and timezone. Supply the newly observed draft readback, exact `queue_qc` readback, visible native post IDs and required item confirmation. The gate rejects a changed QC disposition, manifest or media even after approval. Consume the newly returned `submit_once` intent once through the authorized browser. |
| `observe_receipt` | The submit token is already checkpointed. Inspect the exact Posts row, refresh, and confirm the same native ID, caption and slot, or record a definite Failed state for the same native ID. Submit the `receipt` observation. Processing, missing IDs and ambiguous results remain read-only recovery. Definite failure stops the batch and keeps the file in Approved. |
| `reconcile_inventory` | Read the exact row/file plan from `reconciliation` using the item index. Apply it through the existing Sheets and Drive connectors. Write and verify the receipt in the same queue and calendar rows, then update the existing file’s parents and verify original Drive ID, hash and destination. Return a `reconciled` observation with the full readback. On partial failure, repeat reconciliation with the same receipt. |
| `complete` | All requested items have settled and their inventory and both Sheet rows were read back. |

Use `begin`, `qc`, `approve`, `observe` and `reconciliation` with `--event FILE`, exactly as `status` directs. Item indexes are zero-based. The fixture definitions in `tests/test_schedule.py` provide the event schemas and a full end-to-end offline example. Never replay a mutation token from terminal output or a prior tool call. On interruption query `status` and follow its recovery action. If an external actor is scheduling, wait for that actor to finish before reserving a batch.

## Live host bindings

- `maya_studio_native.js` binds the authorized Chrome accessibility interface. Launch it in a dedicated user-authorized Work browser surface. Use `mayaNativeTabHost` for a native CUA tab or `mayaChromeWorkHost` for a dedicated regular Chrome tab. The Chrome binding checks the active URL and re-identifies the accessibility control before clicking. The same module binds the exact Showcase picker, separate Shop variant evidence, Favorites, disclosures, committed date/time and native Posts receipt parsing. Default to `writeEnabled: false`. For read-only acceptance, call `inspectDraft(manifest)`. It opens the existing draft by ID, observes the composer and timeline, and exits the sound panel with Cancel. The returned `missing` list names native fields the interface did not prove. Asset bytes, unpublished fields and missing IDs are never inferred from a caption or product label.
- `maya_live_workspace.js` runs with the host's authorized Google Drive connector tool object. The default mode permits `inspectDraft(manifest)` only. It verifies the exact existing Sheet rows, draft ID, status and Drive SHA-256. The write paths provide `reserveDraft`, `recordQC`, and `reconcile`. They re-read exact row identities, validate writable cells and safe reservation/receipt state, update only targeted cells, and verify both tabs before changing file parents. A lost reply is resolved from the recorded receipt and current Google readback before another mutation. Sheets and Drive have no connector-level compare-and-swap, so serialize production writers across the host and stop on any mismatch.
- `maya_studio.js` consumes newly issued supervisor intents. A final click requires the QC-bound draft and real host action-time confirmation. Keep writes disabled until separately authorized live acceptance. No unattended trigger is installed.

## Acceptance record

Independent QC completed before the browser check. The implementation pass opened only one existing private draft in read-only Chrome. It confirmed the signed-in account, exact filename, caption and preview text, anchor label, selected local date and time, Everyone, both disclosures, displayed terms and the saved timeline title. The Favorite listed the corresponding artist. The accessible composer did not expose the attached offer ID or separately tie the timeline clip to that artist. The Approved file decoded through the end at 720 × 1280 and matched the exact Drive checksum. In production, the exact queue and calendar reservations still matched and the QC status remained HOLD for a legacy one-line hook. These are read-only checks. They establish neither a QC PASS nor a settled live submission.

The existing installed scheduler skill now requires independent QC and keeps V2 in read-only verification. The draft pull request stays draft until a later, separately authorized acceptance can prove the remaining native fields on a QC-cleared draft and verify one settled Studio ID and the final readback in both Sheet tabs and Drive. Existing drafts remain private.

## Untimed private preparation

This is an explicit `UNTIMED_PRIVATE_DRAFT` mode in the existing supervisor. The timed path remains the default. The new path ends with a private draft and publishing HOLD. It does not create a calendar entry, request publishing approval, or emit a submission intent.

- For an authorized private-only Auto-Edit delivery, set `delivery_mode` to `UNTIMED_PRIVATE_DRAFT`. The producer requires the pinned policy and immutable final creative QC on the full export. After exact Approved Drive readback it emits a `queue_handoff` with the source hash, exact Drive ID and export SHA-256, approved caption and hook, policy and creative evidence. Publishing status is HOLD. Final publication-disclosure clearance can remain unresolved at this stage. The existing publication path still requires it.
- Use `schedule reconcile-handoff --event SNAPSHOT.json` to compare the exact source Drive ID and SHA-256, successor review ID and SHA-256, current Posting Queue row, Auto-Edit Review row and Drive metadata. It reports pending exact revisions, review-folder-only files, stale or ambiguous provenance, booked predecessors and scheduled-in-Approved exceptions. A successor becomes selectable only after the exact unclaimed queue row and Approved inventory agree on the reviewed media. The connector's `reconcileRevision` defaults to preview. It may update an unclaimed row only in an authorized write session after fresh duplicate checks. It preserves the previous identity in the row evidence and verifies readback. A posted, pending, failed or reserved source is preserved. No folder move or reservation transfer is implied.
- For a private-only `plan` or `reserve`, supply `mode`, the exact batch count, fresh Studio observations, `sheet_queue` values beginning at row 5, `sheet_review` values beginning at row 1, and `drive_inventory` keyed by Drive file ID. Neither HQ slot rules nor publishing capacity are required. The candidate must match the latest queue media identity, approved two-line hook, policy and Approved bytes. At `begin_prepare`, provide fresh exact offer/variant and in-stock evidence and exact saved commercial Favorite evidence. Studio readback must confirm the untimed setting, private draft ID, exact caption, product, track, native commercial and AI labels and complete creative readback.
- After the saved draft is verified, the supervisor returns `reserve_private_queue` with the exact native draft ID, manifest, and readback. Record only the queue reservation using the existing connector. Pass a `private_reserved` observation with that readback, including publishing HOLD and no time or calendar row. If Sheets is interrupted, retry only this reservation readback, using the same draft. The batch remains locked on that item until the queue confirms it. A separate timed run requires a new confirmed future slot and every existing publication gate.

### Read-only handoff verification

Three existing assets were checked through exact Sheet and Drive readback. A newer approved review export retained its predecessor reservation, a scheduled MP4 still in Approved was excluded, and a reviewed exact sold-out variant remained held. Additional reviewed revisions were linked without changing any queue rows or reservations. The positive private path used simulated native and queue responses. Live writes remain disabled pending acceptance.
### Deliver an existing reviewed export

Use the existing Google workspace binding's `deliverReviewed` for an exact, explicitly authorized Review-to-Approved copy. It defaults to a read-only preview. Supply the `queue_row`, `review_row`, `review_id`, `review_sha256`, `predecessor_id`, and `predecessor_sha256` from the verified Review and Posting Queue records. Bind the shared `maya_review_schema.json`, the pinned creative policy and verifier, and the existing workspace journal via `maya_review_journal.py --workspace WORKSPACE`. The shared schema maps `Creative ready · Publishing HOLD`, `Serif v3`, and `Outlined v3` to the existing statuses and hook IDs. Unknown values hold the handoff.

The binding verifies the Review parent, filename, SHA-256, pinned QC evidence, exact caption and visible text. Bind `verifyRawVideo(filename)` to a read-only byte hash of the exact original MP4 in the authorized source folder. The source MP4, caption sidecar and reviewed export have distinct hashes. The source claim must be a dedicated `Raw filename.mp4 SHA-256 …` record. Delivery copies the existing reviewed file into Approved with the same name and verifies the new Drive ID, filename, SHA-256 and Approved parent. It updates only the matched Queue row and records both the Review and predecessor identities in the handoff evidence in column W. Pass `includeHandoff: true` on preview of a completed delivery to retrieve that validated `queue_handoff` for Scheduler V2 candidate construction. The row is selectable only for untimed preparation while the separate Publishing HOLD remains. The approved affiliate disclosure treatment remains required for publication, and the rejected `Ad · I may earn a commission` overlay still blocks delivery.

For an exact completed receipt affected by the earlier caption-as-source defect, authorize `{preview: false, repairSource: true}`. This requires the original bytes, the exact prior caption hash, and the existing delivery checkpoint. It updates the source SHA-256, source-derived asset ID and creative QC binding, then verifies that only the queue evidence note changed and updates the matching journal entry. Use the same operation if the remote reply was interrupted. It preserves the approved bytes, predecessor history and queue status.

Run one delivery writer at a time. The journal records the copy and queue-write intents before either call. A restart checks Approved for the exact copy and reads the queue before advancing. If a copy call returned ambiguously and no matching file is visible, hold and investigate the original call. Any duplicate copy, changed predecessor, reservation, scheduled or published item, or unresolved failure stops the handoff. An already-completed row is verified by readback. The Review and predecessor files remain in place. This copy path uses no Studio controls, and later native preparation still requires current Shop variant, stock, Favorite, and disclosure readbacks.

### Scoped live acceptance for one untimed private draft

Use an isolated, authenticated Studio tab in the authorized host. Bind `mayaStudioNative` with `privateWrite` and `mayaLiveWorkspace` with `privateReservation`, each set to the same exact planned manifest's account, queue row, Drive ID and SHA-256. Leave both general-write switches off. These scoped adapters cannot set a posting slot, submit a post, update publication QC, move footage, or delete anything.

Resolve the production workspace explicitly and use its existing `supervisor.lock`. The authorized Mac account must be able to take and release an exclusive nonblocking lock on the same file. Confirm that a second process is refused while that lock is held. If another writer is active, wait for its checkpoint and release. If the host cannot reach the canonical workspace, use the shared authorized Mac host for the supervisor. An inaccessible lock does not authorize broadening permissions or adding a second lock.

```js
const scope = {account: manifest.account, queue_row: manifest.queue_row,
    drive_id: manifest.drive_id, approved_sha256: manifest.approved_sha256};
const native = mayaStudioNative(host.surface, {navigate: host.navigate, privateWrite: scope});
const helpers = mayaCreativeGuard();
const playback = mayaNativeCreativeReadback(host.surface, {
    hash: helpers.hash,
    inspectRendered: reviewRealNativeFrames,
});
const integrity = mayaCreativeGuard({verifyFile: sha256OfLocalFile, readCreative: playback.readCreative});
const queue = mayaLiveWorkspace(googleTools, {privateReservation: scope, integrity});
const studio = mayaStudio(host.surface, native, integrity, {
    privateQueue: queue, observePlayback: playback.capture,
});
await studio.preflightPrivate(manifest, existingDraftPlaybackProbe);
```

The probe starts on a known existing private draft open in that tab. Supply its exact `{draft_id, filename}`. Preflight verifies the signed-in account and scoped native controls, records the actual preview timer advancing through the clip and closing at its end, reads the native timeline without saving, and verifies the exact queue write route. The queue probe matches the current status and replaces it with the identical value in the one cell it can later reserve, then reads the row back. It also verifies the current Approved file and Publishing HOLD. The last preflight check rehashes the actual, authorized local MP4. The existing supervisor holds a read-only `plan` until these checks pass on the same manifest.

If Studio and Google run in separate tool sessions, use `studio.startPrivatePreflight(manifest, existingDraftPlaybackProbe)` in the persistent Studio session. It verifies the native surface, playback and exact local file, then returns a fresh challenge and manifest digest. In the authorized Google session run `queue.preflightPrivateReservation(manifest, {challenge})` with the same manifest. Return its actual tool result to `studio.completePrivatePreflight(receipt)` in the same persistent Studio session that issued the challenge. The receipt must match the challenge, full manifest digest, row, Approved file identity and hash, and expiry. The challenge is consumed at completion. Use the genuine connector response and keep the original tool evidence. A resumed session must start a new preflight.

`reviewRealNativeFrames` must inspect the captured images and actual timeline against the verified local MP4. Return the observed hook text, text-layer count, footage match, matching draft ID, number of captures reviewed, `timeline_inspected: true`, and evidence of the comparison. The player binds that review to the native timer and policy digest. Run it on the composer and on the reopened draft. The renderer must never substitute expected values for observed frames. The Studio adapter can retain exact selected-offer and Favorite evidence across the single save and its uniquely matched draft ID when the saved interface exposes only the persisted chip or track title. In a new host without that evidence, require direct native identity readback and hold on missing fields.

After the probes and fresh duplicate, exact SKU stock and Favorite checks, obtain one `begin_prepare` intent from the supervisor. Use `studio.prepare(intent)` once. Pass the resulting genuine native readback to `observe` with kind `draft`. The next stage is `reserve_private_queue`. Use its exact manifest, including the new native ID, and the same readback with `queue.reserveDraft`. Verify with `queue.inspectDraft`, then record the `private_reserved` observation. A lost save response requires read-only recovery. Never reopen a previously consumed upload intent. A lost Sheets response requires the same native ID and same row to be read back before another write. Keep Publishing HOLD and leave every calendar row untouched.
