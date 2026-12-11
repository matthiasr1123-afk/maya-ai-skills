"""Pinned Maya creative contract shared by the editor, supervisor and publisher."""
from datetime import datetime, timedelta, timezone
import hashlib
import json
from pathlib import Path
import re
import unicodedata

POLICY = {
    "id": "maya-creative-integrity",
    "version": 1,
    "approval_source": "52960d669090fb3709d2a3edd4ec5511382ee747",
    "renderer_version": 3,
    "profiles": ["serif", "outlined"],
    "scheduler_operations": ["upload_approved_bytes", "set_approved_caption", "attach_verified_product",
                             "attach_commercial_music", "set_required_native_disclosures", "schedule"],
    "automatic_overlay_deny": ["Ad · I may earn a commission"],
    "disclosure_modes": ["caption", "existing_video"],
}
SHA256 = re.compile(r"[0-9a-f]{64}\Z")
CONTENT_FIELDS = ("creative_policy", "asset_id", "source_sha256", "media_sha256",
                  "caption", "profile", "visible_text", "disclosure")


def require(condition, message):
    if not condition:
        raise ValueError(message)


def digest(value):
    canonical = json.dumps(value, sort_keys=True, separators=(",", ":"), ensure_ascii=False, allow_nan=False)
    return hashlib.sha256(canonical.encode("utf-8")).hexdigest()


def policy_pin():
    return {"id": POLICY["id"], "version": POLICY["version"], "sha256": digest(POLICY)}


def require_policy(value):
    require(isinstance(value, dict) and type(value.get("version")) is int and value == policy_pin(),
            "Missing or stale Maya creative policy pin; owner-authorized release required")


def is_text(value):
    return isinstance(value, str) and bool(value.strip()) and "\x00" not in value


def normalized(value):
    clean = unicodedata.normalize("NFKC", value).casefold()
    return "".join(char for char in clean if char.isalnum())


def reject_automatic_overlay(value):
    require(all(normalized(phrase) not in normalized(value)
                for phrase in POLICY["automatic_overlay_deny"]),
            "Forbidden automatic affiliate overlay in Maya export")


def render_visible_text(style, title, subtitle, source_text=None):
    require(style in POLICY["profiles"], "Unapproved Maya hook profile")
    require(all(is_text(line) for line in (title, subtitle)), "Two approved hook lines are required")
    if source_text is None:
        source_text = []
    require(isinstance(source_text, list) and all(is_text(line) for line in source_text),
            "Approved source text must enumerate exact visible strings")
    reject_automatic_overlay(title + " " + subtitle)
    hook = ["♥" + title + "♥", subtitle] if style == "serif" else [title, subtitle + "  ♡"]
    # These glyphs are part of the existing approved ASS typography profiles.
    return hook + source_text


def require_disclosure(treatment, caption, visible_text):
    require(isinstance(treatment, dict) and set(treatment) == {
        "mode", "text", "compliant", "in_video_required", "approved_by", "evidence",
    }, "Exact approved affiliate disclosure treatment required")
    require(treatment["mode"] in POLICY["disclosure_modes"] and treatment["compliant"] is True
            and type(treatment["in_video_required"]) is bool
            and all(is_text(treatment[key]) for key in ("text", "approved_by", "evidence")),
            "Affiliate disclosure is missing an approved compliant treatment")
    if treatment["mode"] == "existing_video":
        require(any(treatment["text"] in line for line in visible_text),
                "Approved affiliate disclosure is missing from the actual visible text")
    else:
        require(not treatment["in_video_required"] and treatment["text"] in caption,
                "Approved caption treatment does not satisfy this video's disclosure requirements")


def export_content(policy, *, asset_id, source_sha256, media_sha256, caption, profile, visible_text, disclosure):
    return {"creative_policy": policy, "asset_id": asset_id, "source_sha256": source_sha256,
            "media_sha256": media_sha256, "caption": caption, "profile": profile,
            "visible_text": visible_text, "disclosure": disclosure}


def validate_approval(approval, *, at=None, private_draft=False):
    require(isinstance(approval, dict), "Verified final export QC required before upload")
    content = approval.get("content")
    require(isinstance(content, dict) and set(content) == set(CONTENT_FIELDS),
            "Exact approved creative manifest required")
    require_policy(content["creative_policy"])
    require(is_text(content["asset_id"]) and is_text(content["caption"])
            and content["profile"] in POLICY["profiles"]
            and all(isinstance(content[k], str) and SHA256.fullmatch(content[k])
                    for k in ("source_sha256", "media_sha256")),
            "Approved media identity, caption or typography is missing")
    expected = content["visible_text"]
    require(isinstance(expected, list) and len(expected) >= 2 and all(is_text(line) for line in expected),
            "Exact authorized visible text required")
    reject_automatic_overlay(" ".join(expected[:2]))
    if not private_draft:
        require_disclosure(content["disclosure"], content["caption"], expected)
    qc = approval.get("final_export_qc")
    require(isinstance(qc, dict) and qc.get("decision") == "pass"
            and qc.get("full_playback") is True and qc.get("footage_matches") is True
            and type(qc.get("unexpected_text_layers")) is int and qc["unexpected_text_layers"] == 0
            and qc.get("visible_text") == expected and qc.get("binding_sha256") == digest(content)
            and all(is_text(qc.get(key)) for key in ("reviewer", "evidence", "checked_at")),
            "Missing or mismatched final export QC, footage or visible text")
    when = datetime.fromisoformat(qc["checked_at"].replace("Z", "+00:00"))
    require(when.tzinfo is not None and when <= (at or datetime.now(timezone.utc)),
            "Final export QC must have a real observation timestamp")
    return content


def verify_local_bytes(path, expected):
    with Path(path).open("rb") as handle:
        actual = hashlib.file_digest(handle, "sha256").hexdigest()
    require(actual == expected, "Approved media bytes changed")


def verify_manifest(manifest, *, verify_file=False, at=None, private_draft=False):
    require_policy(manifest.get("creative_policy"))
    content = validate_approval(manifest.get("creative_approval"), at=at, private_draft=private_draft)
    for field in ("creative_policy", "asset_id", "source_sha256", "caption"):
        require(manifest.get(field) == content[field], f"Approved creative {field} changed")
    require(manifest.get("approved_sha256", manifest.get("sha256")) == content["media_sha256"],
            "Approved video hash changed")
    if verify_file:
        verify_local_bytes(manifest["path"], content["media_sha256"])
    return content


def verify_preview(manifest, observation, *, draft_id, at=None, private_draft=False):
    content = verify_manifest(manifest, at=at, private_draft=private_draft)
    require(isinstance(observation, dict)
            and "draft_id" in observation and observation["draft_id"] == draft_id
            and observation.get("creative_binding") == digest(content)
            and observation.get("visible_text") == content["visible_text"]
            and type(observation.get("studio_text_layers")) is int and observation["studio_text_layers"] == 0
            and observation.get("full_playback") is True and observation.get("footage_matches") is True
            and is_text(observation.get("evidence")) and is_text(observation.get("checked_at")),
            "Native creative proof is missing, footage changed, or an unexpected Studio text layer is present")
    observed_at = datetime.fromisoformat(observation["checked_at"].replace("Z", "+00:00"))
    require(observed_at.tzinfo is not None and timedelta(0) <= (at or datetime.now(timezone.utc)) - observed_at
            <= timedelta(minutes=15), "Fresh exact native creative readback required")
