"""Decode the exact Approved export and bind independent review to its draft."""
import math
from pathlib import Path

from maya_batch_edit import FFMPEG, metadata, portrait, run_command, sha256, video_stream
from maya_creative_policy import verify_preview

CHECKS = ("hook_readable_and_product_specific", "full_playback", "clean_edits_and_motion",
          "engaging_opening_and_visible_product", "caption_matches_video",
          "saved_sound_audible_fitting_and_rotated", "exact_garment_offer_and_variant",
          "required_disclosures", "hq_slot_clear_and_rotation_verified",
          "no_duplicate_or_near_duplicate", "motion_within_first_second", "music_currently_cleared")


REVIEW_EVIDENCE = ("playback", "hook", "edit", "product", "caption", "music",
                   "disclosures", "duplicates", "rotation")


def inspect_media(path, digest):
    if sha256(path) != digest:
        raise ValueError("Final QC export hash does not match")
    data = metadata(path)
    video = video_stream(data)
    duration = float(data["format"]["duration"])
    if not portrait(video) or not math.isfinite(duration) or duration <= 0:
        raise ValueError("Final QC requires a playable portrait export")
    run_command([FFMPEG, "-nostdin", "-v", "error", "-xerror", "-i", str(path),
                 "-map", "0:v:0", "-map", "0:a?", "-abort_on", "empty_output", "-f", "null", "-"])
    if sha256(path) != digest:
        raise ValueError("Approved export changed during final QC")
    return {"sha256": digest, "duration": duration, "width": video["width"],
            "height": video["height"], "full_decode": True}


def record(batch, event, at):
    from maya_schedule import instant, require, same

    index = event["item"]
    require(batch["state"] == "running" and type(index) is int
            and 0 <= index < len(batch["items"]), "QC requires an active batch item")
    item = batch["items"][index]
    manifest = item["manifest"]
    require(item["state"] == "draft_verified" and item.get("prepared_by"),
            "QC requires a reopened draft with preparation provenance")
    require(event["manifest_sha256"] == item["manifest_sha256"]
            and event["draft_id"] == item["draft_id"]
            and instant(item["draft_checked_at"]) <= instant(event["checked_at"]) <= at,
            "QC must follow preparation of this exact draft and manifest")
    reviewer = event["reviewer"].strip()
    require(reviewer and reviewer.casefold() != item["prepared_by"].strip().casefold()
            and event.get("independent") is True and str(event.get("review_url", "")).startswith("https://"),
            "Final reviewer and linked evidence must be independent of the preparer")
    require(event["decision"] in {"pass", "corrected", "hold"} and bool(event["evidence"].strip()),
            "An explicit QC decision and independent evidence are required")
    review = {key: event[key] for key in ("manifest_sha256", "draft_id", "checked_at",
                                         "reviewer", "review_url", "decision", "evidence")}
    review.update(approved_sha256=manifest["approved_sha256"], drive_id=manifest["drive_id"])
    if review["decision"] in {"pass", "corrected"}:
        review["review_disposition"] = review["decision"]
        review["decision"] = "pass"
        details = event["observed"]
        verify_preview(manifest, details.get("creative_preview"), draft_id=item["draft_id"], at=at)
        require(all(isinstance(event.get("review_evidence", {}).get(key), str)
                    and event["review_evidence"][key].strip() for key in REVIEW_EVIDENCE),
                "QC must retain evidence for each review category")
        lines = details.get("hook_lines")
        require(isinstance(lines, list) and len(lines) == 2
                and all(isinstance(line, str) and line.strip() for line in lines)
                and " ".join(" ".join(lines).split()) == " ".join(manifest["hook"].split()),
                "QC requires the two actual on-screen hook lines")
        require(same(manifest, details, ("approved_sha256", "hook", "caption", "sound_title",
                                        "sound_artist", "offer_id", "variant", "commercial_label", "ai_label", "target_at"))
                and details.get("typography_profile") in {"serif", "outlined"}
                and all(event["checks"].get(key) is True for key in CHECKS)
                and bool(event["sound_rotation_evidence"].strip()),
                "QC did not verify all creative and matching criteria")
        review.update(observed=details, checks=event["checks"], review_evidence=event["review_evidence"],
                      sound_rotation_evidence=event["sound_rotation_evidence"],
                      media=inspect_media(Path(manifest["path"]), manifest["approved_sha256"]))
    item["qc"] = review
    if review["decision"] == "hold":
        item["state"] = "qc_hold"
        batch["state"] = "held_on_qc"
    batch.pop("approval", None)
