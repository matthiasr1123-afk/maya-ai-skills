const assert = require("node:assert/strict");
const test = require("node:test");
const {existsSync} = require("node:fs");
const {join} = require("node:path");
const scripts = join(__dirname, "../scripts/maya_live_workspace.js");
const {mayaLiveWorkspace} = require(existsSync(scripts) ? scripts : "../bin/maya_live_workspace.js");

const spreadsheetId = "1SbUqvXPwUEn02goR2ps2plWaZaL5_a5NpFjCWR2rK1U";
const approved = "1NNuxBGpg0p250bT_KB5sMOn56T12miMc";
const scheduled = "1pRu-b7booavn_jCeLSmiwPsrIO7xGqoN";
const manifest = {draft_id: "12345678900", drive_id: "file-1", filename: "approved.mp4",
    approved_sha256: "a".repeat(64), offer_id: "111122223333", caption: "First line\n#SecondLine",
    target_at: "2026-12-12T10:00:00-08:00", queue_row: 9, calendar_row: 13};
const plan = {from_parent: approved, expected: {...manifest, post_id: "999999980000",
    queue_status: "scheduled", calendar_status: "scheduled", drive_parent: scheduled}};

function fixture() {
    const cell = text => ({formattedValue: text, userEnteredValue: {stringValue: text}});
    const row = entries => ({values: Array.from({length: 23}, (_, index) =>
        index in entries ? cell(entries[index]) : {})});
    const qHead = row({2: "Post caption", 8: "Posting status", 9: "Offer ID", 10: "Approved filename",
        12: "Drive file ID", 13: "Approved SHA-256", 20: "Acceptance evidence and blocker", 21: "Independent QC"});
    const cHead = row({0: "Date", 1: "Time", 3: "Calendar status", 4: "Native record", 5: "Evidence / next action"});
    const draftUrl = "https://www.tiktok.com/tiktokstudio/upload?draft_id=" + manifest.draft_id;
    const q = row({2: manifest.caption, 8: "Reserved · verified private Studio draft " + manifest.draft_id
        + " · " + manifest.target_at, 9: manifest.offer_id, 10: manifest.filename, 12: manifest.drive_id,
        13: manifest.approved_sha256, 20: "Original QC evidence"});
    const c = row({0: "2026-12-12", 1: "10:00 AM", 3: "Reserved · private Studio draft awaiting approval",
        4: draftUrl, 5: "Prior failure retained"});
    c.values[4].hyperlink = draftUrl;
    const single = (n, rowData) => ({startRow: n - 1, rowData: [rowData]});
    const book = {spreadsheetId, sheets: [
        {properties: {title: "Posting Queue", sheetId: 1002254428},
            data: [single(5, qHead), single(9, q)]},
        {properties: {title: "Posting Calendar", sheetId: 1328113892},
            data: [single(5, cHead), single(13, c)]},
    ]};
    const file = {id: manifest.drive_id, mime_type: "video/mp4", title: manifest.filename,
        sha256_checksum: manifest.approved_sha256, parent_ids: [approved, "other-parent"]};
    const calls = [];
    const faults = {sheetTimeout: false, driveTimeout: false, switchAfterRead: false, sheetReads: 0};
    const ok = value => ({structuredContent: structuredClone(value)});
    const tools = {
        mcp__codex_apps__google_drive_get_spreadsheet_cells: async params => {
            calls.push("readRows");
            assert.equal(params.spreadsheet_id, spreadsheetId);
            assert.deepEqual(params.ranges, ["'Posting Queue'!A5:W5", "'Posting Queue'!A9:W9",
                "'Posting Calendar'!A5:F5", "'Posting Calendar'!A13:F13"]);
            if (++faults.sheetReads === 2 && faults.switchAfterRead) c.values[5] = cell("New QC evidence");
            return ok(book);
        },
        mcp__codex_apps__google_drive_get_file_metadata: async ({fileId}) => {
            calls.push("readDrive");
            assert.equal(fileId, manifest.drive_id);
            return ok(file);
        },
        mcp__codex_apps__google_drive_batch_update_spreadsheet: async ({requests}) => {
            calls.push("writeRows");
            assert.equal(requests.length, 5);
            for (const {updateCells} of requests) {
                const {sheetId, rowIndex, columnIndex} = updateCells.start;
                const isQueue = sheetId === 1002254428;
                assert.equal(rowIndex, isQueue ? 8 : 12);
                assert.ok((isQueue ? [8, 20] : [3, 4, 5]).includes(columnIndex));
                assert.equal(updateCells.fields, "userEnteredValue");
                (isQueue ? q : c).values[columnIndex] = cell(updateCells.rows[0].values[0].userEnteredValue.stringValue);
            }
            if (faults.sheetTimeout) throw Error("Lost reply from Sheets");
            return ok({spreadsheetId});
        },
        mcp__codex_apps__google_drive_update_file: async params => {
            calls.push("moveDrive");
            assert.deepEqual(params, {fileId: manifest.drive_id, removeParents: approved, addParents: scheduled});
            file.parent_ids = [scheduled, "other-parent"];
            if (faults.driveTimeout) throw Error("Lost reply from Drive");
            return ok({id: manifest.drive_id, success: true});
        },
    };
    return {tools, calls, q, c, file, cell, faults};
}

test("production adapter read-only mode exact-matches both reservations and Drive bytes", async () => {
    const fx = fixture();
    const api = mayaLiveWorkspace(fx.tools);
    const draft = await api.inspectDraft(manifest);
    assert.equal(draft.draft_id, manifest.draft_id);
    assert.equal(draft.approved_sha256, manifest.approved_sha256);
    await assert.rejects(api.reconcile(plan, manifest), /writes are disabled/);
    assert.ok(!fx.calls.includes("writeRows") && !fx.calls.includes("moveDrive"));
});

test("changed draft reservation, file revision, and concurrent Sheet edit block mutation", async () => {
    const fx = fixture();
    const api = mayaLiveWorkspace(fx.tools, {allowWrites: true});
    fx.file.sha256_checksum = "changed";
    await assert.rejects(api.inspectDraft(manifest), /SHA-256 changed/);
    fx.file.sha256_checksum = manifest.approved_sha256;
    const original = fx.c.values[4];
    fx.c.values[4] = fx.cell("https://www.tiktok.com/tiktokstudio/upload?draft_id=23456789001");
    await assert.rejects(api.reconcile(plan, manifest), /do not authorize/);
    fx.c.values[4] = original;
    fx.faults.sheetReads = 0;
    fx.faults.switchAfterRead = true;
    await assert.rejects(api.reconcile(plan, manifest), /changed before write/);
    assert.ok(!fx.calls.includes("writeRows") && !fx.calls.includes("moveDrive"));
});

test("same live adapter resumes from uncertain Sheets and Drive responses", async () => {
    const fx = fixture();
    fx.faults.sheetTimeout = true;
    fx.faults.driveTimeout = true;
    const freshHost = () => mayaLiveWorkspace(fx.tools, {allowWrites: true});
    await assert.rejects(freshHost().reconcile(plan, manifest), /Lost reply from Sheets/);
    assert.equal(fx.calls.filter(x => x === "moveDrive").length, 0);
    await assert.rejects(freshHost().reconcile(plan, manifest), /Lost reply from Drive/);
    const done = await freshHost().reconcile(plan, manifest);
    assert.deepEqual(done, plan.expected);
    assert.equal(fx.calls.filter(x => x === "writeRows").length, 1);
    assert.equal(fx.calls.filter(x => x === "moveDrive").length, 1);
    assert.match(fx.q.values[20].formattedValue, /Original QC evidence/);
    assert.match(fx.c.values[5].formattedValue, /Prior failure retained/);
    assert.deepEqual(fx.file.parent_ids, [scheduled, "other-parent"]);
});
