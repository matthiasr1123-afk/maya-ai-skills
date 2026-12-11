#!/usr/bin/env python3
"""Resume the private Maya production queue with existing FFmpeg Full."""
import argparse
from collections import Counter
from datetime import datetime, timezone
import hashlib
import json
from pathlib import Path
import re
import subprocess
import sys
import uuid
from urllib.parse import urlsplit

from maya_affiliate_status import ACCOUNT, eligible_status
from maya_creative_policy import (digest as creative_digest, export_content, policy_pin,
                                  require_policy, verify_manifest)

from maya_batch_edit import (SCREEN_VERSION, edit_spec, lock, render, screen,
                             sha256, write_json)

ERRORS = (KeyError, ValueError, OSError, TypeError, subprocess.SubprocessError)
ASSET_ID = re.compile(r"[a-zA-Z0-9][a-zA-Z0-9_-]{0,127}\Z")
HASH = re.compile(r"[0-9a-f]{64}\Z")
GEMINI = re.compile(r"https://gemini\.google\.com/(?:u/\d+/)?app/([0-9a-f]+)\Z")
RECORD_FIELDS = {
    "asset_id", "creative_record", "batch_id", "conversation_url", "conversation_aliases",
    "source_sha256", "source", "legacy", "prior_note", "reference", "image", "gemini",
    "affiliate", "product", "edit", "source_review", "final_review", "disposition", "drive",
    "historic_export", "drive_attempt", "publishing", "authorization", "native",
    "creative_policy", "affiliate_disclosure_treatment", "delivery_mode",
}
CREATIVE_QA_VERSION = 1
VISUAL_CHECKS = ("movement", "anatomy", "framing", "face_framing", "garment_integrity")
TERMINAL = {"held", "rejected", "browser_resolved", "verified_upload", "publish_eligible",
            "scheduled_verified", "private_delivery_verified"}


def now():
    return datetime.now(timezone.utc)


def json_hash(value):
    encoded = json.dumps(value, sort_keys=True, separators=(",", ":"), allow_nan=False)
    return hashlib.sha256(encoded.encode()).hexdigest()


def values(record, *keys):
    return all(isinstance(record.get(key), str) and record[key].strip() for key in keys)


def timestamp(value):
    when = datetime.fromisoformat(value.replace("Z", "+00:00"))
    if when.tzinfo is None or when > now():
        raise ValueError("Evidence needs a valid observation timestamp with timezone")
    return when


def accepted(review, digest, binding, *, final=False):
    checks = dict(review.get("checks", {}))
    checks.setdefault("face_framing", checks.get("faceless"))
    required = (*VISUAL_CHECKS, "edit") if final else VISUAL_CHECKS
    return (review.get("decision") == "pass" and review.get("sha256") == digest
            and review.get("binding") == binding and review.get("full_playback") is True
            and values(review, "reviewer", "checked_at", "evidence")
            and all(checks.get(check) is True for check in required)
            and timestamp(review["checked_at"]))


def generation_lineage(record):
    reference = record.get("reference", {})
    image = record.get("image", {})
    gemini = record.get("gemini", {})
    edit = record.get("edit", {})
    if not (values(record, "creative_record", "batch_id")
            and values(reference, "name", "id", "variant", "evidence")
            and reference.get("approved") is True):
        return "generation_reference_gate", "Before new generation, bind the approved reference and exact variant to the creative record."
    if not values(edit, "format", "evidence", "brief_revision", "hook", "hook_subtitle", "caption"):
        return "edit_spec_gate", "Record the winning hook treatment, two lines, individual caption and creative brief revision."
    if not (values(image, "id", "sha256", "checked_at", "evidence")
            and HASH.fullmatch(image["sha256"]) and image.get("approved") is True
            and image.get("input_reference_id") == reference["id"]):
        return "image_gate", "Record inspected generated image, hash and evidence that the exact reference was used."
    timestamp(image["checked_at"])
    if image.get("path") and sha256(Path(image["path"]).expanduser()) != image["sha256"]:
        raise ValueError("Generated image bytes no longer match recorded lineage")
    if not (values(gemini, "prompt", "attached_image_sha256", "evidence")
            and gemini["attached_image_sha256"] == image["sha256"]
            and GEMINI.fullmatch(record.get("conversation_url", ""))):
        return "gemini_gate", "Tie the exact image and prompt to the observed Gemini conversation."
    return None


def offer_ready(offer, variant, at):
    if not values(offer, "product_id", "listing_url", "variant"):
        return False
    product_id = offer["product_id"]
    link = urlsplit(offer["listing_url"])
    host = link.hostname or ""
    return (re.fullmatch(r"\d+", product_id)
            and link.scheme == "https"
            and any(host == domain or host.endswith("." + domain)
                    for domain in ("tiktok.com", "tiktokshop.com"))
            and re.search(rf"(?<!\d){product_id}(?!\d)", link.path + "?" + link.query)
            and offer["variant"] == variant and offer.get("availability") == "IN_STOCK"
            and eligible_status(offer, product_id, at) == "ELIGIBLE")


def set_stage(item, status, next_action, **fields):
    item.update(status=status, next_action=next_action, **fields)


def verify_drive(receipt, folder_id, final, path):
    if not (folder_id and values(receipt, "id", "title", "checked_at", "evidence")
            and receipt.get("parent_ids") == [folder_id] and receipt.get("mime_type") == "video/mp4"
            and receipt.get("trashed") is not True
            and receipt.get("sha256_checksum") == final and receipt["title"] == path.name
            and str(receipt.get("size")) == str(path.stat().st_size)):
        raise ValueError("Drive readback must match Approved parent, filename, bytes and SHA-256")
    timestamp(receipt["checked_at"])


def identified_product(record, *, exact=False):
    for field in ("reference", "product"):
        candidate = record.get(field, {})
        if (values(candidate, "name", "variant", "evidence")
                and (not exact or values(candidate, "affiliate_product_id", "affiliate_match_evidence"))):
            return candidate
    return None


def publish(item, record, digest, final, drive):
    offer = record.get("affiliate", {})
    details = record.get("publishing", {})
    auth = record.get("authorization", {})
    product = identified_product(record, exact=True)
    if not product or product["affiliate_product_id"] != offer.get("product_id"):
        return set_stage(item, "verified_upload", "Verify the exact garment-to-listing match before scheduling.")
    native = record.get("native", {})
    observed = timestamp(native["checked_at"]) if native.get("checked_at") else now()
    if not offer_ready(offer, product["variant"], observed):
        return set_stage(item, "verified_upload", "Verify the exact active affiliate offer for this variant.")
    if not (values(details, "caption", "sound_id", "sound_evidence", "target_at",
                   "disclosure_evidence", "native_reconciliation")
            and details.get("commercial_sound_cleared") is True
            and details.get("ai_disclosure") is True and details.get("affiliate_disclosure") is True
            and details.get("account") == ACCOUNT):
        return set_stage(item, "verified_upload", "Record caption, target time, commercial sound, both disclosures and native duplicate reconciliation.")
    approved = item["drive_handoff"]
    verify_manifest({**approved, "caption": details["caption"]}, verify_file=True)
    target_at = datetime.fromisoformat(details["target_at"].replace("Z", "+00:00"))
    if target_at.tzinfo is None:
        raise ValueError("Publishing target needs an explicit timezone")
    payload = {"asset_id": record["asset_id"], "source_sha256": digest,
               "final_sha256": final, "approved_sha256": final, "drive_id": drive["id"],
               "filename": approved["filename"], "path": approved["path"], "exact_offer": offer,
               "product_reference": product,
               "review_binding": item["final_review_binding"], "creative_policy": approved["creative_policy"],
               "creative_approval": approved["creative_approval"], **{key: details[key] for key in (
                   "account", "caption", "sound_id", "target_at", "ai_disclosure",
                   "affiliate_disclosure", "native_reconciliation", "sound_evidence", "disclosure_evidence")}}
    handoff = json_hash(payload)
    item["publishing_handoff"] = {**payload, "handoff_sha256": handoff}
    if not (auth.get("handoff_sha256") == handoff and values(auth, "evidence", "checked_at")):
        return set_stage(item, "verified_upload", "Obtain existing exact-post authorization for this handoff SHA-256.")
    authorized = timestamp(auth["checked_at"])
    if native:
        if (native.get("handoff_sha256") == handoff and native.get("account") == details["account"]
                and native.get("state") in {"scheduled", "published"}
                and values(native, "id", "evidence", "checked_at")
                and timestamp(native["checked_at"]) >= authorized):
            return set_stage(item, "scheduled_verified", "Native scheduling receipt recorded.")
        return set_stage(item, "native_reconciliation", "Reconcile the ambiguous native attempt with its stable ID before any retry.")
    if target_at <= now():
        return set_stage(item, "verified_upload", "Reconcile native Studio and obtain authorization for a future slot.")
    set_stage(item, "publish_eligible", "Authorized operator may use the native handoff after confirming no existing draft or post.")


def process(record, item, output, folder_id, commit):
    item.pop("drive_handoff", None)
    item.pop("publishing_handoff", None)
    item.pop("queue_handoff", None)
    delivery_mode = record.get("delivery_mode")
    if delivery_mode not in (None, "UNTIMED_PRIVATE_DRAFT"):
        raise ValueError("Unsupported Maya delivery mode")
    private = delivery_mode == "UNTIMED_PRIVATE_DRAFT"
    digest = item.get("sha256")
    path = Path(item["source"]) if item.get("source") else None
    disposition = record.get("disposition", {})
    if (digest and disposition.get("status") == "held" and disposition.get("sha256") == digest
            and values(disposition, "evidence", "next_action")):
        return set_stage(item, "held", disposition["next_action"], hold_evidence=disposition["evidence"])
    try:
        require_policy(record.get("creative_policy"))
    except ValueError as error:
        return set_stage(item, "creative_policy_gate", str(error))
    item["creative_policy"] = record["creative_policy"]
    historical = record.get("historic_export") if record.get("drive") else None
    if historical:
        final = historical["sha256"]
        local = Path(historical["path"]).expanduser()
        if not HASH.fullmatch(final) or sha256(local) != final:
            raise ValueError("Historical export bytes do not match checkpoint")
        if not values(historical, "source_evidence") or not digest:
            raise ValueError("Historical upload needs recorded source linkage")
        verify_drive(record["drive"], folder_id, final, local)
        item["drive"] = record["drive"]
        if not path:
            return set_stage(item, "legacy_upload", "Preserve prior upload. Recover the original and record full creative QA before any publishing handoff.")
        if local.name != f"maya-{digest[:20]}.mp4":
            raise ValueError("Historical filename cannot be reconciled with this source")
        output = local.parent
    if (disposition.get("status") == "browser_resolved" and not digest
            and values(disposition, "evidence") and record.get("conversation_url")):
        return set_stage(item, "browser_resolved", disposition["evidence"])
    if not path:
        if record.get("source_sha256") or record.get("source"):
            return set_stage(item, "original_unavailable", "Restore access to the recorded original and verify its SHA-256.")
        if not record.get("legacy"):
            gate = generation_lineage(record)
            if gate and gate[0] in {"generation_reference_gate", "edit_spec_gate"}:
                return set_stage(item, *gate)
            if not offer_ready(record.get("affiliate", {}), record["reference"]["variant"], now()):
                return set_stage(item, "affiliate_preflight_gate", "Verify the exact active affiliate offer before a new generation.")
            if gate:
                return set_stage(item, *gate)
        return set_stage(item, "download_pending", "Use authorized Gemini browser access and confirm saved bytes and conversation linkage.")
    inspection = item.get("source_screen", {})
    if inspection.get("version") != SCREEN_VERSION:
        inspection = item["source_screen"] = screen(path)
        commit()
    if disposition.get("status") == "rejected" and disposition.get("sha256") == digest and values(disposition, "evidence"):
        return set_stage(item, "rejected", disposition["evidence"])
    if not inspection["portrait"]:
        return set_stage(item, "technical_hold", "Source framing is outside the supported portrait specification.")
    product = identified_product(record)
    item["product_identification"] = product or {"status": "unknown"}
    item["reference_status"] = "recorded" if record.get("reference") else "unknown"
    item["historical_inputs"] = {
        "generated_image": "recorded" if record.get("image", {}).get("sha256") else "unknown",
        "gemini_attachment": "recorded" if record.get("gemini", {}).get("attached_image_sha256") else "unknown",
    }
    binding = item["source_review_binding"] = json_hash({
        "version": CREATIVE_QA_VERSION, "source_sha256": digest,
    })
    review = record.get("source_review", {})
    if not accepted(review, digest, binding) or (inspection["freezes"] and not values(review, "freeze_resolution")):
        status = "legacy_upload" if historical else "source_review_gate"
        return set_stage(item, status, "Review the entire original for subject movement, anatomy, face framing and garment integrity. Identify usable frame ranges for repairable defects.")
    edit = record.get("edit", {})
    if "creative_policy" in edit and edit["creative_policy"] != record["creative_policy"]:
        return set_stage(item, "creative_policy_gate", "Renderer and production creative policy pins disagree.")
    if not values(edit, "format", "evidence", "brief_revision", "hook", "hook_subtitle", "caption"):
        return set_stage(item, "edit_spec_gate", "Record the winning hook treatment, two lines and individual caption.")
    spec = edit_spec({**edit, "creative_policy": record["creative_policy"]})
    item["creative_edit_sha256"] = creative_digest(spec)
    set_stage(item, "render_pending", "Render the approved edit spec.")
    commit()
    result = render({**edit, "source": str(path), "sha256": digest,
                     "creative_policy": record["creative_policy"]}, output, inspection)
    reused = result.pop("reused")
    item["render"] = result
    print(f"{'Reused' if reused else 'Rendered'} {record['asset_id']}: {result['path']}")
    final = result["sha256"]
    final_binding = item["final_review_binding"] = json_hash({
        "source_review": binding, "source_sha256": digest, "edit": spec,
    })
    content = export_content(record["creative_policy"], asset_id=record["asset_id"], source_sha256=digest,
                             media_sha256=final, caption=edit["caption"], profile=spec["style"],
                             visible_text=spec["visible_text"], disclosure=record.get("affiliate_disclosure_treatment"))
    item["creative_content_pending_review"] = content
    review = record.get("final_review", {})
    if not accepted(review, final, final_binding, final=True) or (result["screen"]["freezes"] and not values(review, "freeze_resolution")):
        return set_stage(item, "final_review_gate", "Review the full export for natural movement, clean cuts, acceptable face framing, garment integrity and the intended edit.")
    local = Path(result["path"])
    receipt = record.get("drive", {})
    handoff = {"asset_id": record["asset_id"], "source_sha256": digest, "sha256": final,
               "path": str(local), "filename": local.name, "folder_id": folder_id,
               "caption_path": result["caption_path"], "caption_sha256": spec["caption_sha256"],
               "caption": edit["caption"], "creative_policy": record["creative_policy"],
               "creative_approval": {"content": content, "final_export_qc": review.get("creative_integrity")}}
    if private:
        handoff.update(mode=delivery_mode, target_at=None, publishing_status="HOLD")
    try:
        verify_manifest(handoff, verify_file=True, private_draft=private)
        if sha256(Path(result["caption_path"])) != spec["caption_sha256"]:
            raise ValueError("Approved caption sidecar bytes changed")
    except (ValueError, OSError) as error:
        return set_stage(item, "creative_integrity_gate", str(error))
    item["drive_handoff"] = {**handoff, "handoff_sha256": creative_digest(handoff)}
    if not receipt:
        if not folder_id:
            return set_stage(item, "drive_folder_gate", "Verify and pin the existing Approved folder ID.")
        if record.get("drive_attempt"):
            return set_stage(item, "drive_reconciliation", "Resolve the recorded upload attempt in Approved before retrying.")
        return set_stage(item, "drive_gate", "Reconcile Approved by name and SHA-256 before an authorized upload, then read back the file.")
    verify_drive(receipt, folder_id, final, local)
    item["drive"] = receipt
    item["queue_handoff"] = {
        "asset_id": record["asset_id"], "source_sha256": digest,
        "drive_id": receipt["id"], "approved_sha256": final, "filename": local.name,
        "path": str(local), "caption": edit["caption"], "hook": edit["hook"] + " / " + edit["hook_subtitle"],
        "creative_policy": handoff["creative_policy"], "creative_approval": handoff["creative_approval"],
        **({"mode": delivery_mode, "target_at": None, "publishing_status": "HOLD"} if private else {}),
    }
    if private:
        return set_stage(item, "private_delivery_verified",
                         "Reconcile the exact queue revision for private draft preparation. Publishing HOLD.")
    publish(item, record, digest, final, receipt)


def reserve_drive_upload(root, asset_id):
    """Checkpoint the first authorized Drive attempt before exposing file bytes."""
    with lock(root / "supervisor.lock"):
        checkpoint = root / "queue.json"
        state = read_json(checkpoint)
        record = state["records"][asset_id]
        item = state["items"][asset_id]
        if item["status"] != "drive_gate" or record.get("drive") or record.get("drive_attempt"):
            raise ValueError("Existing or uncertain Drive delivery requires reconciliation")
        saved = item["drive_handoff"]
        current_edit = edit_spec({**record["edit"], "creative_policy": record["creative_policy"]})
        handoff = {key: value for key, value in saved.items() if key != "handoff_sha256"}
        if (creative_digest(handoff) != saved["handoff_sha256"] or handoff["asset_id"] != asset_id
                or handoff["folder_id"] != state.get("approved_folder_id")
                or handoff.get("mode") != record.get("delivery_mode")
                or handoff["creative_policy"] != record.get("creative_policy")
                or handoff["creative_approval"]["final_export_qc"] != record["final_review"].get("creative_integrity")
                or handoff["creative_approval"]["content"]["disclosure"] != record.get("affiliate_disclosure_treatment")
                or item.get("creative_edit_sha256") != creative_digest(current_edit)
                or handoff["caption"] != record["edit"].get("caption")
                or sha256(Path(handoff["caption_path"])) != handoff["caption_sha256"]):
            raise ValueError("Approved Drive handoff changed; re-run final QC")
        verify_manifest(handoff, verify_file=True, private_draft=handoff.get("mode") == "UNTIMED_PRIVATE_DRAFT")
        ticket = {"action": "upload_approved_drive", "intent": uuid.uuid4().hex,
                  "at": now().isoformat(), "handoff": handoff, "handoff_sha256": saved["handoff_sha256"]}
        record["drive_attempt"] = {key: ticket[key] for key in ("intent", "at", "handoff_sha256")}
        set_stage(item, "drive_reconciliation", "Resolve this exact upload intent before another attempt.")
        write_json(checkpoint, state)
        return ticket


def main():
    if sys.argv[1:2] == ["drive-intent"]:
        parser = argparse.ArgumentParser(description="Journal one existing Approved export for Drive delivery")
        parser.add_argument("--workspace", type=Path, required=True)
        parser.add_argument("asset_id")
        options = parser.parse_args(sys.argv[2:])
        print(json.dumps(reserve_drive_upload(options.workspace.expanduser().resolve(), options.asset_id),
                         ensure_ascii=False, indent=2))
        return 0
    if sys.argv[1:] == ["creative-policy"]:
        print(json.dumps(policy_pin(), sort_keys=True))
        return 0
    if sys.argv[1:2] == ["creative-check"]:
        parser = argparse.ArgumentParser(description="Check the exact local file and current creative approval")
        parser.add_argument("manifest", type=Path)
        options = parser.parse_args(sys.argv[2:])
        content = verify_manifest(read_json(options.manifest), verify_file=True)
        print(json.dumps({"creative_policy": content["creative_policy"],
                          "media_sha256": content["media_sha256"],
                          "creative_binding": creative_digest(content)}, sort_keys=True))
        return 0
    if sys.argv[1:2] == ["schedule"]:
        from maya_schedule import main as schedule_main
        return schedule_main(sys.argv[2:])
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--workspace", type=Path, required=True, help="Private durable queue and exports")
    parser.add_argument("--sources", type=Path, help="Directory containing local Gemini originals")
    parser.add_argument("--intake", type=Path, help="Private JSON record patches and scope evidence")
    parser.add_argument("--only", help="Limit processing to one asset ID or full source SHA-256 for acceptance")
    options = parser.parse_args()
    root = options.workspace.expanduser().resolve()
    root.mkdir(mode=0o700, parents=True, exist_ok=True)
    with lock(root / "supervisor.lock"):
        return supervise(root, options)


def read_json(path):
    return json.loads(path.read_text(encoding="utf-8"))


def identity(record):
    url = record.get("conversation_url")
    urls = ([url] if url else []) + record.get("conversation_aliases", [])
    for candidate in urls:
        match = GEMINI.fullmatch(candidate)
        if not match:
            raise ValueError(f"Invalid Gemini conversation URL for {record['asset_id']}")
        yield match[1]


def merge_intake(state, intake):
    for setting in ("source_dir", "scope", "approved_folder_id"):
        if setting in intake:
            if setting == "approved_folder_id" and state.get(setting) not in (None, intake[setting]):
                raise ValueError("Approved folder ID is pinned in this workspace")
            state[setting] = intake[setting]
    for patch in intake.get("records", []):
        asset = patch["asset_id"]
        if not ASSET_ID.fullmatch(asset) or patch.keys() - RECORD_FIELDS:
            raise ValueError(f"Invalid intake record {asset}")
        previous = state["records"].get(asset, {})
        for stage in ("drive", "native"):
            old_id = previous.get(stage, {}).get("id")
            if old_id and stage in patch and patch[stage].get("id") != old_id:
                raise ValueError(f"{asset}: observed {stage} ID is already pinned")
        for identifier in ("source_sha256", "conversation_url", "historic_export"):
            if previous.get(identifier) and identifier in patch and previous[identifier] != patch[identifier]:
                raise ValueError(f"{asset}: {identifier} is already pinned")
        if patch.get("source_sha256") and not HASH.fullmatch(patch["source_sha256"]):
            raise ValueError(f"{asset}: source_sha256 must be complete")
        replaced = {key: previous[key] for key in patch if key in previous and previous[key] != patch[key]}
        if replaced:
            state.setdefault("prior_evidence", []).append({
                "asset_id": asset, "superseded_at": now().isoformat(), "fields": replaced,
            })
        state["records"][asset] = {**previous, **patch}


def supervise(root, options):
    output = root / "exports"
    output.mkdir(exist_ok=True)
    checkpoint = root / "queue.json"
    state = read_json(checkpoint) if checkpoint.exists() else {
        "schema": 1, "records": {}, "items": {}, "inventory": {},
    }
    if state["schema"] != 1:
        raise ValueError("Unsupported checkpoint schema")
    if options.intake:
        merge_intake(state, read_json(options.intake))
    if options.sources:
        state["source_dir"] = str(options.sources.expanduser().resolve())
    source_dir = Path(state["source_dir"]).expanduser().resolve()
    if not source_dir.is_dir():
        raise ValueError("Originals directory is unavailable")
    inventory = {}
    inventory_errors = {}
    paths = set(source_dir.glob("gemini_generated_video_*.mp4"))
    paths.update(Path(row["source"]).expanduser() for row in state["records"].values() if row.get("source"))
    path_hashes = {}
    for path in sorted(paths):
        try:
            path = path.resolve(strict=True)
            if path.is_relative_to(root):
                raise ValueError("Supervisor workspace cannot be an originals source")
            digest = sha256(path)
            path_hashes[str(path)] = digest
            if str(path) not in inventory.setdefault(digest, []):
                inventory[digest].append(str(path))
        except (OSError, ValueError) as error:
            inventory_errors[str(path)] = str(error)
    state["inventory"] = inventory
    state["inventory_errors"] = inventory_errors
    hashes, conversations, receipts, native_ids = Counter(), Counter(), Counter(), Counter()
    for row in state["records"].values():
        if row.get("source") and not row.get("source_sha256"):
            raise ValueError(f"{row['asset_id']}: pin downloaded bytes before attaching a source")
        if row.get("source_sha256"):
            hashes[row["source_sha256"]] += 1
        conversations.update(set(identity(row)))
        if row.get("drive", {}).get("id"):
            receipts[row["drive"]["id"]] += 1
        if row.get("native", {}).get("id"):
            native_ids[row["native"]["id"]] += 1
    records = dict(state["records"])
    known_inventory = set(hashes) | set(inventory)
    known_inventory.update(key[7:] for key in state["items"] if key.startswith("source-"))
    for digest in sorted(known_inventory - set(hashes)):
        asset = f"source-{digest}"
        records[asset] = {"asset_id": asset, "source_sha256": digest, "legacy": True}
    previous_items = state["items"]
    state["items"] = {asset: previous_items.get(asset, {"status": "discovered",
                       "next_action": "Process on the next invocation."}) for asset in records}

    def commit():
        write_json(checkpoint, state)

    state.pop("summary", None)
    commit()
    selected = False
    failed = False
    for asset in sorted(records, key=lambda key: not records[key].get("source_sha256")):
        record = records[asset]
        digest = record.get("source_sha256")
        if options.only and options.only not in (asset, digest):
            continue
        selected = True
        aliases = inventory.get(digest, [])
        configured = record.get("source")
        source = None
        cached = previous_items.get(asset, previous_items.get(f"source-{digest}", {}))
        item = state["items"][asset] = {"sha256": digest, "paths": aliases, "source": None,
                                         "status": "discovered", "next_action": "Resume processing."}
        if digest and cached.get("sha256") == digest:
            item["source_screen"] = cached.get("source_screen", {})
        try:
            if configured:
                resolved = str(Path(configured).expanduser().resolve())
                if resolved in path_hashes and path_hashes[resolved] != digest:
                    raise ValueError("Recorded source path contains different bytes")
                source = resolved if resolved in aliases else None
            elif aliases:
                source = aliases[0]
            item["source"] = source
            if (hashes[digest] > 1 or any(conversations[url] > 1 for url in identity(record))
                    or receipts[record.get("drive", {}).get("id")] > 1
                    or native_ids[record.get("native", {}).get("id")] > 1):
                set_stage(item, "duplicate_conflict", "Reconcile duplicate source, conversation or external ID in the private intake.")
            else:
                process(record, item, output, state.get("approved_folder_id"), commit)
        except ERRORS as error:
            failed = True
            set_stage(item, "item_error", str(error))
        commit()
        prior = record.get("prior_note")
        print(f"{asset} {item['status']}: {item['next_action']}" + (f" Prior: {prior}" if prior else ""))
    if options.only and not selected:
        raise ValueError("--only found no asset or source hash")
    counts = Counter(item["status"] for item in state["items"].values())
    scope = state.get("scope", {})
    complete = (not options.only and scope.get("browser_reconciled") is True
                and values(scope, "evidence") and GEMINI.fullmatch(scope.get("boundary", ""))
                and bool(records) and not inventory_errors
                and all(status in TERMINAL for status in counts))
    state["summary"] = {"stages": dict(counts), "production_complete": bool(complete),
                        "local_files": sum(map(len, inventory.values())),
                        "unique_sources": len(inventory),
                        "next_browser_action": scope.get("next_browser_action"),
                        "next_asset": next((key for key in sorted(records, key=lambda asset: not records[asset].get("source_sha256"))
                                            if state["items"][key]["status"] not in TERMINAL), None)}
    commit()
    print(json.dumps(state["summary"], sort_keys=True))
    return int(failed or bool(inventory_errors))


if __name__ == "__main__":
    try:
        sys.exit(main())
    except ERRORS as error:
        sys.exit(str(error))
