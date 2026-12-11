const assert = require("node:assert/strict");
const test = require("node:test");
const {existsSync} = require("node:fs");
const {join} = require("node:path");
const scripts = join(__dirname, "../scripts/maya_studio.js");
const {mayaStudio} = require(existsSync(scripts) ? scripts : "../bin/maya_studio.js");

const checked = {
    validate: async () => {},
    requirePreviewCapability: () => {},
    verifyUpload: async () => {},
    verifyPreview: async () => ({evidence: "fixture"}),
};

test("private draft reopens by native ID and requires exact time and captions", async () => {
    const manifest = {caption: "Exact caption", target_at: "2026-12-13T13:00:00-08:00"};
    let opened;
    const observed = {...manifest, draft_id: "12345678900", draft_private: true,
        draft_reopened: true, time_picker_closed: true, timeline_saved: true,
        preview_caption: "Exact caption"};
    const studio = mayaStudio({}, {
        navigateDedicated: async url => {opened = url;},
        composer: async () => observed,
    }, checked);
    assert.deepEqual(await studio.openDraft(manifest, "12345678900"),
        {...observed, creative_preview: {evidence: "fixture"}});
    assert.match(opened, /draft_id=12345678900/);
    observed.time_picker_closed = false;
    await assert.rejects(studio.openDraft(manifest, "12345678900"), /incomplete/);
});

test("submit depends on client policy and a unique final button", async () => {
    const manifest = {caption: "Exact caption", target_at: "2099-12-13T13:00:00-08:00"};
    const intent = {action: "submit_once", intent: "checkpoint", draft_id: "12345678900", manifest,
        manifest_sha256: "fixture", qc: {decision: "pass", draft_id: "12345678900", manifest_sha256: "fixture"}};
    let confirmation = false;
    let hits = [];
    let controls = "20 button Schedule";
    const studio = mayaStudio({
        click: async index => hits.push(index),
        getAXState: async () => controls,
    }, {
        composer: async () => ({...manifest, time_picker_closed: true, timeline_saved: true,
            preview_caption: manifest.caption}),
        assertExactOpenDraft: async () => true,
        assertFinalConfirmationControl: async () => confirmation,
    }, checked);
    await assert.rejects(studio.submit({...intent, qc: null}), /QC PASS/);
    await assert.rejects(studio.submit(intent), /confirmation unavailable/);
    assert.deepEqual(hits, []);
    confirmation = true;
    controls = "20 button Schedule\n25 button Schedule";
    await assert.rejects(studio.submit(intent), /Expected one/);
    assert.deepEqual(hits, []);
    controls = "20 button Schedule";
    await studio.submit(intent);
    assert.deepEqual(hits, [20]);
    await assert.rejects(studio.submit(intent), /already used/);
    assert.deepEqual(hits, [20]);
});

test("only matching settled native IDs survive refresh", async () => {
    let state = "processing";
    const calls = [];
    const studio = mayaStudio({}, {
        postsRow: async (_manifest, known, {refresh}) => {
            calls.push({known, refresh});
            return {post_id: "19191919", native_state: state};
        },
    });
    assert.equal(await studio.observe({}), null);
    assert.equal(calls.length, 1);
    state = "scheduled";
    const receipt = await studio.observe({});
    assert.deepEqual(calls.at(-1), {known: "19191919", refresh: true});
    assert.equal(receipt.first_post_id, receipt.post_id);
    assert.equal(receipt.refreshed, true);
});
