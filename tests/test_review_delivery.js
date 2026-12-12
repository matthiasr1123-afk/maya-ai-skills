const assert = require("node:assert/strict");
const test = require("node:test");
const {createHash} = require("node:crypto");
const {existsSync} = require("node:fs");
const {join} = require("node:path");
const scripts = existsSync(join(__dirname, "../scripts/maya_live_workspace.js")) ? "../scripts" : "../bin";
const {mayaLiveWorkspace} = require(scripts + "/maya_live_workspace.js");
const {mayaCreativeGuard} = require(scripts + "/maya_creative_guard.js");

const pin = {id: "maya-creative-integrity", version: 1,
    sha256: "3215433599594d3ce8eefa47e5f75241b06606263888565291c4fa4897b29e06"};
const approved = "1NNuxBGpg0p250bT_KB5sMOn56T12miMc";
const reviewed = "1REmnGExLLF1exP8ipzMPt3H6OEaZXhsc";
const spreadsheetId = "1SbUqvXPwUEn02goR2ps2plWaZaL5_a5NpFjCWR2rK1U";
const spec = {queue_row: 20, review_row: 12, predecessor_id: "old", predecessor_sha256: "a".repeat(64),
    review_id: "reviewed", review_sha256: "b".repeat(64)};
const caption = "Preserve the exact caption.\n#Original";
const hashText = text => createHash("sha256").update(text).digest("hex");
const cell = text => ({formattedValue: text, userEnteredValue: {stringValue: text}});
const fileUrl = id => "https://drive.google.com/file/d/" + id + "/view";

function fixture() {
    const cells = (length, data) => Array.from({length}, (_, index) => index in data ? cell(data[index]) : {});
    const q = cells(23, {2: caption, 3: "Old hook", 8: "Held · verify exact offer", 10: "old.mp4",
        11: fileUrl("old"), 12: "old", 13: spec.predecessor_sha256, 20: "Original history"});
    const r = cells(14, {1: "Serif v3", 2: "♥ribbed flares♥ / a closer look", 3: caption, 4: fileUrl("caption"),
        5: fileUrl("reviewed"), 6: "reviewed", 7: spec.review_sha256, 9: "old", 10: spec.predecessor_sha256,
        11: "1234567890", 12: "Creative ready · Publishing HOLD",
        13: "Posting Queue row 20.\nRaw fixture.mp4 SHA-256 " + "c".repeat(64)
            + ". Decoded all 132 export frames, visually checked the full timeline and typography. "
            + "Exact saved caption preserved, SHA-256 " + hashText(caption) + ". MP4 and caption hashes matched Drive."});
    const qh = cells(23, {2: "Post caption", 3: "Existing hook", 8: "Posting status", 9: "Offer ID",
        10: "Approved filename", 11: "Exact Drive link", 12: "Drive file ID", 13: "Approved SHA-256",
        20: "Acceptance evidence and blocker", 21: "Independent QC", 22: "Dec 11 QC evidence"});
    const rh = cells(14, {1: "Hook treatment", 2: "Hook text", 3: "Individual caption", 4: "Caption file",
        5: "Review MP4", 6: "Review Drive file ID", 7: "Review SHA-256", 9: "Source Drive file ID",
        10: "Source SHA-256", 11: "Exact offer ID", 12: "Review status", 13: "QC"});
    const grid = (row, values) => ({startRow: row - 1, rowData: [{values}]});
    const book = {spreadsheetId, sheets: [
        {properties: {sheetId: 1002254428, title: "Posting Queue"}, data: [grid(5, qh), grid(20, q)]},
        {properties: {sheetId: 12112026, title: "Auto-Edit Review"}, data: [grid(1, rh), grid(12, r)]},
    ]};
    const files = new Map([
        ["old", {id: "old", title: "old.mp4", size: "10", mime_type: "video/mp4",
            sha256_checksum: spec.predecessor_sha256, parent_ids: [approved]}],
        ["reviewed", {id: "reviewed", title: "approved-v3.mp4", size: "22", mime_type: "video/mp4",
            sha256_checksum: spec.review_sha256, parent_ids: [reviewed]}],
        ["caption", {id: "caption", title: "caption.txt", size: "50", mime_type: "text/plain",
            sha256_checksum: hashText(caption), parent_ids: [reviewed]}],
    ]);
    const transaction = new Map();
    const journal = {read: async key => transaction.get(key) ?? null, compareSet: async (key, expected, next) => {
        if (JSON.stringify(transaction.get(key) ?? null) !== JSON.stringify(expected)) return false;
        transaction.set(key, structuredClone(next));
        return true;
    }};
    const counts = {copies: 0, writes: 0, rows: 0};
    const faults = {lossCopy: false, lossSheet: false, changeOnRead: null};
    const ok = value => ({structuredContent: structuredClone(value)});
    const connectors = {
        mcp__codex_apps__google_drive_get_spreadsheet_cells: async () => {
            if (++counts.rows === faults.changeOnRead) q[8] = cell("Reserved · private Studio draft 9876543210");
            return ok(book);
        },
        mcp__codex_apps__google_drive_get_spreadsheet_range: async () => ok({values: []}),
        mcp__codex_apps__google_drive_get_file_metadata: async ({fileId}) => ok(files.get(fileId)),
        mcp__codex_apps__google_drive_list_folder_page: async () =>
            ok({files: [...files.values()].filter(f => f.parent_ids.includes(approved))}),
        mcp__codex_apps__google_drive_copy_file: async ({new_title, url, parent_folder}) => {
            assert.equal(url, fileUrl("reviewed"));
            assert.equal(parent_folder, approved);
            counts.copies++;
            const original = files.get("reviewed");
            files.set("new-copy", {...original, id: "new-copy", title: new_title, parent_ids: [approved]});
            if (faults.lossCopy) throw Error("Lost copy reply");
            return ok({id: "new-copy", success: true});
        },
        mcp__codex_apps__google_drive_batch_update_spreadsheet: async ({requests}) => {
            counts.writes++;
            for (const {updateCells} of requests) {
                assert.equal(updateCells.start.sheetId, 1002254428);
                assert.equal(updateCells.start.rowIndex, 19);
                const {userEnteredValue, note} = updateCells.rows[0].values[0];
                const index = updateCells.start.columnIndex;
                if (userEnteredValue) q[index] = cell(userEnteredValue.stringValue);
                if (note) q[index].note = note;
            }
            if (faults.lossSheet) throw Error("Lost Sheets reply");
            return ok({spreadsheetId});
        },
    };
    const open = () => mayaLiveWorkspace(connectors, {allowWrites: true, integrity: mayaCreativeGuard(),
        journal, hashText, verifyRawVideo: async filename => {
            assert.equal(filename, "fixture.mp4");
            return "c".repeat(64);
        }, creativePolicy: pin});
    return {q, r, files, counts, faults, transaction, open};
}

test("production aliases, exact Drive copy and Queue history pass end to end", async () => {
    const fx = fixture();
    const api = fx.open();
    assert.equal((await api.deliverReviewed(spec)).action, "proposed_delivery");
    const got = await api.deliverReviewed(spec, {preview: false});
    assert.equal(got.id, "new-copy");
    assert.equal(got.sha256, spec.review_sha256);
    assert.equal(got.parent_id, approved);
    assert.deepEqual(fx.files.get("reviewed").parent_ids, [reviewed]);
    assert.deepEqual(fx.files.get("old").parent_ids, [approved]);
    assert.equal(fx.q[21].formattedValue, "HOLD");
    assert.equal(fx.q[3].formattedValue, "ribbed flares / a closer look");
    assert.match(fx.q[20].formattedValue, /Original history/);
    assert.match(fx.q[22].note, /prior Drive old/);
    fx.q[22].note = "V2 creative handoff: {\"drive_id\":\"old\"}\n" + fx.q[22].note;
    const readback = await fx.open().deliverReviewed(spec, {preview: false, includeHandoff: true});
    assert.equal(readback.action, "already_delivered");
    assert.equal(readback.queue_handoff.drive_id, "new-copy");
    assert.equal(readback.queue_handoff.publishing_status, "HOLD");
    assert.equal(readback.queue_handoff.source_sha256, "c".repeat(64));
    assert.notEqual(readback.queue_handoff.source_sha256, hashText(caption));
    assert.notEqual(readback.queue_handoff.source_sha256, spec.review_sha256);
    assert.equal(fx.counts.copies, 1);
    assert.equal(fx.counts.writes, 1);
});

test("only the corrupt caption-as-source receipt is repaired without changing queue values", async () => {
    const fx = fixture();
    const api = fx.open();
    const got = await api.deliverReviewed(spec, {preview: false, includeHandoff: true});
    const bad = got.queue_handoff;
    bad.source_sha256 = hashText(caption);
    bad.asset_id = "source-" + bad.source_sha256;
    const approval = bad.creative_approval;
    Object.assign(approval.content, {asset_id: bad.asset_id, source_sha256: bad.source_sha256});
    approval.final_export_qc.binding_sha256 = await mayaCreativeGuard().hash(approval.content);
    const key = [...fx.transaction.keys()][0];
    fx.transaction.get(key).queue_handoff = structuredClone(bad);
    const prefix = "V2 creative handoff: ";
    const lines = fx.q[22].note.split("\n");
    fx.q[22].note = lines.map(line => line.startsWith(prefix) ? prefix + JSON.stringify(bad) : line).join("\n");
    const values = fx.q.map(c => c.formattedValue);
    await assert.rejects(api.deliverReviewed(spec), /exact verified repair/);
    const repaired = await api.deliverReviewed(spec, {preview: false, repairSource: true, includeHandoff: true});
    assert.equal(repaired.queue_handoff.source_sha256, "c".repeat(64));
    assert.equal(fx.transaction.get(key).queue_handoff.source_sha256, "c".repeat(64));
    assert.deepEqual(fx.q.map(c => c.formattedValue), values);
    await api.deliverReviewed(spec, {preview: false, repairSource: true});
    assert.equal(fx.counts.copies, 1);
    assert.equal(fx.counts.writes, 2);
});

test("follow-up review records bind the independently verified source MP4 and reject a caption masquerading as it", async () => {
    const fx = fixture();
    const prose = "Dec 11 PT · Showcase recheck Q20.\nRaw fixture.mp4 SHA-256 " + "c".repeat(64)
        + ". Full decode of 132 frames, visually reviewed across 5.50 s, caption preserved. "
        + "Frame comparison outside hook band minimum SSIM 0.99129. Caption SHA-256 " + hashText(caption)
        + ". Both uploaded hashes matched Drive. Publishing remains on hold.";
    fx.r[13] = cell(prose);
    fx.q[8] = cell("Creative ready · Publishing HOLD");
    assert.equal((await fx.open().deliverReviewed(spec)).action, "proposed_delivery");
    fx.r[13] = cell(prose.replace("c".repeat(64), hashText(caption)));
    await assert.rejects(fx.open().deliverReviewed(spec, {preview: false}), /Full creative QC/);
    fx.r[13] = cell(prose.replace("c".repeat(64), "d".repeat(64)));
    await assert.rejects(fx.open().deliverReviewed(spec, {preview: false}), /Original source MP4 bytes disagree/);
    assert.equal(fx.counts.copies, 0);
});

test("unknown review variants and concurrent reservations fail before copying", async () => {
    for (const [col, invalid] of [[12, "Creative ready · draft, not approved"], [1, "Serif v4"]]) {
        const fx = fixture();
        fx.r[col] = cell(invalid);
        await assert.rejects(fx.open().deliverReviewed(spec, {preview: false}), /recognized approved/i);
        assert.equal(fx.counts.copies, 0);
    }
    const fx = fixture();
    fx.faults.changeOnRead = 2;
    await assert.rejects(fx.open().deliverReviewed(spec, {preview: false}), /changed before the Drive copy/);
    assert.equal(fx.counts.copies, 0);
});

test("lost Drive and Sheet replies resume without duplicating delivery", async () => {
    const fx = fixture();
    fx.faults.lossCopy = true;
    fx.faults.lossSheet = true;
    await assert.rejects(fx.open().deliverReviewed(spec, {preview: false}), /Lost copy reply/);
    assert.equal(fx.counts.writes, 0);
    await assert.rejects(fx.open().deliverReviewed(spec, {preview: false}), /Lost Sheets reply/);
    assert.equal((await fx.open().deliverReviewed(spec, {preview: false})).action, "already_delivered");
    assert.equal(fx.counts.copies, 1);
    assert.equal(fx.counts.writes, 1);
    assert.equal([...fx.transaction.values()][0].stage, "complete");
});

test("same-byte duplicates and protected predecessors are never copied or overwritten", async () => {
    const duplicate = fixture();
    duplicate.files.set("similar-name", {...duplicate.files.get("reviewed"), id: "similar-name",
        title: "different-name.mp4", parent_ids: [approved]});
    await assert.rejects(duplicate.open().deliverReviewed(spec, {preview: false}), /filename/);
    assert.equal(duplicate.counts.copies, 0);
    for (const status of ["Scheduled · native post 123", "Published", "Reserved", "Held · native failure"]) {
        const fx = fixture();
        fx.q[8] = cell(status);
        await assert.rejects(fx.open().deliverReviewed(spec, {preview: false}), /Preserve/);
        assert.equal(fx.counts.writes, 0);
    }
});
