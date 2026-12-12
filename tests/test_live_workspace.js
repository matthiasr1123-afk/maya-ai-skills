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

test("untimed private reservation reads and writes only the exact queue row", async () => {
    const privateManifest = {...manifest, mode: "UNTIMED_PRIVATE_DRAFT", publishing_status: "HOLD",
        target_at: null, calendar_row: null};
    const base = fixture();
    base.q.values[8] = base.cell("Ready · untimed private preparation · Publishing HOLD");
    base.q.values[21] = base.cell("HOLD");
    const timedCells = base.tools.mcp__codex_apps__google_drive_get_spreadsheet_cells;
    const writes = [];
    base.tools.mcp__codex_apps__google_drive_get_spreadsheet_cells = async params => {
        assert.deepEqual(params.ranges, ["'Posting Queue'!A5:W5", "'Posting Queue'!A9:W9"]);
        const result = await timedCells({...params, ranges: [...params.ranges,
            "'Posting Calendar'!A5:F5", "'Posting Calendar'!A13:F13"]});
        result.structuredContent.sheets = result.structuredContent.sheets.slice(0, 1);
        return result;
    };
    base.tools.mcp__codex_apps__google_drive_batch_update_spreadsheet = async ({requests}) => {
        writes.push(...requests);
        assert.equal(requests.length, 1);
        if (requests[0].findReplace) {
            const check = requests[0].findReplace;
            assert.equal(check.find, check.replacement);
            assert.deepEqual(check.range, {sheetId: 1002254428, startRowIndex: 8, endRowIndex: 9,
                startColumnIndex: 8, endColumnIndex: 9});
            return {structuredContent: {spreadsheetId, replies: [{findReplace: {occurrencesChanged: 1}}]}};
        }
        const update = requests[0].updateCells;
        assert.deepEqual(update.start, {sheetId: 1002254428, rowIndex: 8, columnIndex: 8});
        base.q.values[8] = base.cell(update.rows[0].values[0].userEnteredValue.stringValue);
        return {structuredContent: {spreadsheetId}};
    };
    const adapter = mayaLiveWorkspace(base.tools, {allowWrites: true});
    const observed = {...privateManifest, draft_private: true, draft_reopened: true, untimed: true};
    const result = await adapter.reserveDraft(privateManifest, observed);
    assert.equal(result.calendar_row, null);
    assert.equal(result.publishing_status, "HOLD");
    assert.match(base.q.values[8].formattedValue, /untimed · Publishing HOLD/);
    await adapter.reserveDraft(privateManifest, observed);
    assert.equal(writes.length, 1);
    await assert.rejects(adapter.recordQC(privateManifest, {}, "ignored"), /cannot write publication clearance/);

    // Production-private permissions authorize this exact row without general writes.
    const ready = "Ready · untimed private preparation · Publishing HOLD";
    base.q.values[8] = base.cell(ready);
    const scoped = {...privateManifest, account: "@maya._.finds", variant: "Oatstone Beige · regular · S",
        sound_title: "Favorite", sound_artist: "Artist", commercial_label: "Paid partnership",
        ai_label: "Creator labeled as AI-generated", anchor: "Verified product"};
    const visible_text = ["First", "Second"];
    const binding = "creative-fixture";
    const workspace = mayaLiveWorkspace(base.tools, {privateReservation: scoped,
        integrity: {validate: async () => ({binding, content: {visible_text}})}});
    assert.equal((await workspace.preflightPrivateReservation(scoped)).queue_row, scoped.queue_row);
    assert.equal(base.q.values[8].formattedValue, ready);
    await assert.rejects(workspace.reserveDraft({...scoped, drive_id: "other"}, observed), /outside its scope/);
    await assert.rejects(workspace.reserveDraft(scoped, observed), /native creative/);
    const native = {...observed, ...scoped, timeline_saved: true, preview_caption: scoped.caption,
        creative_preview: {draft_id: scoped.draft_id, checked_at: new Date().toISOString(), creative_binding: binding,
            full_playback: true, footage_matches: true, studio_text_layers: 0, visible_text}};
    assert.equal((await workspace.reserveDraft(scoped, native)).publishing_status, "HOLD");
    assert.equal(writes.length, 3);
    await assert.rejects(workspace.uploadApproved({}, {}), /disabled/);
});

test("exact Auto-Edit revision preview and simulated promotion preserve the source lineage", async () => {
    const fx = fixture();
    const successor = {...manifest, mode: "UNTIMED_PRIVATE_DRAFT", target_at: null, calendar_row: null,
        publishing_status: "HOLD", drive_id: "new-file", approved_sha256: "b".repeat(64),
        filename: "new.mp4", hook: "First / Second", creative_approval: {content: {profile: "outlined"}}};
    const proposal = {status: "pending_exact_queue_revision", queue_row: manifest.queue_row, review_row: 2,
        current_drive_id: manifest.drive_id, current_sha256: manifest.approved_sha256, hook: successor.hook,
        review_drive_id: successor.drive_id, review_sha256: successor.approved_sha256,
        review_filename: successor.filename, caption: successor.caption, offer_id: successor.offer_id};
    const clearance = {native_clear: true, checked_at: new Date().toISOString(),
        source_sha256: proposal.current_sha256, approved_sha256: successor.approved_sha256};
    const reviewHeader = {1: "Hook treatment", 2: "Hook text", 3: "Individual caption",
        6: "Review Drive file ID", 7: "Review SHA-256", 9: "Source Drive file ID", 10: "Source SHA-256",
        11: "Exact offer ID", 12: "Review status"};
    const reviewRow = {1: "Outlined", 2: successor.hook, 3: successor.caption, 6: successor.drive_id,
        7: successor.approved_sha256, 9: manifest.drive_id, 10: manifest.approved_sha256,
        11: successor.offer_id, 12: "Visual approved · Publishing HOLD"};
    const grid = data => ({values: Array.from({length: 14}, (_, i) => fx.cell(data[i] ?? ""))});
    const read = fx.tools.mcp__codex_apps__google_drive_get_spreadsheet_cells;
    fx.tools.mcp__codex_apps__google_drive_get_spreadsheet_cells = async params => {
        assert.deepEqual(params.ranges, ["'Posting Queue'!A5:W5", "'Posting Queue'!A9:W9",
            "'Auto-Edit Review'!A1:N1", "'Auto-Edit Review'!A2:N2"]);
        const result = await read({...params, ranges: ["'Posting Queue'!A5:W5", "'Posting Queue'!A9:W9",
            "'Posting Calendar'!A5:F5", "'Posting Calendar'!A13:F13"]});
        result.structuredContent.sheets.push({properties: {title: "Auto-Edit Review", sheetId: 12112026},
            data: [{startRow: 0, rowData: [grid(reviewHeader), grid(reviewRow)]}]});
        return result;
    };
    fx.tools.mcp__codex_apps__google_drive_get_file_metadata = async ({fileId}) => ({
        structuredContent: {id: fileId, title: successor.filename, sha256_checksum: successor.approved_sha256,
            mime_type: "video/mp4", parent_ids: [approved]},
    });
    let writes = 0;
    fx.tools.mcp__codex_apps__google_drive_batch_update_spreadsheet = async ({requests}) => {
        writes++;
        for (const {updateCells} of requests) {
            assert.equal(updateCells.start.sheetId, 1002254428);
            fx.q.values[updateCells.start.columnIndex] = fx.cell(updateCells.rows[0].values[0].userEnteredValue.stringValue);
        }
        return {structuredContent: {spreadsheetId}};
    };
    const integrity = {validate: async (_m, options) => assert.equal(options.privateDraft, true)};
    const adapter = mayaLiveWorkspace(fx.tools, {allowWrites: true, integrity});
    await assert.rejects(adapter.reconcileRevision(proposal, successor, clearance), /Preserve/);
    fx.q.values[8] = fx.cell("Ready");
    const prepared = await adapter.reconcileRevision(proposal, successor, clearance);
    assert.equal(prepared.action, "proposed");
    assert.equal(fx.q.values[12].formattedValue, manifest.drive_id);
    assert.equal(writes, 0);
    await assert.rejects(mayaLiveWorkspace(fx.tools, {integrity})
        .reconcileRevision(proposal, successor, clearance, {preview: false}), /writes are disabled/);
    assert.equal((await adapter.reconcileRevision(proposal, successor, clearance, {preview: false})).action,
        "verified_current");
    assert.equal(fx.q.values[12].formattedValue, successor.drive_id);
    assert.match(fx.q.values[20].formattedValue, new RegExp(manifest.approved_sha256));
    assert.equal((await adapter.reconcileRevision(proposal, successor, clearance, {preview: false})).action,
        "already_current");
    assert.equal(writes, 1);
});
