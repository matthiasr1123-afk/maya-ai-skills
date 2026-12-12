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

test("split-session private preflight rejects another challenge, asset or replay", async () => {
    const draft_id = "12345678900";
    const manifest = {mode: "UNTIMED_PRIVATE_DRAFT", filename: "approved.mp4", queue_row: 45,
        drive_id: "exact", approved_sha256: "f".repeat(64), target_at: null, calendar_row: null,
        publishing_status: "HOLD"};
    const studio = mayaStudio({}, {privateOnly: true, preflightPrivate: async () => ({private_only: true,
        schedule: false, publish: false, delete: false})}, {...checked, hash: async () => "manifest-digest"}, {
        observePlayback: async () => ({draft_id, length: 2, end_second: 1, timeline_image: [1],
            samples: [{image: [1]}, {image: [2]}]}),
    });
    const {challenge, manifest_sha256} = await studio.startPrivatePreflight(manifest, {draft_id, filename: "probe.mp4"});
    const receipt = {...manifest, challenge, manifest_sha256, private_only: true,
        checked_at: new Date().toISOString(), drive_parent: "1NNuxBGpg0p250bT_KB5sMOn56T12miMc"};
    assert.throws(() => studio.completePrivatePreflight({...receipt, challenge: "other"}), /exact live Studio preflight/);
    assert.throws(() => studio.completePrivatePreflight({...receipt, drive_id: "other"}), /exact live Studio preflight/);
    assert.equal(studio.completePrivatePreflight(receipt).queue.queue_row, 45);
    assert.throws(() => studio.completePrivatePreflight(receipt), /exact live Studio preflight/);
    await assert.rejects(studio.submit({}), /disabled/);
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
