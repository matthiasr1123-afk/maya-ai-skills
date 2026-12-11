const assert = require("node:assert/strict");
const test = require("node:test");
const {existsSync} = require("node:fs");
const {join} = require("node:path");
const scripts = join(__dirname, "../scripts/maya_studio_native.js");
const {mayaStudioNative, mayaShopVariant} = require(existsSync(scripts) ? scripts : "../bin/maya_studio_native.js");

const m = {draft_id: "12345678900", account: "@maya._.finds", filename: "approved.mp4",
    caption: "Exact first line\n#ExactTag", offer_id: "1730000000000001234", variant: "Dark gray · XL",
    anchor: "Promoted garment", sound_title: "Song", sound_artist: "Singer",
    ai_label: "Creator labeled as AI-generated", commercial_label: "Paid partnership",
    audience: "Everyone", target_at: "2026-12-12T10:00:00-08:00",
    ad_setting: "switch Ad authorization, Value: 0", terms: "Displayed exact terms"};
const base = "https://www.tiktok.com/tiktokstudio/";
const header = draft => "1 AXWebArea Upload | TikTok Studio, URL: " + base + "upload?draft_id=" + draft;
const composer = [
    header(m.draft_id),
    "2 text @maya._.finds",
    "3 text approved.mp4",
    "4 text entry area (settable) Exact first line #ExactTag",
    "  25 text Exact first line",
    "  26 text #ExactTag",
    "5 text Exact first line",
    "6 text #ExactTag",
    "7 link Promoted garment, Value: https://shop.tiktok.com/us/pdp/" + m.offer_id,
    "8 text Promoted garment",
    "9 text Dark gray · XL",
    "10 text Creator labeled as AI-generated",
    "11 text Paid partnership",
    "12 combo box (settable) Everyone",
    "13 combo box (settable) Select date, Value: Dec 12, 2026",
    "14 combo box (settable) Select time, Value: 10:00",
    "15 combo box (settable) (GMT-8) Local Time",
    "16 switch Ad authorization, Value: 0",
    "17 text Displayed exact terms",
    "18 button Sounds",
].join("\n");

test("reads one existing draft without saving, and rejects a missing or mismatched manifest field", async () => {
    const actions = [];
    let current = composer;
    let audio = "1 text Audio\n2 text Song · Singer\n3 button Save\n19 button Cancel";
    const app = {
        getAXState: async () => current,
        click: async id => {
            actions.push(id);
            assert.ok(id === 18 || id === 19);
            current = id === 18 ? audio : composer;
        },
    };
    const studio = mayaStudioNative(app, {navigate: async url => {
        assert.equal(new URL(url).searchParams.get("draft_id"), m.draft_id);
        current = composer;
    }});
    const report = await studio.inspectDraft(m);
    assert.equal(report.complete, true);
    assert.equal(report.observed.draft_id, m.draft_id);
    assert.deepEqual(actions, [18, 19]);
    audio = "1 text Audio\n2 text Song · Wrong singer\n3 button Save\n19 button Cancel";
    const partial = await studio.inspectDraft(m);
    assert.deepEqual(partial.missing, ["sound_artist"]);
    assert.deepEqual(actions, [18, 19, 18, 19]);
    await assert.rejects(studio.applyNativeDisclosures(), /writes are disabled/);
});

test("distinguishes timezone and closed time wheel, and compares the whole caption", () => {
    const studio = mayaStudioNative({});
    assert.equal(studio.slotMatches(composer, m.target_at), true);
    assert.equal(studio.slotMatches(composer + "\n22 list box Hours", m.target_at), false);
    assert.equal(studio.slotMatches(composer.replace("GMT-8", "GMT-7"), m.target_at), false);
    assert.equal(studio.fieldsFromAX(composer.replace("26 text #ExactTag", "26 text #WrongTag"), m).caption, undefined);
    assert.equal(studio.fieldsFromAX(composer.replace(/^5 text Exact first line/m,
        "5 text Wrong preview"), m).preview_caption, undefined);
});

test("exact Shop checkout evidence needs both selected variant options and available stock", async () => {
    const url = "https://shop.tiktok.com/us/pdp/" + m.offer_id;
    let state = "1 AXWebArea Shop, URL: " + url + "\n2 radio button (selected) Dark gray"
        + "\n3 radio button (selected) XL\n4 button Add to cart";
    const check = mayaShopVariant({getAXState: async () => state}, async target => assert.equal(target, url));
    assert.equal((await check(m)).purchasable, true);
    state = state.replace("selected) XL", "selected) S");
    await assert.rejects(check(m), /variant and stock/);
    state = state.replace("selected) S", "selected) XL") + "\n5 text Out of stock";
    await assert.rejects(check(m), /variant and stock/);
});

test("native Posts reader rejects captions split across rows and multiple IDs", async () => {
    let state = "0 AXWebArea Content, URL: " + base + "content\n1 text @maya._.finds"
        + "\n2 text field (settable) Search for post description\n3 row\n4 text Exact first line\n"
        + "5 text #ExactTag\n6 link View, Value: https://www.tiktok.com/@maya._.finds/video/999999980000"
        + "\n7 text Scheduled\n8 text Dec 12, 2026 10:00";
    const studio = mayaStudioNative({getAXState: async () => state}, {navigate: async () => {}});
    assert.equal((await studio.postsRow(m, null, {refresh: false})).post_id, "999999980000");
    state = state.replace("5 text #ExactTag", "9 row\n5 text #ExactTag");
    assert.equal(await studio.postsRow(m, null, {refresh: false}), null);
});
