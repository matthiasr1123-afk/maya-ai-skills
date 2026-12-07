"""Offline preflight and post-evidence validation for Maya Finds."""
import argparse
from datetime import datetime, timedelta, timezone
import hashlib
import json
from pathlib import Path
import re
from zoneinfo import ZoneInfo

ACCOUNT = "@maya._.finds"
FOLDER = "1NNuxBGpg0p250bT_KB5sMOn56T12miMc"
VEGAS = ZoneInfo("America/Los_Angeles")
SETTINGS = ("ai_label", "commercial_label", "ad_authorization")
QC = ("full_clip_reviewed", "motion_in_first_second", "recurring_natural_motion",
      "exact_product_fidelity", "anatomy_and_text_checked", "unique_creative",
      "affiliate_disclosure_in_video", "caption_claims_checked")


def require(check, message):
    if not check:
        raise ValueError(message)


def instant(value):
    timestamp = datetime.fromisoformat(value)
    require(timestamp.utcoffset() is not None, "Timestamp needs a UTC offset")
    return timestamp


def reference(value):
    return isinstance(value, str) and bool(value.strip())


def numeric_id(value):
    return isinstance(value, str) and re.fullmatch(r"[0-9]+", value) is not None


def preflight(job, video, history, now, *, scheduled_hours, daily_cap):
    require(job["account"] == ACCOUNT and job["market"] == "US", "Wrong account or market")
    asset = job["asset"]
    require(asset["folder_id"] == FOLDER and reference(asset["drive_id"]),
            "Missing approved Drive asset")
    require(video.suffix.lower() == ".mp4" and video.stat().st_size > 0, "Expected a nonempty MP4")
    with video.open("rb") as stream:
        digest = hashlib.file_digest(stream, "sha256").hexdigest()
    review = job["review"]
    require(review["sha256"] == digest and reference(review["evidence"]),
            "Full-clip approval must refer to these exact bytes")
    require(all(review.get(key) is True for key in QC), "Full-clip QC is incomplete")

    product = job["product"]
    require(numeric_id(product["id"]) and product["id"] == review["product_id"],
            "Product anchor differs from the reviewed product")
    require(product["market"] == "US" and product["account"] == ACCOUNT
            and product["eligible"] is True and product["in_stock"] is True
            and reference(product["evidence"]), "US affiliate offer or stock is unverified")
    require(timedelta(0) <= now - instant(product["checked_at"]) <= timedelta(hours=48),
            "Offer evidence is stale or future-dated")
    music = job["music"]
    require(numeric_id(music["id"]) and music["market"] == "US"
            and music["source"] == "tiktok_shop_search_music"
            and music["commercial"] is True and music["ad_use_cleared"] is True
            and reference(music["evidence"]), "Native commercial track or ad rights unverified")
    require(all(job["settings"].get(key) is True for key in SETTINGS), "Required settings missing")
    require(reference(job["caption"]), "Missing caption")
    tags = job["hashtags"]
    require(isinstance(tags, list) and bool(tags) and all(
        isinstance(tag, str) and re.fullmatch(r"#\w+", tag) for tag in tags
    ) and len({tag.casefold() for tag in tags}) == len(tags), "Missing, invalid or repeated hashtags")

    slot = instant(job["schedule"]).astimezone(VEGAS)
    require(slot > now and slot.strftime("%H:%M") in scheduled_hours and
            (slot.second, slot.microsecond) == (0, 0), "Slot elapsed or outside the posting plan")
    require(type(daily_cap) is int and daily_cap > 0, "Invalid daily cap")
    require(history["account"] == ACCOUNT and history["complete"] is True
            and reference(history["evidence"]), "Native post history is unreconciled")
    require(timedelta(0) <= now - instant(history["checked_at"]) <= timedelta(minutes=30),
            "Native post history needs refreshing")
    entries = history["entries"]
    require(all(row["state"] in {"pending", "scheduled", "published"} for row in entries),
            "Unrecognized state in posting history")
    require(not any(row.get("sha256") == digest or row.get("drive_id") == asset["drive_id"]
                    for row in entries), "Asset already pending, scheduled or published")
    day_entries = [instant(row["slot"]).astimezone(VEGAS) for row in entries]
    require(slot not in day_entries, "Posting slot already occupied")
    require(sum(item.date() == slot.date() for item in day_entries) < daily_cap, "Daily cap reached")
    return {
        "account": ACCOUNT, "drive_id": asset["drive_id"], "sha256": digest,
        "slot": slot.isoformat(), "product_id": product["id"], "music_id": music["id"],
        "caption": job["caption"].strip() + " " + " ".join(tags),
        **{key: True for key in SETTINGS},
    }


def verify(plan, observation):
    """Compare trusted native evidence with the plan. Keep unknown results on hold."""
    require(observation["state"] == "published" and reference(observation["evidence"]),
            "Publication is pending or unverified")
    post_id = observation["post_id"]
    require(numeric_id(post_id) and observation["url"] ==
            f"https://www.tiktok.com/{ACCOUNT}/video/{post_id}", "Post ID or account URL mismatch")
    for field in ("account", "sha256", "caption", "product_id", "music_id", *SETTINGS):
        require(observation[field] == plan[field], f"Published {field} differs from the plan")
    require(instant(observation["published_at"]) >= instant(plan["slot"]),
            "Publication occurred before the approved slot")
    return {"status": "evidence_matched", "post_id": post_id, "url": observation["url"]}


def read_json(path):
    return json.loads(path.read_text(encoding="utf-8"))


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    commands = parser.add_subparsers(dest="command", required=True)
    check = commands.add_parser("preflight")
    for name in ("job", "video", "history"):
        check.add_argument(name, type=Path)
    check.add_argument("--slot", action="append", required=True, help="Vegas HH:MM, repeat as needed")
    check.add_argument("--cap", type=int, required=True)
    compare = commands.add_parser("verify")
    for name in ("plan", "observation"):
        compare.add_argument(name, type=Path)
    args = parser.parse_args()
    try:
        if args.command == "preflight":
            result = preflight(read_json(args.job), args.video, read_json(args.history),
                               datetime.now(timezone.utc), scheduled_hours=args.slot, daily_cap=args.cap)
        else:
            result = verify(read_json(args.plan), read_json(args.observation))
    except (OSError, ValueError, KeyError, TypeError, AttributeError) as error:
        parser.exit(2, f"Hold: {error}\n")
    print(json.dumps(result, indent=2))


if __name__ == "__main__":
    main()
