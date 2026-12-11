"""Apply a settled receipt through authorized Sheets and Drive connector adapters."""
from maya_schedule import same, require


def apply_receipt(plan, sheets, drive):
    """Commit receipt rows before moving the exact file, then read all three back.

    sheets.read_receipt_rows returns (queue row, calendar row). Its write method
    takes both observed rows as a precondition and patches existing cells only.
    drive.move changes only the two named parents. Connector errors propagate;
    callers leave the supervisor in inventory_pending and retry this function.
    """
    expected = plan["expected"]
    queue_fields = ("queue_row", "drive_id", "approved_sha256", "filename", "caption", "offer_id")
    calendar_fields = ("calendar_row", "target_at")
    original_queue, original_calendar = sheets.read_receipt_rows(expected)
    require(same(expected, original_queue, queue_fields), "Master Posting Queue asset changed")
    require(same(expected, original_calendar, calendar_fields), "Posting Calendar slot changed")
    for row in (original_queue, original_calendar):
        require(row.get("post_id") in (None, expected["post_id"]) and
                row.get("draft_id") in (None, expected["draft_id"]),
                "Existing reservation or receipt belongs to another post")
        require(row.get("safe_to_bind") is True or row.get("post_id") == expected["post_id"],
                "Existing queue or calendar row is not clear for this receipt")

    def sheet_readback():
        queue, calendar = sheets.read_receipt_rows(expected)
        require(same(expected, queue, (*queue_fields, "draft_id", "post_id", "queue_status", "target_at"))
                and same(expected, calendar, (*calendar_fields, "post_id", "calendar_status")),
                "Settled receipt did not persist in both Sheet tabs")
        return {**queue, **calendar}

    complete = (original_queue.get("queue_status") == expected["queue_status"]
                and original_calendar.get("calendar_status") == expected["calendar_status"]
                and all(row.get("post_id") == expected["post_id"]
                        for row in (original_queue, original_calendar)))
    if not complete:
        sheets.write_receipt_rows(expected, before=(original_queue, original_calendar))
    sheet_readback()

    def check_file(file):
        require(same(expected, file, ("drive_id", "approved_sha256", "filename")),
                "Approved Drive bytes or identity changed")

    file = drive.read_file(expected["drive_id"])
    check_file(file)
    if file["drive_parent"] != expected["drive_parent"]:
        require(file["drive_parent"] == plan["from_parent"], "Unexpected Drive parent")
        drive.move(expected["drive_id"], remove_parent=plan["from_parent"],
                   add_parent=expected["drive_parent"])
        file = drive.read_file(expected["drive_id"])
        check_file(file)
        require(file["drive_parent"] == expected["drive_parent"], "Drive move did not persist")
    return {**sheet_readback(), **file}
