"""Scheduling stages for the existing Maya production supervisor."""
from collections import Counter
from datetime import datetime, timedelta, timezone
from pathlib import Path
import re
import uuid
from zoneinfo import ZoneInfo

from maya_affiliate_status import ACCOUNT
from maya_batch_edit import lock, write_json
from maya_creative_policy import render_visible_text, verify_manifest, verify_preview

VEGAS = ZoneInfo("America/Los_Angeles")
HASH = re.compile(r"[0-9a-f]{64}")
NATIVE_ID = re.compile(r"[0-9]{8,24}")
MAX_AGE = timedelta(minutes=15)
IDENTITY = ("asset_id", "source_sha256", "approved_sha256", "drive_id", "draft_id")
COMPOSER = ("account", "filename", "caption", "offer_id", "variant", "anchor",
            "sound_title", "sound_artist", "ai_label", "commercial_label",
            "audience", "target_at", "ad_setting", "terms")
MANIFEST = (*IDENTITY, *COMPOSER, "path", "product_group", "angle", "hook",
            "reference", "sound_evidence", "disclosure_evidence", "rank",
            "queue_row", "approval_mode", "creative_policy", "creative_approval")
UNTIMED_PRIVATE_DRAFT = "UNTIMED_PRIVATE_DRAFT"
SCHEDULED_FOLDER = "1pRu-b7booavn_jCeLSmiwPsrIO7xGqoN"
APPROVED_FOLDER = "1NNuxBGpg0p250bT_KB5sMOn56T12miMc"


def require(condition, message):
    if not condition:
        raise ValueError(message)


def instant(value):
    stamp = datetime.fromisoformat(value.replace("Z", "+00:00"))
    require(stamp.tzinfo is not None, "Timestamp must include its UTC offset")
    return stamp


def slot(value):
    stamp = instant(value)
    local = stamp.astimezone(VEGAS)
    require(stamp.utcoffset() == local.utcoffset()
            and local.second == local.microsecond == 0,
            "Slot must be an exact Las Vegas minute with its actual UTC offset")
    return local.isoformat()


def fresh(value, at):
    return timedelta(0) <= at - instant(value) <= MAX_AGE


def same(left, right, fields):
    return all(key in left and key in right and left[key] == right[key] for key in fields)


def overlaps(left, right):
    return any(left.get(key) and left.get(key) == right.get(key) for key in IDENTITY)


def binding(rows):
    from maya_supervisor import json_hash
    return json_hash(rows)


def local_blocks(state):
    scope = state["scope"]["scheduling"]
    # Older production checkpoints stored an aggregate count here.
    blocked = list(scope.get("execution_v2", {}).get("native_receipts", []))
    for key in ("corrected_pilot", "recovery_attempt", "restored_pilot", "previous_pilot"):
        record = scope.get(key, {})
        if record:
            blocked.append({**record, "native_id": record.get("native_id") or record.get("id")
                            or record.get("submission_attempt", {}).get("native_id")})
    verified = scope.get("verified_receipts", [])
    for record in verified.values() if isinstance(verified, dict) else verified:
        if isinstance(record, dict):
            blocked.append(record)
    for record in scope.get("inventory", []):
        if record.get("native_receipt") or re.search(
                "scheduled|published|draft|reserv|fail|pending|quarantin",
                record.get("status", ""), flags=re.I):
            blocked.append(record)
    for record in state.get("records", {}).values():
        if record.get("native"):
            blocked.append({**record, "drive_id": record.get("drive", {}).get("id")})
    return blocked


def valid_candidate(row, at, private=False):
    required = set(MANIFEST) - {"draft_id", "target_at", "rank", "queue_row",
                                "creative_policy", "creative_approval"}
    if private:
        required -= {"approval_mode", "terms"}
    require(all(isinstance(row.get(key), str) and row[key].strip() for key in required),
            "Candidate is missing an exact manifest field")
    require(row["account"] == ACCOUNT and row["ai_label"] == "Creator labeled as AI-generated"
            and row["commercial_label"] == "Paid partnership"
            and (private or row["approval_mode"] in {"batch", "per_item"})
            and NATIVE_ID.fullmatch(row["offer_id"])
            and (not row.get("draft_id") or NATIVE_ID.fullmatch(row["draft_id"]))
            and all(HASH.fullmatch(row[key]) for key in ("approved_sha256", "source_sha256"))
            and type(row["queue_row"]) is int and row["queue_row"] >= 6
            and Path(row["path"]).is_absolute() and Path(row["path"]).name == row["filename"]
            and len(row["rank"]) == 4 and all(type(n) is int and n >= 0 for n in row["rank"]),
            "Candidate identity, required settings, or HQ ranking is invalid")
    approved = verify_manifest(row, at=at, private_draft=private)
    if private:
        hook = [line.strip() for line in row["hook"].replace("\n", " / ").split(" / ")]
        require(len(hook) == 2 and all(hook)
                and render_visible_text(approved["profile"], *hook) == approved["visible_text"][:2],
                "Private preparation requires the exact approved two-line hook")


def verify_private_preflight(manifest, event, at):
    evidence = event.get("variant_evidence", {})
    require(same(manifest, evidence, ("offer_id", "variant"))
            and evidence.get("purchasable") is True and evidence.get("in_stock") is True
            and (evidence.get("stock") is None or type(evidence["stock"]) is int and evidence["stock"] > 0)
            and isinstance(evidence.get("checked_at"), str) and fresh(evidence["checked_at"], at)
            and isinstance(evidence.get("evidence"), str) and bool(evidence["evidence"].strip()),
            "Fresh exact Shop variant and in-stock evidence required for private preparation")
    sound = event.get("sound_evidence", {})
    require(same(manifest, sound, ("sound_title", "sound_artist"))
            and sound.get("favorite") is True and sound.get("commercially_cleared") is True
            and isinstance(sound.get("evidence"), str) and sound["evidence"].strip()
            and isinstance(sound.get("checked_at"), str) and fresh(sound["checked_at"], at),
            "Fresh exact saved commercial Favorite evidence required for private preparation")


def create_plan(state, request, at):
    scope = state["scope"]["scheduling"]
    batches = scope.get("execution_v2", {}).get("batches", {})
    require(request["batch_id"] not in batches and request["batch_id"].strip(), "Batch already exists")
    require(not any(b["state"] == "running" for b in batches.values()),
            "Resume the existing scheduler batch before planning another")
    mode = request.get("mode", "TIMED_SCHEDULE")
    require(mode in {"TIMED_SCHEDULE", UNTIMED_PRIVATE_DRAFT}, "Unknown Maya planning mode")
    private = mode == UNTIMED_PRIVATE_DRAFT
    count = request["count"]
    require(type(count) is int and count > 0, "Requested count must be a positive integer")
    snapshot = request["snapshot"]
    require(snapshot["account"] == ACCOUNT and fresh(snapshot["checked_at"], at)
            and all(snapshot.get(key) is True for key in ("native_checked", "queue_checked", "inventory_checked")),
            "Fresh Studio, Master Posting Queue and Approved inventory readback required")
    if not private:
        require(type(snapshot["capacity"]) is int and snapshot["capacity"] >= 0, "Invalid verified capacity")
        hq = request["hq"]
        start, end = (datetime.fromisoformat(hq[key]).date() for key in ("first_day", "last_day"))
        require(start <= end and hq["source"].strip(), "Dated HQ policy required")
        maximum = hq["max_per_day"]
        require(type(maximum) is int and maximum > 0, "Invalid HQ daily cap")
        desired_groups = hq["mix"]
    daily = {}
    history = local_blocks(state)
    if "sheet_queue" in snapshot or "sheet_calendar" in snapshot:
        from maya_sheet_snapshot import blocking_records
        history.extend(blocking_records(snapshot["sheet_queue"], snapshot.get("sheet_calendar"), snapshot["records"]))
    revision_decisions = {}
    if private or "sheet_review" in snapshot:
        from maya_handoff import reconcile_revisions
        revision_decisions = reconcile_revisions(snapshot["sheet_queue"], snapshot["sheet_review"],
                                                snapshot["drive_inventory"], snapshot["records"])
    blocked = [*history, *snapshot["records"]]
    for batch in batches.values():
        for item in batch["items"]:
            if item["state"] != "planned":
                draft_only = item["state"] in {"draft_verified", "private_verified", "qc_hold"} and batch["state"] != "running"
                blocked.append({**item["manifest"], "draft_id": item.get("draft_id"),
                                "state": "private_draft" if draft_only else item["state"],
                                "occupies_slot": bool(item["manifest"].get("target_at")) and item["state"] != "failed"})
    occupied = {}
    for row in blocked:
        if not private and row.get("occupies_slot"):
            target = slot(row["target_at"])
            require(target not in occupied or not (row.get("draft_id") and occupied[target].get("draft_id"))
                    or row["draft_id"] == occupied[target]["draft_id"], "Conflicting draft reservations")
            prior = occupied.get(target)
            if prior is None or row.get("state") != "private_draft" and prior.get("state") == "private_draft":
                occupied[target] = row
            daily.setdefault(instant(target).date(), {})[target] = occupied[target]

    candidates = []
    holds = []
    for row in request["candidates"]:
        if row.get("eligible") is not True:
            holds.append({"asset_id": row.get("asset_id"), "reason": row.get("blocker", "Not eligible")})
            continue
        decision = revision_decisions.get(row.get("queue_row"), {})
        try:
            require(decision.get("status") in (None, "current_approved_revision", "current_queue_revision"),
                    f'Master Posting Queue revision hold: {decision.get("status")}')
            require(private or row.get("publishing_status") != "HOLD",
                    "Publishing HOLD blocks a timed scheduling candidate")
            valid_candidate(row, at, private)
            if private:
                from maya_handoff import inventory_entry
                media = inventory_entry(snapshot["drive_inventory"], (row["drive_id"], row["approved_sha256"]))
                require(media and APPROVED_FOLDER in (media.get("parent_ids") or [])
                        and media.get("title") == row["filename"], "Exact latest Approved Drive revision required")
                require(row.get("target_at") is None and row.get("calendar_row") is None,
                        "An untimed private draft cannot carry a posting slot")
            if "sheet_queue" in snapshot:
                from maya_sheet_snapshot import matches_media_row
                require(matches_media_row(snapshot["sheet_queue"], row),
                        "Candidate does not match its Master Posting Queue media row")
        except (ValueError, TypeError, KeyError) as error:
            holds.append({"asset_id": row.get("asset_id"), "reason": str(error)})
            continue
        conflicts = [record for record in blocked if overlaps(record, row)]
        existing = row.get("draft_id")
        matching = (existing and conflicts
                    and all(record.get("state") == "private_draft"
                            and same(record, row, (*IDENTITY, "target_at")) for record in conflicts))
        if conflicts and not matching:
            holds.append({"asset_id": row["asset_id"], "reason": "Reserved, used or quarantined identity"})
            continue
        if existing and not matching:
            holds.append({"asset_id": row["asset_id"], "reason": "Private draft identity not reconciled"})
            continue
        candidates.append(row)

    items = []
    known_posts = sorted({row.get("native_id") or row["post_id"] for row in blocked
                          if row.get("native_id") or row.get("post_id")})
    known_drafts = sorted({row["draft_id"] for row in blocked if row.get("draft_id")})
    if private:
        for selected in sorted(candidates, key=lambda row: (*(-n for n in row["rank"]), row["asset_id"])):
            if len(items) == count:
                break
            if any(overlaps(selected, item["manifest"]) for item in items):
                continue
            manifest = {key: selected.get(key) for key in MANIFEST}
            manifest.update(mode=UNTIMED_PRIVATE_DRAFT, target_at=None, calendar_row=None, publishing_status="HOLD")
            items.append({"manifest": manifest, "manifest_sha256": binding(manifest),
                          "draft_id": manifest["draft_id"], "state": "planned", "publishing_status": "HOLD"})
        return {"mode": mode, "requested": count, "shortfall": count - len(items), "items": items,
                "holds": holds, "existing_draft_ids": known_drafts, "known_post_ids": known_posts,
                "state": "running" if items else "shortfall"}
    targets = {slot(s["target_at"]): s for s in hq["slots"]}
    require(len(targets) == len(hq["slots"]), "Repeated HQ slot")
    limit = min(count, snapshot["capacity"])
    for target, spec in sorted(targets.items(), key=lambda pair: instant(pair[0])):
        if len(items) == limit:
            break
        when = instant(target)
        if not start <= when.date() <= end or when <= at:
            continue
        if spec.get("conditional") and snapshot.get("conditional_slots_verified") is not True:
            continue
        reservation = occupied.get(target)
        if reservation and reservation.get("state") != "private_draft":
            continue
        day = daily.setdefault(when.date(), {})
        if target not in day and len(day) >= maximum:
            holds.append({"target_at": target, "reason": "HQ daily cap reached"})
            continue
        usage = Counter(row.get("product_group") for row in day.values())
        before = max((time for time in day if instant(time) < when), key=instant, default=None)
        after = min((time for time in day if instant(time) > when), key=instant, default=None)
        adjacent = [day[time] for time in (before, after) if time]
        allowed_angles = spec.get("angles")
        available = [
            row for row in candidates
            if not any(overlaps(row, item["manifest"]) for item in items)
            and (not allowed_angles or row["angle"] in allowed_angles)
            and (not spec.get("groups") or row["product_group"] in spec["groups"])
            and (row.get("draft_id") == reservation.get("draft_id") and row.get("draft_id")
                 and slot(row["target_at"]) == target if reservation else not row.get("draft_id"))
        ]
        if not available:
            holds.append({"target_at": target, "reason": "No qualified asset for this slot"})
            continue

        def priority(row):
            return (sum(row["offer_id"] == other.get("offer_id") for other in adjacent),
                    usage[row["product_group"]] >= desired_groups.get(row["product_group"], 0),
                    sum(row["angle"] == other.get("angle") for other in adjacent),
                    sum(row["hook"] == other.get("hook") for other in day.values()),
                    sum((row["sound_title"], row["sound_artist"])
                        == (other.get("sound_title"), other.get("sound_artist")) for other in adjacent),
                    *(-metric for metric in row["rank"]), row["asset_id"])

        selected = min(available, key=priority)
        manifest = {key: selected.get(key) for key in MANIFEST}
        manifest.update(target_at=target, calendar_row=spec["calendar_row"], hq_source=hq["source"])
        require(type(manifest["calendar_row"]) is int and manifest["calendar_row"] >= 6,
                "Invalid existing calendar row")
        day[target] = manifest
        items.append({"manifest": manifest, "manifest_sha256": binding(manifest),
                      "draft_id": manifest["draft_id"], "state": "planned"})
    return {"requested": count, "shortfall": count - len(items), "items": items,
            "known_post_ids": known_posts,
            "holds": holds, "existing_draft_ids": known_drafts,
            "state": "running" if items else "shortfall"}


def draft_readback(item, event, at):
    expected = item["manifest"]
    observed = event["readback"]
    private = expected.get("mode") == UNTIMED_PRIVATE_DRAFT
    verify_preview(expected, observed.get("creative_preview"), draft_id=observed["draft_id"],
                   at=at, private_draft=private)
    fields = tuple(key for key in COMPOSER if key != "terms") if private else COMPOSER
    time_verified = (observed.get("untimed") is True if private else observed.get("time_picker_closed") is True)
    require(fresh(event["checked_at"], at) and same(expected, observed, fields)
            and time_verified
            and observed.get("timeline_saved") is True
            and observed.get("preview_caption") == expected["caption"]
            and observed.get("draft_private") is True
            and observed.get("draft_reopened") is True,
            "Private draft readback does not match the manifest")
    native_id = observed["draft_id"]
    require(NATIVE_ID.fullmatch(native_id)
            and item.get("draft_id") in (None, native_id), "Draft ID changed")
    return native_id


def approval_payload(batch):
    return [{**item["manifest"], "draft_id": item["draft_id"],
             "manifest_sha256": item["manifest_sha256"],
             "qc_sha256": binding(item["qc"])} for item in batch["items"]]


def queue_qc_matches(item, evidence, at):
    manifest = item["manifest"]
    return (evidence.get("status") in {"PASS", "CORRECTED"}
            and evidence.get("draft_id") == item["draft_id"]
            and evidence.get("drive_id") == manifest["drive_id"]
            and evidence.get("approved_sha256") == manifest["approved_sha256"]
            and evidence.get("qc_sha256") == binding(item["qc"])
            and fresh(evidence["checked_at"], at))


def sound_rotation_issue(batch):
    tracks = [(item["manifest"]["sound_title"].strip().casefold(),
               item["manifest"]["sound_artist"].strip().casefold()) for item in batch["items"]]
    if len(tracks) > 1 and len(set(tracks)) == 1:
        return "Batch has only one soundtrack; rotate saved cleared audio before approval"
    if any(left == right for left, right in zip(tracks, tracks[1:])):
        return "Adjacent drafts repeat the same soundtrack; rotate before approval"
    return None


def record_approval(batch, event, at):
    require(batch.get("mode") != UNTIMED_PRIVATE_DRAFT, "Untimed private drafts cannot enter publishing approval")
    require(batch["state"] == "running" and batch["shortfall"] == 0
            and all(item["state"] == "draft_verified" and item.get("qc", {}).get("decision") == "pass"
                    for item in batch["items"]),
            "Approval requires independent final QC PASS for all requested private drafts")
    issue = sound_rotation_issue(batch)
    require(issue is None, issue)
    observed = event.get("queue_qc", [])
    require(len(observed) == len(batch["items"])
            and all(queue_qc_matches(item, read, at) for item, read in zip(batch["items"], observed)),
            "Approval requires the same current QC pass in the Master Posting Queue")
    require(event["batch_sha256"] == binding(approval_payload(batch))
            and fresh(event["confirmed_at"], at) and instant(event["confirmed_at"]) >= max(
                instant(item["qc"]["checked_at"]) for item in batch["items"])
            and bool(event["evidence"].strip()), "Approval must bind the exact staged batch")
    batch["approval"] = event


def approve_item(batch, item, event, at):
    require(batch.get("mode") != UNTIMED_PRIVATE_DRAFT
            and item["manifest"].get("mode") != UNTIMED_PRIVATE_DRAFT
            and item["manifest"].get("publishing_status") != "HOLD",
            "Private or held drafts cannot be submitted")
    require(item.get("qc", {}).get("decision") == "pass", "Independent final QC PASS required")
    require(queue_qc_matches(item, event.get("queue_qc", {}), at),
            "Master Posting Queue QC hold, revision mismatch or missing readback")
    approval = batch.get("approval")
    require(approval and fresh(approval["confirmed_at"], at)
            and approval["batch_sha256"] == binding(approval_payload(batch)),
            "Exact batch approval required")
    require(fresh(event["checked_at"], at) and instant(event["checked_at"]) >= instant(approval["confirmed_at"])
            and draft_readback(item, event, at) == item["draft_id"]
            and event.get("slot_open") is True and event.get("duplicate_clear") is True
            and event.get("offer_active") is True and event.get("variant_purchasable") is True
            and event.get("approved_parent_and_hash_verified") is True
            and instant(item["manifest"]["target_at"]) > at,
            "Submission preflight failed")
    if item["manifest"]["approval_mode"] == "per_item":
        require(bool(event.get("action_confirmation_ref", "").strip()),
                "Record the required action-time confirmation for this item")


def next_action(batch):
    if batch["state"] != "running":
        result = {"action": batch["state"], "requested": batch["requested"],
                  "prepared": sum(bool(item.get("draft_checked_at")) for item in batch["items"]),
                  "reconciled": sum(item["state"] == "reconciled" for item in batch["items"])}
        if batch.get("mode") == UNTIMED_PRIVATE_DRAFT:
            result.update(publishing_status="HOLD", shortfall=batch["shortfall"])
        return result
    for i, item in enumerate(batch["items"]):
        if item["state"] in {"preparing", "submitting", "inventory_pending", "private_queue_pending"}:
            action = {"preparing": "recover_draft", "submitting": "observe_receipt",
                      "inventory_pending": "reconcile_inventory",
                      "private_queue_pending": "reserve_private_queue"}[item["state"]]
            return {"action": action, "item": i, "intent": item["intent"],
                    "manifest_sha256": item["manifest_sha256"],
                    "draft_id": item.get("draft_id"),
                    "manifest": ({**item["manifest"], "draft_id": item["draft_id"]}
                                 if action == "reserve_private_queue" else item["manifest"]),
                    "receipt": item.get("receipt"), "draft_readback": item.get("private_draft_readback")}
    for i, item in enumerate(batch["items"]):
        if item["state"] == "planned":
            return {"action": "begin_prepare", "item": i, "manifest": item["manifest"],
                    "manifest_sha256": item["manifest_sha256"]}
    if batch.get("mode") == UNTIMED_PRIVATE_DRAFT:
        return {"action": "private_preparation_complete", "requested": batch["requested"],
                "prepared": len(batch["items"]), "publishing_status": "HOLD"}
    if not batch.get("approval"):
        if batch["shortfall"]:
            return {"action": "shortfall", "prepared": len(batch["items"]), "requested": batch["requested"]}
        for i, item in enumerate(batch["items"]):
            if item.get("qc", {}).get("decision") != "pass":
                return {"action": "final_qc", "item": i, "manifest": item["manifest"],
                        "manifest_sha256": item["manifest_sha256"], "draft_id": item["draft_id"],
                        "prior_review": item.get("qc")}
        issue = sound_rotation_issue(batch)
        if issue:
            return {"action": "sound_rotation_hold", "reason": issue}
        payload = approval_payload(batch)
        return {"action": "request_approval", "batch_sha256": binding(payload), "items": payload,
                "reviews": [item["qc"] for item in batch["items"]]}
    for i, item in enumerate(batch["items"]):
        if item["state"] == "draft_verified":
            return {"action": "begin_submit", "item": i, "manifest": item["manifest"],
                    "draft_id": item["draft_id"], "qc": item["qc"], "qc_sha256": binding(item["qc"])}
    return {"action": "complete"}


def begin(batch, event, at):
    require(event["action"] in {"begin_prepare", "begin_submit"}, "No irreversible action authorized")
    action = next_action(batch)
    require(event["action"] == action["action"] and event["item"] == action.get("item"),
            "Stage or sequence no longer matches the batch")
    item = batch["items"][event["item"]]
    manifest = item["manifest"]
    require(binding(manifest) == item["manifest_sha256"], "Checkpointed post manifest changed")
    preparing = action["action"] == "begin_prepare"
    private = batch.get("mode") == UNTIMED_PRIVATE_DRAFT
    require(not private or preparing and manifest.get("mode") == UNTIMED_PRIVATE_DRAFT,
            "Untimed private drafts cannot be submitted")
    verify_manifest(manifest, verify_file=True, at=at, private_draft=private)
    if preparing:
        if private:
            verify_private_preflight(manifest, event, at)
        else:
            require(instant(manifest["target_at"]) > at and event.get("slot_open") is True,
                    "Timed preparation requires a future open slot")
        require(event["manifest_sha256"] == item["manifest_sha256"]
                and fresh(event["checked_at"], at) and event.get("duplicate_clear") is True
                and event.get("approved_parent_and_hash_verified") is True
                and event.get("offer_active") is True and event.get("variant_purchasable") is True,
                "Preparation requires fresh duplicate, Approved media and eligible variant checks")
        item["state"] = "preparing"
    else:
        approve_item(batch, item, event, at)
        require(all(NATIVE_ID.fullmatch(value) for value in event["visible_post_ids"]),
                "Pre-submit native ID inventory required")
        item["preexisting_post_ids"] = event["visible_post_ids"]
        item["state"] = "submitting"
    item["intent"] = uuid.uuid4().hex
    item["intent_at"] = at.isoformat()
    return {"item": event["item"], "action": ("reopen_draft" if item.get("draft_id") else "prepare_draft")
            if preparing else "submit_once", "intent": item["intent"],
            "manifest_sha256": item["manifest_sha256"], "manifest": manifest,
            "draft_id": item.get("draft_id"), "qc": item.get("qc"),
            "variant_evidence": event.get("variant_evidence")}


def acknowledge(state, batch, event, at):
    index = event["item"]
    require(type(index) is int and 0 <= index < len(batch["items"]), "Invalid item index")
    item = batch["items"][index]
    manifest = item["manifest"]
    require(batch["state"] == "running" and item.get("intent") == event["intent"]
            and event["intent"], "Event does not match the active external intent")
    require(fresh(event["checked_at"], at) and instant(event["checked_at"]) >= instant(item["intent_at"]),
            "Observation must follow the checkpointed intent")
    kind = event["kind"]
    scope = state["scope"]["scheduling"]
    if "manifest_sha256" in event:
        require(event["manifest_sha256"] == item["manifest_sha256"], "Observation manifest changed")
    if kind == "qc" and item["state"] == "draft_verified":
        from maya_media_qc import record
        record(batch, event, at)
    elif kind == "draft" and item["state"] in {"preparing", "draft_verified"}:
        require(item["state"] == "preparing" or not item.get("prepared_by"),
                "Existing verified draft provenance already recorded")
        draft_id = draft_readback(item, event, at)
        duplicates = any(other is not item and other.get("draft_id") == draft_id
                         for other_batch in scope["execution_v2"]["batches"].values()
                         for other in other_batch["items"]
                         if not (other_batch["state"] != "running" and overlaps(other["manifest"], manifest)))
        require(not duplicates and not any(row.get("draft_id") == draft_id and not overlaps(row, manifest)
                                           for row in local_blocks(state)), "Draft belongs to another asset")
        require(draft_id not in batch["existing_draft_ids"] or manifest["draft_id"] == draft_id,
                "New draft resolved to an existing unrelated draft ID")
        require(bool(event.get("prepared_by", "").strip()), "Draft preparation identity required")
        private = batch.get("mode") == UNTIMED_PRIVATE_DRAFT
        item.update(draft_id=draft_id, state="private_queue_pending" if private else "draft_verified",
                    draft_checked_at=event["checked_at"], prepared_by=event["prepared_by"])
        if private:
            item["private_draft_readback"] = event["readback"]
        if batch["shortfall"] and all(row["state"] == "draft_verified" for row in batch["items"]):
            batch["state"] = "shortfall"
    elif kind == "private_reserved" and item["state"] == "private_queue_pending":
        observed = event["readback"]
        require(observed.get("draft_id") == item["draft_id"] and observed.get("publishing_status") == "HOLD"
                and same(manifest, observed, ("queue_row", "drive_id", "approved_sha256", "filename",
                                               "caption", "offer_id", "target_at", "calendar_row"))
                and observed.get("drive_parent") == APPROVED_FOLDER,
                "Exact untimed queue reservation and publishing HOLD were not verified")
        item.update(state="private_verified", private_queue_readback=observed)
        if all(row["state"] == "private_verified" for row in batch["items"]):
            batch["state"] = "private_preparation_complete"
    elif kind == "receipt" and item["state"] == "submitting":
        require(same(manifest, event, ("account", "caption"))
                and (event.get("target_at") == manifest["target_at"]
                     or event["native_state"] == "failed" and not event.get("target_at"))
                and NATIVE_ID.fullmatch(event["post_id"]) and event.get("refreshed") is True
                and event.get("first_post_id") == event["post_id"],
                "Receipt must match the exact caption, time and ID across refresh")
        require(not any(row.get("post_id", row.get("native_id")) == event["post_id"]
                        for row in local_blocks(state))
                and event["post_id"] not in item["preexisting_post_ids"]
                and event["post_id"] not in batch["known_post_ids"], "Native post ID already recorded")
        if event["native_state"] == "failed":
            item.update(state="failed", receipt=event)
            batch["state"] = "stopped_on_failure"
        elif event["native_state"] in {"scheduled", "published"}:
            if event["native_state"] == "scheduled":
                require(instant(manifest["target_at"]) > instant(event["checked_at"]),
                        "Scheduled receipt time already elapsed")
            item.update(state="inventory_pending", receipt=event)
        else:
            raise ValueError("Processing or ambiguous response is read-only recovery")
        scope["execution_v2"].setdefault("native_receipts", []).append({
            **{key: manifest[key] for key in (*IDENTITY, "target_at", "caption")},
            "draft_id": item["draft_id"], "native_id": event["post_id"],
            "state": event["native_state"], "checked_at": event["checked_at"],
            "occupies_slot": event["native_state"] in {"scheduled", "published"},
            "offer_id": manifest["offer_id"], "product_group": manifest["product_group"],
            "angle": manifest["angle"], "hook": manifest["hook"],
        })
    elif kind == "reconciled" and item["state"] == "inventory_pending":
        require(same(reconciliation(item)["expected"], event["readback"],
                     reconciliation(item)["expected"].keys()), "Queue/calendar/Drive readback mismatch")
        item["state"] = "reconciled"
        if all(row["state"] == "reconciled" for row in batch["items"]):
            batch["state"] = "complete"
    else:
        raise ValueError("Observation is out of order")


def reconciliation(item):
    m = item["manifest"]
    return {"expected": {
        **{key: m[key] for key in ("drive_id", "approved_sha256", "filename", "caption",
                                   "target_at", "queue_row", "calendar_row", "offer_id")},
        "post_id": item["receipt"]["post_id"], "draft_id": item["draft_id"],
        "queue_status": item["receipt"]["native_state"], "calendar_status": item["receipt"]["native_state"],
        "drive_parent": SCHEDULED_FOLDER,
    }, "from_parent": APPROVED_FOLDER}


def run(root, command, batch_id=None, event=None, *, at=None):
    from maya_supervisor import read_json
    at = at or datetime.now(timezone.utc)
    path = root / "queue.json"
    require(path.is_file(), "Existing Maya production queue required")
    if command == "plan":
        return create_plan(read_json(path), event, at)
    if command == "reconcile-handoff":
        from maya_handoff import reconcile_revisions
        return reconcile_revisions(event["sheet_queue"], event["sheet_review"],
                                   event["drive_inventory"], event.get("records", []))
    with lock(root / "supervisor.lock"):
        state = read_json(path)
        require(state["schema"] == 1, "Unsupported Maya production queue")
        scope = state["scope"]["scheduling"]
        batches = scope.setdefault("execution_v2", {"batches": {}})["batches"]
        if command == "reserve":
            require(event["batch_id"] == batch_id, "Batch ID mismatch")
            result = create_plan(state, event, at)
            batches[batch_id] = result
        else:
            batch = batches[batch_id]
            if command == "status":
                return {"batch": batch, "next": next_action(batch)}
            if command == "reconciliation":
                item = batch["items"][event["item"]]
                require(item["state"] == "inventory_pending", "No settled receipt awaiting reconciliation")
                return reconciliation(item)
            if command == "begin":
                result = begin(batch, event, at)
            elif command == "qc":
                from maya_media_qc import record
                record(batch, event, at)
                result = next_action(batch)
            elif command == "approve":
                record_approval(batch, event, at)
                result = next_action(batch)
            elif command == "observe":
                acknowledge(state, batch, event, at)
                result = next_action(batch)
            else:
                raise ValueError("Unknown scheduling command")
        write_json(path, state)
        return result


def main(args):
    import argparse
    import json
    from maya_supervisor import read_json

    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--workspace", required=True, type=Path)
    parser.add_argument("command", choices=("plan", "reserve", "status", "begin",
                                            "approve", "qc", "observe", "reconciliation", "reconcile-handoff"))
    parser.add_argument("batch_id", nargs="?")
    parser.add_argument("--event", type=Path, help="Private JSON input for this stage")
    options = parser.parse_args(args)
    result = run(options.workspace, options.command, options.batch_id,
                 read_json(options.event) if options.event else None)
    print(json.dumps(result, ensure_ascii=False, indent=2))
    return 0
