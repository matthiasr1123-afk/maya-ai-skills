"""The private path shares the scheduler checkpoint without granting publication."""
from copy import deepcopy
import unittest

import test_schedule
from maya_creative_policy import digest
from maya_handoff import APPROVED, REVIEW_SCHEMA, reconcile_revisions
from maya_schedule import UNTIMED_PRIVATE_DRAFT

QUEUE = ["Post caption", "Posting status", "Offer ID", "Approved filename", "Drive file ID", "Approved SHA-256"]
REVIEW = ["Hook treatment", "Hook text", "Individual caption", "Review Drive file ID", "Review SHA-256",
          "Source Drive file ID", "Source SHA-256", "Exact offer ID", "Review status"]
STAMP = test_schedule.STAMP


def qa_row(candidate, status="Ready"):
    return [candidate["caption"], status, candidate["offer_id"], candidate["filename"],
            candidate["drive_id"], candidate["approved_sha256"]]


def drive(candidate, parent=APPROVED):
    return {"id": candidate["drive_id"], "title": candidate["filename"],
            "sha256_checksum": candidate["approved_sha256"], "mime_type": "video/mp4", "parent_ids": [parent]}


class UntimedTest(unittest.TestCase):
    def setUp(self):
        fixture = test_schedule.SchedulerTest()
        fixture.setUp()
        self.fixture = fixture
        self.addCleanup(fixture.doCleanups)
        self.call = fixture.call
        self.request = fixture.request
        self.request.update(mode=UNTIMED_PRIVATE_DRAFT, count=1)
        self.request.pop("hq")
        self.request["snapshot"].pop("capacity")
        self.candidate = self.request["candidates"][0]
        self.request["candidates"] = [self.candidate]
        self.candidate.update(terms=None, approval_mode=None, hook="Hook / 1")
        approval = self.candidate["creative_approval"]
        approval["content"]["disclosure"] = None
        approval["final_export_qc"]["binding_sha256"] = digest(approval["content"])
        self.request["snapshot"].update(sheet_queue=[QUEUE, qa_row(self.candidate)], sheet_review=[REVIEW],
                                        drive_inventory={self.candidate["drive_id"]: drive(self.candidate)})

    def begin(self, **changes):
        step = self.call("status")["next"]
        m = step["manifest"]
        variant = {"variant": m["variant"], "offer_id": m["offer_id"], "in_stock": True,
                   "purchasable": True, "stock": 4, "checked_at": STAMP, "evidence": "Exact fixture SKU"}
        favorite = {"sound_title": m["sound_title"], "sound_artist": m["sound_artist"], "favorite": True,
                    "commercially_cleared": True, "checked_at": STAMP, "evidence": "Saved commercial fixture"}
        fields = {"action": "begin_prepare", "item": 0, "manifest_sha256": step["manifest_sha256"],
                  "variant_evidence": variant, "sound_evidence": favorite, **changes}
        event = self.fixture.ready(**fields)
        event.pop("slot_open")
        return self.call("begin", event)

    def test_no_slot_or_publication_clearance_needed_and_sheet_restart_keeps_hold(self):
        self.call("reserve", self.request)
        token = self.begin()
        m = token["manifest"]
        self.assertIsNone(m["target_at"])
        self.assertIsNone(m["calendar_row"])
        self.assertEqual(m["publishing_status"], "HOLD")
        draft_id = "1627930000001"
        observed = {key: m[key] for key in test_schedule.COMPOSER}
        observed.update(draft_id=draft_id, untimed=True, timeline_saved=True, draft_private=True,
                        draft_reopened=True, preview_caption=m["caption"],
                        creative_preview=self.fixture.creative_readback(m, draft_id))
        event = {"item": 0, "intent": token["intent"], "kind": "draft", "checked_at": STAMP,
                 "readback": observed, "prepared_by": "test reviewer"}
        forged = deepcopy(event)
        forged["readback"]["target_at"] = test_schedule.TARGETS[0]
        with self.assertRaisesRegex(ValueError, "Private draft readback"):
            self.call("observe", forged)
        self.call("observe", event)
        self.assertEqual(self.call("status")["next"]["action"], "reserve_private_queue")
        with self.assertRaisesRegex(ValueError, "cannot enter publishing approval"):
            self.call("approve", {})
        observed_queue = {key: m[key] for key in ("queue_row", "drive_id", "approved_sha256", "filename",
                                                  "caption", "offer_id", "target_at", "calendar_row")}
        observed_queue.update(draft_id=draft_id, publishing_status="HOLD", drive_parent=APPROVED)
        with self.assertRaisesRegex(ValueError, "publishing HOLD"):
            self.call("observe", {**event, "kind": "private_reserved", "readback": {
                **observed_queue, "publishing_status": "PASS"}})
        self.call("observe", {**event, "kind": "private_reserved", "readback": observed_queue})
        final = self.call("status")
        self.assertEqual(final["next"]["action"], "private_preparation_complete")
        self.assertEqual(final["batch"]["items"][0]["publishing_status"], "HOLD")
        with self.assertRaises(ValueError):
            self.call("begin", {"action": "begin_submit", "item": 0})
        another = {**self.request, "batch_id": "another"}
        plan = test_schedule.run(self.fixture.root, "plan", event=another, at=test_schedule.NOW)
        self.assertEqual(plan["items"], [])
        self.assertIn("Reserved", plan["holds"][0]["reason"])

    def test_review_copy_with_publishing_hold_is_selectable_for_untimed_preparation(self):
        candidate = self.candidate
        snapshot = self.request["snapshot"]
        reviewed = {**candidate, "drive_id": "review-original"}
        snapshot["drive_inventory"][reviewed["drive_id"]] = drive(reviewed, REVIEW_SCHEMA["review_folder"])
        snapshot["sheet_review"].append(["Outlined v3", "Hook / 1  ♡", candidate["caption"],
            reviewed["drive_id"], candidate["approved_sha256"], "predecessor", "b" * 64,
            candidate["offer_id"], "Creative ready · Publishing HOLD"])
        snapshot["sheet_queue"][1] = qa_row(candidate, REVIEW_SCHEMA["delivery_status"])
        candidate["publishing_status"] = "HOLD"
        self.assertEqual(reconcile_revisions(snapshot["sheet_queue"], snapshot["sheet_review"],
            snapshot["drive_inventory"])[6]["status"], "current_approved_revision")
        plan = self.call("plan", self.request)
        self.assertEqual(len(plan["items"]), 1, plan)

        snapshot["records"].append({"drive_id": candidate["drive_id"], "state": "private_draft"})
        plan = self.call("plan", self.request)
        self.assertFalse(plan["items"])
        self.assertIn("Reserved", plan["holds"][0]["reason"])

    def test_sold_out_or_missing_exact_variant_blocks_private_intent(self):
        self.call("reserve", self.request)
        for evidence in ({}, {"variant": self.candidate["variant"], "offer_id": self.candidate["offer_id"],
                            "in_stock": True, "stock": 0, "purchasable": True,
                            "checked_at": STAMP, "evidence": "Sold out fixture"}):
            with self.assertRaisesRegex(ValueError, "in-stock"):
                self.begin(variant_evidence=evidence)
        with self.assertRaisesRegex(ValueError, "commercial Favorite"):
            self.begin(sound_evidence={})
        self.assertEqual(self.call("status")["next"]["action"], "begin_prepare")

    def test_existing_duplicate_reservation_or_missing_hooks_do_not_create_an_item(self):
        self.request["snapshot"]["sheet_queue"][1] = qa_row(
            self.candidate, "Reserved · verified private Studio draft 1627930000002 · untimed")
        self.assertEqual(self.call("plan", self.request)["items"], [])
        self.request["snapshot"]["sheet_queue"][1] = qa_row(self.candidate)
        approval = self.candidate["creative_approval"]
        approval["content"]["visible_text"] = ["Legacy one-line hook"]
        approval["final_export_qc"].update(visible_text=["Legacy one-line hook"],
                                           binding_sha256=digest(approval["content"]))
        plan = self.call("plan", self.request)
        self.assertEqual(plan["items"], [])
        self.assertIn("authorized visible text", plan["holds"][0]["reason"])

    def test_timed_path_cannot_consume_publishing_hold(self):
        separate = test_schedule.SchedulerTest()
        separate.setUp()
        self.addCleanup(separate.doCleanups)
        separate.request["candidates"] = [separate.request["candidates"][0]]
        separate.request["candidates"][0]["publishing_status"] = "HOLD"
        plan = separate.call("plan", separate.request)
        self.assertFalse(plan["items"])
        self.assertIn("Publishing HOLD", plan["holds"][0]["reason"])


class RevisionTest(unittest.TestCase):
    def setUp(self):
        self.old = {"drive_id": "original", "approved_sha256": "a"*64, "caption": "Old",
                    "filename": "old.mp4", "offer_id": "11111111"}
        self.new = {**self.old, "drive_id": "successor", "approved_sha256": "b"*64,
                    "filename": "new.mp4", "caption": "Approved caption"}
        self.rev = ["Outlined", "First / Second", self.new["caption"], self.new["drive_id"],
                    self.new["approved_sha256"], self.old["drive_id"], self.old["approved_sha256"],
                    self.old["offer_id"], "Visual approved · Publishing HOLD"]
        self.inventory = {file["drive_id"]: drive(file) for file in (self.new, self.old)}

    def decision(self, row=None, native=()):
        return reconcile_revisions([QUEUE, row or qa_row(self.old)], [REVIEW, self.rev], self.inventory, native)[6]

    def test_stale_and_current_revisions_are_distinct_and_exact(self):
        proposed = self.decision()
        self.assertEqual(proposed["status"], "pending_exact_queue_revision")
        self.assertEqual(proposed["review_sha256"], self.new["approved_sha256"])
        self.assertEqual(self.decision(qa_row(self.new))["status"], "current_approved_revision")
        stale = {**self.old, "approved_sha256": "c"*64}
        self.assertEqual(self.decision(qa_row(stale))["status"], "stale_source_revision")
        self.rev[1] = "Legacy only"
        self.assertEqual(self.decision()["status"], "missing_approved_two_line_hook")

    def test_scheduled_file_remaining_in_approved_and_reserved_sources_are_preserved(self):
        scheduled = qa_row(self.old, "Scheduled · native post 7717963922925554958")
        self.assertEqual(self.decision(scheduled)["status"], "scheduled_in_approved")
        reserved = qa_row(self.old, "Reserved · verified private Studio draft 1627930000001")
        self.assertEqual(self.decision(reserved)["status"], "preserve_existing_reservation")
        pending = [{"drive_id": self.old["drive_id"], "state": "private_draft"}]
        self.assertEqual(self.decision(qa_row(self.new), pending)["status"], "preserve_existing_reservation")
