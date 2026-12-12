const assert = require("node:assert/strict");
const test = require("node:test");
const {existsSync} = require("node:fs");
const {join} = require("node:path");
const scripts = existsSync(join(__dirname, "../scripts/maya_creative_guard.js")) ? "../scripts" : "../bin";
const {mayaCreativeGuard} = require(scripts + "/maya_creative_guard.js");
const {mayaStudio} = require(scripts + "/maya_studio.js");
const {mayaLiveWorkspace} = require(scripts + "/maya_live_workspace.js");

const pin = {id: "maya-creative-integrity", version: 1,
    sha256: "3215433599594d3ce8eefa47e5f75241b06606263888565291c4fa4897b29e06"};
async function fixture() {
    const m = {creative_policy: pin, asset_id: "fixture", source_sha256: "a".repeat(64),
        approved_sha256: "b".repeat(64), caption: "Affiliate disclosure. Exact caption",
        target_at: "2099-12-13T13:00:00-08:00", filename: "approved.mp4", path: "/tmp/approved.mp4"};
    const content = {creative_policy: pin, asset_id: m.asset_id, source_sha256: m.source_sha256,
        media_sha256: m.approved_sha256, caption: m.caption, profile: "serif",
        visible_text: ["♥Black trousers♥", "Look at the seams"], disclosure: {
            mode: "caption", text: "Affiliate disclosure.", in_video_required: false,
            compliant: true, approved_by: "Reviewer", evidence: "Exact treatment reviewed",
        }};
    const creative_binding = await mayaCreativeGuard().hash(content);
    m.creative_approval = {content, final_export_qc: {decision: "pass", binding_sha256: creative_binding,
        full_playback: true, footage_matches: true, unexpected_text_layers: 0, visible_text: content.visible_text,
        reviewer: "Export QC", evidence: "Watched throughout", checked_at: "2025-01-01T00:00:00Z"}};
    const preview = {creative_binding, visible_text: content.visible_text, studio_text_layers: 0,
        full_playback: true, footage_matches: true, evidence: "Actual preview watched",
        draft_id: "12345678900", checked_at: new Date().toISOString()};
    return {m, preview};
}

test("Studio upload entry blocks missing QC, caption changes, stale policy, and changed media before UI", async () => {
    const {m, preview} = await fixture();
    let opened = 0;
    const app = {getAXState: async () => {throw Error("No UI should be reached");}};
    const read = {openEmptyComposer: async () => {opened++;}};
    const guard = mayaCreativeGuard({verifyFile: async () => m.approved_sha256, readCreative: async () => preview});
    assert.equal((await guard.verifyUpload(m)).content.caption, m.caption);
    const studio = mayaStudio(app, read, guard);
    const prepare = manifest => studio.prepare({manifest, action: "prepare_draft", intent: "checkpoint"});
    await assert.rejects(prepare({...m, caption: m.caption + " unapproved"}), /caption/);
    await assert.rejects(prepare({...m, creative_approval: {content: m.creative_approval.content}}), /export QC/);
    await assert.rejects(prepare({...m, creative_policy: {...pin, version: 0}}), /stale/);
    const changed = mayaStudio(app, read, mayaCreativeGuard({
        verifyFile: async () => "c".repeat(64), readCreative: async () => preview,
    }));
    await assert.rejects(changed.prepare({manifest: m, action: "prepare_draft", intent: "checkpoint"}), /bytes changed/);
    assert.equal(opened, 0);
    assert.equal(studio.addText, undefined);
    assert.equal(studio.replaceVideo, undefined);
});

test("Studio rehashes again at the native file picker before Open", async () => {
    const {m, preview} = await fixture();
    let hashes = 0;
    const clicks = [];
    const snapshots = [
        "10 button Select videos", "Picker", "11 text field PathTextField",
        "11 text field PathTextField Value: " + m.path, "12 button Open, ID: OKButton\n" + m.filename,
    ];
    const guard = mayaCreativeGuard({
        verifyFile: async () => ++hashes === 1 ? m.approved_sha256 : "c".repeat(64),
        readCreative: async () => preview,
    });
    const studio = mayaStudio({getAXState: async () => snapshots.shift(), click: async index => clicks.push(index),
        pressKey: async () => {}, paste: async () => {}},
    {openEmptyComposer: async () => {}, assertSelectedFile: async () => {}}, guard);
    await assert.rejects(studio.prepare({manifest: m, action: "prepare_draft", intent: "checkpoint"}), /bytes changed/);
    assert.deepEqual(clicks, [10, 11]);
});

test("Studio final click blocks unexpected overlay and a changed caption even with a prior QC pass", async () => {
    const {m, preview} = await fixture();
    const draft = "12345678900";
    let observed = {...m, draft_id: draft, time_picker_closed: true, timeline_saved: true, preview_caption: m.caption};
    let evidence = {...preview, studio_text_layers: 1};
    const clicks = [];
    const integrity = mayaCreativeGuard({verifyFile: async () => m.approved_sha256, readCreative: async () => evidence});
    const studio = mayaStudio({click: async index => clicks.push(index), getAXState: async () => "20 button Schedule"},
    {composer: async () => observed, assertExactOpenDraft: async () => true,
        assertFinalConfirmationControl: async () => true}, integrity);
    const intent = {action: "submit_once", intent: "once", draft_id: draft, manifest: m,
        manifest_sha256: "fixture", qc: {decision: "pass", manifest_sha256: "fixture", draft_id: draft}};
    await assert.rejects(studio.submit(intent), /native text layer/);
    evidence = preview;
    observed = {...observed, caption: m.caption + " changed"};
    await assert.rejects(studio.submit(intent), /caption/);
    assert.deepEqual(clicks, []);
});

test("Drive upload cannot transmit an unverified or changed export", async () => {
    const {m} = await fixture();
    const guard = mayaCreativeGuard({verifyFile: async () => "c".repeat(64)});
    const tools = new Proxy({}, {get() {throw Error("No connector should be invoked");}});
    const workspace = mayaLiveWorkspace(tools, {allowWrites: true, integrity: guard});
    const manifest = {...m, folder_id: "1NNuxBGpg0p250bT_KB5sMOn56T12miMc"};
    const ticket = async handoff => ({action: "upload_approved_drive", intent: "a".repeat(32),
        at: new Date().toISOString(), handoff, handoff_sha256: await guard.hash(handoff)});
    await assert.rejects(workspace.uploadApproved(await ticket(manifest)), /bytes changed/);
    await assert.rejects(workspace.uploadApproved(await ticket({...manifest, creative_approval: {
        content: m.creative_approval.content,
    }})), /export QC/);
});

test("an eligible untimed draft only clicks Save draft, with no timing or publishing clearance", async () => {
    const {m, preview} = await fixture();
    m.mode = "UNTIMED_PRIVATE_DRAFT";
    m.target_at = null;
    m.calendar_row = null;
    m.publishing_status = "HOLD";
    m.offer_id = "11111111";
    m.variant = "exact variant";
    m.creative_approval.content.disclosure = null;
    const policy = mayaCreativeGuard({verifyFile: async () => m.approved_sha256,
        readCreative: async (_manifest, observed) => ({...preview,
            creative_binding: m.creative_approval.final_export_qc.binding_sha256, draft_id: observed.draft_id ?? null})});
    m.creative_approval.final_export_qc.binding_sha256 = await policy.hash(m.creative_approval.content);
    const variant_evidence = {offer_id: m.offer_id, variant: m.variant, stock: 2, in_stock: true,
        purchasable: true, checked_at: new Date().toISOString(), evidence: "Fixture"};
    const snapshots = ["10 button Select videos", "Picker", "11 text field PathTextField",
        "11 text field PathTextField Value: " + m.path, "12 button Open, ID: OKButton\n" + m.filename,
        m.filename + "\n13 text entry area (settable) Exact caption", "14 button Save draft\n15 button Post"];
    const clicks = [];
    let draftId;
    const studio = mayaStudio({getAXState: async () => snapshots.shift(), click: async index => clicks.push(index),
        pressKey: async () => {}, paste: async () => {}}, {
        openEmptyComposer: async () => {}, assertSelectedFile: async () => {}, assertCaption: async () => {},
        attachExactShowcaseOffer: async () => {}, attachAndReopenFavorite: async () => {},
        applyNativeDisclosures: async () => {}, setAndCommitLocalSlot: async () => assert.fail("No time field write"),
        composer: async () => ({...m, draft_id: draftId, untimed: true, timeline_saved: true,
            preview_caption: m.caption, draft_reopened: Boolean(draftId), draft_private: Boolean(draftId)}),
        findUniquePrivateDraft: async () => "12345678900",
        navigateDedicated: async () => {draftId = "12345678900";},
    }, policy);
    const result = await studio.prepare({action: "prepare_draft", intent: "private", manifest: m, variant_evidence});
    assert.equal(result.draft_private, true);
    assert.deepEqual(clicks, [10, 11, 12, 13, 14]);
    await assert.rejects(studio.submit({action: "submit_once", intent: "forged", manifest: m,
        draft_id: draftId, manifest_sha256: "x",
        qc: {decision: "pass", draft_id: draftId, manifest_sha256: "x"}}), /cannot be submitted/);
    assert.deepEqual(clicks, [10, 11, 12, 13, 14]);
});
