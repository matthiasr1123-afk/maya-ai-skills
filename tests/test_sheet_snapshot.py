import unittest

import test_schedule  # Make the production scripts importable in both layouts.
from maya_sheet_snapshot import blocking_records, matches_media_row


class SheetSnapshotTest(unittest.TestCase):
    def test_block_failed_asset_and_unresolved_calendar_preserve_exact_draft(self):
        time = "2026-12-12T10:00:00-08:00"
        draft = {"draft_id": "12345678901", "asset_id": "draft-asset",
                 "drive_id": "drive-a", "approved_sha256": "hash-a", "target_at": time,
                 "state": "private_draft", "occupies_slot": True}
        queue = [
            ["Post caption", "Posting status", "Offer ID", "Approved filename", "Drive file ID", "Approved SHA-256"],
            ["Caption", f"Reserved · verified private Studio draft 12345678901 · {time}", "8391", "a.mp4",
             "drive-a", "hash-a"],
            ["Other caption", "Held · native submission failed · 1919191919191919191", "8392", "b.mp4",
             "drive-b", "hash-b"],
        ]
        calendar = [
            ["Date", "Time", "HQ slot", "Calendar status", "Native record"],
            ["2026-12-12", "10:00 AM", "Core", "Reserved · private Studio draft awaiting approval",
             "https://www.tiktok.com/tiktokstudio/upload?draft_id=12345678901"],
            ["2026-12-12", "1:00 PM", "Core", "Reserved · pilot unresolved", "Pilot 1818181818181818181"],
            ["2026-12-12", "4:00 PM", "Core", "Open · native gap verified", None],
        ]
        normalized = blocking_records(queue, calendar, [draft])
        self.assertEqual(len(normalized), 4)
        self.assertEqual(normalized[1]["native_id"], "1919191919191919191")
        self.assertEqual(normalized[2]["state"], "private_draft")
        self.assertTrue(normalized[3]["occupies_slot"])
        self.assertTrue(matches_media_row(queue, {**draft, "queue_row": 6, "filename": "a.mp4",
                                                "offer_id": "8391", "caption": "Caption"}))
        bad = blocking_records(queue, calendar, [{**draft, "approved_sha256": "wrong"}])
        self.assertNotIn("state", bad[2])
        self.assertTrue(bad[2]["occupies_slot"])
