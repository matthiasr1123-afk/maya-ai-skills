import unittest

import test_schedule
from maya_reconcile import apply_receipt


class Sheets:
    def __init__(self, fixture):
        self.current = (
            {k: fixture[k] for k in ("queue_row", "drive_id", "approved_sha256",
                                    "filename", "caption", "offer_id")},
            {k: fixture[k] for k in ("calendar_row", "target_at")},
        )
        for row in self.current:
            row["safe_to_bind"] = True
        self.writes = 0

    def read_receipt_rows(self, _expected):
        return tuple(dict(row) for row in self.current)

    def write_receipt_rows(self, expected, *, before):
        assert before == self.current
        assert self.current[0]["drive_id"] == expected["drive_id"]
        self.current[0].update({k: expected[k] for k in ("post_id", "draft_id", "target_at", "queue_status")})
        self.current[1].update({k: expected[k] for k in ("post_id", "calendar_status")})
        self.writes += 1


class Drive:
    def __init__(self, fixture, old_parent):
        self.file = {k: fixture[k] for k in ("drive_id", "approved_sha256", "filename")}
        self.file["drive_parent"] = old_parent
        self.moves = 0

    def read_file(self, _file_id):
        return dict(self.file)

    def move(self, _file_id, *, remove_parent, add_parent):
        assert self.file["drive_parent"] == remove_parent
        self.file["drive_parent"] = add_parent
        self.moves += 1
        raise TimeoutError("Lost transport response after server committed move")


class ReconciliationTest(unittest.TestCase):
    def setUp(self):
        fixture = test_schedule.SchedulerTest("test_complete_two_posts_with_restart_and_repeatable_inventory_readback")
        fixture.setUp()
        self.addCleanup(fixture.doCleanups)
        fixture.request["count"] = 1
        fixture.call("reserve", fixture.request)
        _, event = fixture.prepare(0)
        fixture.call("observe", event)
        fixture.approve()
        token = fixture.begin_submit(event)
        fixture.call("observe", fixture.receipt(0, token))
        self.plan = fixture.call("reconciliation", {"item": 0})
        self.sheets = Sheets(self.plan["expected"])
        self.drive = Drive(self.plan["expected"], self.plan["from_parent"])

    def test_move_timeout_reads_back_original_identity_and_does_not_repeat_writes(self):
        with self.assertRaises(TimeoutError):
            apply_receipt(self.plan, self.sheets, self.drive)
        self.assertEqual(self.sheets.writes, 1)
        self.assertEqual(self.drive.moves, 1)
        result = apply_receipt(self.plan, self.sheets, self.drive)
        self.assertTrue(all(result[k] == value for k, value in self.plan["expected"].items()))
        self.assertEqual(self.sheets.writes, 1)
        self.assertEqual(self.drive.moves, 1)

    def test_changed_calendar_reservation_stops_before_any_write(self):
        self.sheets.current[1]["draft_id"] = "9912345678"
        with self.assertRaises(ValueError):
            apply_receipt(self.plan, self.sheets, self.drive)
        self.assertEqual(self.sheets.writes, 0)
        self.assertEqual(self.drive.moves, 0)

