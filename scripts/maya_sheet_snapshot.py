"""Normalize blocking records in the existing two Master Posting Queue tabs."""
from datetime import datetime
import re

QUEUE_HEADERS = {"Post caption", "Posting status", "Offer ID", "Approved filename",
                 "Drive file ID", "Approved SHA-256"}
CALENDAR_HEADERS = {"Date", "Time", "HQ slot", "Calendar status", "Native record"}
STAMP = re.compile(r"\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}[+-]\d{2}:\d{2}")
DRAFT = re.compile(r"private Studio draft (\d{8,24})", re.I)
VIDEO = re.compile(r"/video/(\d{8,24})|\b(\d{18,24})\b")


def rows(values, required):
    if not values or not required <= set(values[0]):
        raise ValueError("Unexpected Master Posting Queue columns")
    for number, row in enumerate(values[1:], 6):
        yield number, dict(zip(values[0], row))


def matches_media_row(values, manifest):
    bindings = {"filename": "Approved filename", "caption": "Post caption", "offer_id": "Offer ID",
                "drive_id": "Drive file ID", "approved_sha256": "Approved SHA-256"}
    relative = manifest["queue_row"] - 5
    if not 0 < relative < len(values):
        return False
    sheet = dict(zip(values[0], values[relative]))
    return all(manifest[key] == sheet.get(header) for key, header in bindings.items())


def blocking_records(queue, calendar, native):
    """Corroborate private reservations by draft ID, exact Drive/hash and target.

    Untimed drafts block asset reuse. A calendar entry with any unknown status
    blocks its slot. The dated HQ policy and native snapshot remain independent.
    """
    from maya_handoff import REVIEW_SCHEMA
    from maya_schedule import VEGAS, slot

    results = []
    draft_by_id = {}
    media_by_post = {}
    for index, row in rows(queue, QUEUE_HEADERS):
        status = (row.get("Posting status") or "").strip()
        if status.casefold() == REVIEW_SCHEMA["delivery_status"].casefold():
            continue
        if not re.search(r"fail|quarantin|publish|schedul|pending|reserv|draft", status, re.I):
            continue
        record = {"drive_id": row.get("Drive file ID"), "approved_sha256": row.get("Approved SHA-256"),
                  "offer_id": row.get("Offer ID"), "caption": row.get("Post caption"), "queue_row": index}
        draft = DRAFT.search(status)
        moment = STAMP.search(status)
        native_id = VIDEO.search(status) if not draft else None
        if native_id:
            record["native_id"] = native_id[1] or native_id[2]
            media_by_post[record["native_id"]] = record
        if draft:
            record["draft_id"] = draft[1]
            observed = [item for item in native if item.get("draft_id") == draft[1]]
            if (len(observed) == 1 and observed[0].get("state") == "private_draft"
                    and all(record[key] and record[key] == observed[0].get(key)
                            for key in ("drive_id", "approved_sha256"))
                    and (observed[0].get("target_at") == slot(moment[0]) if moment
                         else "untimed" in status.casefold() and observed[0].get("target_at") is None)):
                record = {**observed[0], **record}
                if draft[1] in draft_by_id:
                    raise ValueError("Private draft is duplicated in the Master Posting Queue")
                draft_by_id[draft[1]] = record
        results.append(record)

    for index, row in rows(calendar, CALENDAR_HEADERS) if calendar is not None else ():
        date, time = row.get("Date"), row.get("Time")
        if not date or not time:
            break  # The existing calendar places notes after a blank row.
        status = (row.get("Calendar status") or "").strip().lower()
        if status.split("·")[0].strip() in {"open", "available", "unassigned", "inactive"}:
            continue
        naive = datetime.strptime(f"{date} {time}", "%Y-%m-%d %I:%M %p")
        early, late = (naive.replace(tzinfo=VEGAS, fold=fold) for fold in (0, 1))
        if early.utcoffset() != late.utcoffset():
            raise ValueError("Ambiguous/nonexistent calendar wall time requires explicit native evidence")
        time_iso = slot(early.isoformat())
        reference = row.get("Native record") or ""
        draft = re.search(r"[?&]draft_id=(\d{8,24})", reference)
        post = VIDEO.search(reference) if not draft else None
        record = {"target_at": time_iso, "calendar_row": index, "occupies_slot": True}
        if draft and draft[1] in draft_by_id and draft_by_id[draft[1]]["target_at"] == time_iso:
            record = {**draft_by_id[draft[1]], **record}
        elif post:
            record = {**media_by_post.get(post[1] or post[2], {}), **record,
                      "native_id": post[1] or post[2]}
        results.append(record)
    return results
