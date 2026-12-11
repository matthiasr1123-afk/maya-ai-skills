"""Reconcile exact Auto-Edit and Posting Queue revisions without rewriting history."""
import json
from pathlib import Path
import re

from maya_sheet_snapshot import QUEUE_HEADERS, rows

REVIEW_SCHEMA = json.loads(Path(__file__).with_name("maya_review_schema.json").read_text())

APPROVED = "1NNuxBGpg0p250bT_KB5sMOn56T12miMc"
REVIEW_HEADERS = {"Hook treatment", "Hook text", "Individual caption", "Review Drive file ID",
                  "Review SHA-256", "Source Drive file ID", "Source SHA-256", "Exact offer ID",
                  "Review status"}
HASH = re.compile(r"[a-f0-9]{64}\Z")
POSTED = re.compile(r"^(scheduled|published)\b", re.I)
RESERVED = re.compile(r"\b(reserv\w*|draft|fail\w*|pending|quarantin\w*)\b", re.I)


def media(row):
    return row.get("Drive file ID"), row.get("Approved SHA-256")


def reviewed(row):
    state = (row.get("Review status") or "").strip().casefold()
    return state in REVIEW_SCHEMA["statuses"]


def review_profile(value):
    return REVIEW_SCHEMA["profiles"].get((value or "").strip().casefold())


def review_records(values):
    if not values or not REVIEW_HEADERS <= set(values[0]):
        raise ValueError("Unexpected Auto-Edit Review columns")
    for index, line in enumerate(values[1:], 2):
        yield index, dict(zip(values[0], line))


def inventory_entry(drive, identity):
    file_id, sha256 = identity
    entry = drive.get(file_id) if file_id and sha256 else None
    return (entry if entry and entry.get("id") == file_id and entry.get("sha256_checksum") == sha256
            and entry.get("mime_type") == "video/mp4" else None)


def native_conflict(native, identities, queue_row):
    # Separate queue row number checks protect reservations without a parsed hash.
    drives = {file_id for file_id, _ in identities if file_id}
    hashes = {sha256 for _, sha256 in identities if sha256}
    return any(row.get("drive_id") in drives or row.get("approved_sha256") in hashes
               or queue_row is not None and row.get("queue_row") == queue_row for row in native)


def reconcile_revisions(queue, review, drive, native=()):
    """Return private reconciliation decisions. This function never writes Sheets."""
    decisions = {}
    queue_rows = list(rows(queue, QUEUE_HEADERS))
    reviews = [(index, data) for index, data in review_records(review) if reviewed(data)]
    for index, row in queue_rows:
        current = media(row)
        if not all(current):
            continue
        present = inventory_entry(drive, current)
        status = row.get("Posting status") or ""
        report = {"queue_row": index, "current_drive_id": current[0], "current_sha256": current[1]}
        def copies_review(revision):
            review_id = revision.get("Review Drive file ID")
            reviewed_file = inventory_entry(drive, (review_id, revision.get("Review SHA-256")))
            return (present and reviewed_file and current[1] == revision.get("Review SHA-256")
                    and present.get("title") == reviewed_file.get("title")
                    and APPROVED in (present.get("parent_ids") or []))

        revisions = [(i, r) for i, r in reviews if current in (
            (r.get("Source Drive file ID"), r.get("Source SHA-256")),
            (r.get("Review Drive file ID"), r.get("Review SHA-256"))) or copies_review(r)]
        # A matching predecessor ID with different bytes is a contradiction,
        # never evidence of a successor for the current version of that file.
        inconsistent = any(r.get("Source Drive file ID") == current[0]
                           and r.get("Source SHA-256") != current[1] for _, r in reviews)
        if POSTED.match(status):
            report["status"] = "scheduled_in_approved" if present and APPROVED in (
                present.get("parent_ids") or []) else "already_scheduled"
        elif inconsistent:
            report["status"] = "stale_source_revision"
        elif len(revisions) > 1:
            report["status"] = "ambiguous_approved_revisions"
        elif revisions:
            review_row, approved = revisions[0]
            replacement = (approved.get("Review Drive file ID"), approved.get("Review SHA-256"))
            predecessor = approved.get("Source Drive file ID"), approved.get("Source SHA-256")
            report.update(review_row=review_row, review_drive_id=replacement[0], review_sha256=replacement[1],
                          caption=approved.get("Individual caption"), hook=approved.get("Hook text"),
                          offer_id=approved.get("Exact offer ID") or row.get("Offer ID"))
            promoted = inventory_entry(drive, replacement)
            report["review_filename"] = promoted.get("title") if promoted else None
            report["review_in_approved"] = bool(promoted and APPROVED in (promoted.get("parent_ids") or []))
            hooks = [line.strip() for line in (approved.get("Hook text") or "").split(" / ")]
            profile = review_profile(approved.get("Hook treatment"))
            report["profile"] = profile
            if (profile is None
                    or len(hooks) != 2 or not all(hooks)):
                report["status"] = "missing_approved_two_line_hook"
            elif not report["caption"] or not replacement[0] or not HASH.fullmatch(replacement[1] or ""):
                report["status"] = "incomplete_review_identity"
            elif not promoted:
                report["status"] = "review_drive_identity_unverified"
            elif current == replacement or copies_review(approved):
                report["review_in_approved"] = bool(present and APPROVED in (present.get("parent_ids") or []))
                another = any(other != index and media(ancestor) == predecessor
                              and (POSTED.match(ancestor.get("Posting status") or "")
                                   or RESERVED.search(ancestor.get("Posting status") or ""))
                              for other, ancestor in queue_rows)
                if another or native_conflict(native, (predecessor,), None):
                    report["status"] = "preserve_existing_reservation"
                else:
                    report["status"] = "current_approved_revision" if report["review_in_approved"] else "review_folder_only"
            elif RESERVED.search(status) or native_conflict(native, (current, replacement), index):
                report["status"] = "preserve_existing_reservation"
            elif not report["review_in_approved"]:
                report["status"] = "review_folder_only"
            elif not re.match(r"^(?:ready|eligible|held)(?:$| · )", status, re.I):
                report["status"] = "unverified_queue_assignment"
            elif not report["offer_id"] or row.get("Offer ID") not in (None, "", report["offer_id"]):
                report["status"] = "offer_identity_unverified"
            else:
                report["status"] = "pending_exact_queue_revision"
        else:
            report["status"] = "current_queue_revision"
        decisions[index] = report
    return decisions
