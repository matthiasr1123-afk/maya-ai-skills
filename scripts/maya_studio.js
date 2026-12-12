// Run inside the approved computer-use session with a dedicated Maya Chrome window.
// The caller supplies the actual authorized App handle and the native readback
// functions for the running client. This library never connects to Chrome itself.
function mayaStudio(app, read, integrity, {privateQueue, observePlayback} = {}) {
    const studio = "https://www.tiktok.com/tiktokstudio/";
    const dispatched = new Set();
    let privatePreflight;
    let privateUploadStarted = false;
    const privateMode = manifest => manifest.mode === "UNTIMED_PRIVATE_DRAFT";
    const snapshot = () => app.getAXState({emit: false, disableDiffing: true});
    const key = (value) => app.pressKey(value);
    const assert = (condition, message) => {
        if (!condition) throw Error(message);
    };
    const click = async (pattern, state, label = String(pattern)) => {
        const hits = state.split("\n").filter(line => pattern.test(line.trim()));
        assert(hits.length === 1, "Expected one " + label);
        const index = hits[0].trim().match(/^\d+/)?.[0];
        assert(index !== undefined, "Missing index for " + label);
        await app.click(Number(index));
    };
    const wait = async (predicate, label) => {
        for (let attempt = 0; attempt < 12; attempt++) {
            const state = await snapshot();
            if (predicate(state)) return state;
        }
        throw Error("Studio did not show " + label);
    };
    const fill = async (pattern, state, text) => {
        await click(pattern, state);
        await key("super+a");
        await app.paste(text);
    };
    const assertComposer = (observed, expected) => {
        const keys = ["account", "filename", "caption", "offer_id", "variant", "anchor",
            "sound_title", "sound_artist", "ai_label", "commercial_label", "audience",
            "target_at", "ad_setting", "terms"];
        for (const field of keys) {
            if (privateMode(expected) && field === "terms") continue;
            assert(observed[field] === expected[field], "Studio readback mismatch: " + field);
        }
        assert((privateMode(expected) ? observed.untimed === true && observed.target_at === null
            : observed.time_picker_closed === true) && observed.timeline_saved === true
            && observed.preview_caption === expected.caption, "Composer readback incomplete");
    };
    const openDraft = async (incoming, draftId) => {
        const manifest = structuredClone(incoming);
        assert(integrity, "Creative integrity guard required");
        await integrity.validate(manifest, {privateDraft: privateMode(manifest)});
        integrity.requirePreviewCapability();
        assert(/^\d{8,24}$/.test(draftId), "Native draft ID required");
        // The caller binds an isolated working window. Never navigate the owner's active composer.
        await read.navigateDedicated(studio + "upload?from=creator_center&draft_id=" + draftId + "&open_editor=0");
        const observed = await read.composer(manifest);
        assert(observed.draft_id === draftId && observed.draft_private === true
            && observed.draft_reopened === true, "Private draft identity changed");
        assertComposer(observed, manifest);
        return {...observed, creative_preview: await integrity.verifyPreview(manifest, observed, {privateDraft: privateMode(manifest)})};
    };

    async function preflightPrivate(manifest, existing) {
        privatePreflight = undefined;
        assert(read.privateOnly && privateMode(manifest) && typeof privateQueue?.preflightPrivateReservation === "function"
            && typeof observePlayback === "function", "All three scoped live bindings are required");
        assert(/^\d{8,24}$/.test(existing.draft_id) && existing.filename !== manifest.filename,
            "A distinct existing private draft is required for the read-only playback probe");
        await integrity.validate(manifest, {privateDraft: true});
        integrity.requirePreviewCapability();
        const studio = await read.preflightPrivate(manifest);
        assert(studio.private_only && !studio.schedule && !studio.publish && !studio.delete,
            "Studio did not confirm private-only permissions");
        const capture = await observePlayback(existing, {draft_id: existing.draft_id});
        assert(capture.draft_id === existing.draft_id && capture.samples.length >= 2 && capture.timeline_image?.length
            && capture.samples.every(sample => sample.image?.length)
            && capture.end_second >= capture.length - 1, "Native full playback and frame capture unavailable");
        const queue = await privateQueue.preflightPrivateReservation(manifest);
        assert(queue.private_only && queue.queue_row === manifest.queue_row && queue.publishing_status === "HOLD",
            "Queue reservation capability does not match this manifest");
        await integrity.verifyUpload(manifest, {privateDraft: true});
        privatePreflight = {binding: await integrity.hash(manifest), at: Date.now()};
        return {studio, queue, playback: {draft_id: capture.draft_id, length: capture.length,
            end_second: capture.end_second, frames: capture.samples.length}};
    }

    async function prepare(intent) {
        assert(intent.intent && ["prepare_draft", "reopen_draft"].includes(intent.action),
            "Checkpointed preparation intent required");
        const manifest = structuredClone(intent.manifest);
        const privateDraft = privateMode(manifest);
        if (read.privateOnly) {
            assert(privateDraft, "This Studio binding permits only untimed private preparations");
            read.requirePreparation(manifest);
            assert(privatePreflight?.binding === await integrity.hash(manifest) && Date.now() - privatePreflight.at < 900000,
                "Live private preflight must pass for the exact manifest before preparation");
        }
        if (privateDraft) {
            const stock = intent.variant_evidence;
            const age = Date.now() - Date.parse(stock?.checked_at);
            assert(manifest.target_at === null && manifest.calendar_row === null
                && manifest.publishing_status === "HOLD" && stock?.offer_id === manifest.offer_id
                && stock.variant === manifest.variant && stock.purchasable === true && stock.in_stock === true
                && (stock.stock == null || Number.isInteger(stock.stock) && stock.stock > 0)
                && age >= 0 && age <= 15 * 60 * 1000 && typeof stock.evidence === "string"
                && stock.evidence.trim(), "Untimed preparation requires the exact in-stock variant");
        }
        if (intent.action === "reopen_draft") return openDraft(manifest, intent.draft_id);

        assert(integrity, "Creative integrity guard required");
        integrity.requirePreviewCapability();
        await integrity.verifyUpload(manifest, {privateDraft});
        assert(!dispatched.has(intent.intent), "Preparation intent already used; recover by readback");
        if (read.privateOnly) {
            assert(!privateUploadStarted, "This private acceptance permits one upload attempt");
            privateUploadStarted = true;
        }
        dispatched.add(intent.intent);
        await read.openEmptyComposer(manifest);
        let state = await wait(value => /^\s*\d+ button Select videos$/m.test(value), "empty upload control");
        await click(/^\d+ button Select videos$/, state);
        await snapshot();
        await key("super+shift+g");
        state = await wait(value => value.includes("PathTextField"), "native file picker");
        await fill(/^\d+ text field .*PathTextField/, state, manifest.path);
        state = await wait(value => value.includes(manifest.path), "the exact local path");
        await key("Return");
        state = await wait(value => value.includes("OKButton") && value.includes(manifest.filename),
            "the selected Approved filename");
        await read.assertSelectedFile(state, manifest.filename);
        await integrity.verifyUpload(manifest, {privateDraft});
        await click(/^\d+ button Open, ID: OKButton$/, state);
        state = await wait(value => value.includes(manifest.filename) && value.includes("text entry area"),
            "uploaded filename and description field");
        await fill(/^\d+ text entry area \(settable\)/, state, manifest.caption);
        await read.assertCaption(manifest);
        await read.attachExactShowcaseOffer({...manifest, variant_evidence: intent.variant_evidence});
        await read.attachAndReopenFavorite(manifest);
        await read.applyNativeDisclosures(manifest);
        if (!privateDraft) await read.setAndCommitLocalSlot(manifest);
        const observed = await read.composer(manifest);
        assertComposer(observed, manifest);
        await integrity.verifyPreview(manifest, observed, {privateDraft});
        state = await snapshot();
        if (read.privateOnly) read.assertPrivateSaveState(state, manifest);
        await click(/^\d+ button Save draft$/, state);
        // Draft-list resolution must return one unique ID or throw. An uncertain save is read-only recovery.
        const draftId = await read.findUniquePrivateDraft(manifest);
        return openDraft(manifest, draftId);
    }

    async function submit(intent) {
        assert(!read.privateOnly, "Submission is disabled in the private Studio binding");
        assert(intent.action === "submit_once" && intent.intent && intent.draft_id,
            "Checkpointed submission intent required");
        assert(intent.qc?.decision === "pass"
            && intent.qc.draft_id === intent.draft_id
            && intent.qc.manifest_sha256 === intent.manifest_sha256,
        "Checkpointed final QC PASS required");
        assert(!dispatched.has(intent.intent), "Submission intent already used; recover by readback");
        // This control MUST run through the action-time policy. A denied call or transport
        // exception is an unknown outcome and must be resolved by observe(), never re-clicked.
        assert(integrity, "Creative integrity guard required");
        integrity.requirePreviewCapability();
        const manifest = structuredClone(intent.manifest);
        assert(!privateMode(manifest) && manifest.publishing_status !== "HOLD"
            && typeof manifest.target_at === "string" && Date.parse(manifest.target_at) > Date.now(),
        "Untimed or held drafts cannot be submitted");
        await integrity.verifyUpload(manifest);
        const observed = await read.composer(manifest);
        assertComposer(observed, manifest);
        await integrity.verifyPreview(manifest, observed);
        const state = await snapshot();
        assert(await read.assertExactOpenDraft(state, intent.draft_id), "Wrong draft before final click");
        assert(await read.assertFinalConfirmationControl(intent, state), "Action-time confirmation unavailable");
        const scheduleButton = state.split("\n").filter(line => /^\s*\d+ button Schedule$/.test(line));
        assert(scheduleButton.length === 1, "Expected one final Schedule button");
        dispatched.add(intent.intent);
        await click(/^\d+ button Schedule$/, state, "final Schedule button");
    }

    async function observe(manifest, knownPostId = null) {
        const first = await read.postsRow(manifest, knownPostId, {refresh: false});
        if (!first || first.native_state === "processing") return null;
        const second = await read.postsRow(manifest, first.post_id, {refresh: true});
        if (!second || first.post_id !== second.post_id || first.native_state !== second.native_state) {
            return null;
        }
        return {...second, first_post_id: first.post_id, refreshed: true};
    }

    return {prepare, submit, observe, openDraft, preflightPrivate};
}

if (typeof module !== "undefined") module.exports = {mayaStudio};
