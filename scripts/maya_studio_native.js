// Google Chrome's authorized CUA accessibility interface. The host must give
// this binding a dedicated Studio surface, never an owner's in-use composer.
// Incident hold, 2026-12-11 PT. This is source-controlled, with no run-time override.
// Only remove after an explicit release and review of the main workflow.
// Local media checks and connector analytics do not use these browser hosts.
const MAYA_STUDIO_INCIDENT_HOLD = true;
function requireMayaStudioRelease() {
    if (MAYA_STUDIO_INCIDENT_HOLD) throw Error("Maya publishing hold: native Studio browser actions suspended");
}

function mayaPrivateScopeMatches(scope, manifest) {
    return manifest?.mode === "UNTIMED_PRIVATE_DRAFT" && manifest.publishing_status === "HOLD"
        && manifest.target_at === null && manifest.calendar_row === null
        && Number.isInteger(scope.queue_row) && /^[a-f0-9]{64}$/.test(scope.approved_sha256)
        && ["queue_row", "drive_id", "approved_sha256", "account"].every(key => scope[key] != null
            && scope[key] === manifest[key]);
}

// The accessibility timer proves undisturbed playback. A separate reviewer
// inspects the captured native images against the exact approved export.
function mayaNativeCreativeReadback(app, {inspectRendered, hash} = {}) {
    const full = {emit: false, disableDiffing: true};
    const rows = s => s.split("\n").map(line => line.trim());
    const seconds = value => value.split(":").reduce((total, part) => total * 60 + Number(part), 0);
    async function inspectTimeline(state) {
        const sound = rows(state).filter(line => /^\d+ button Sounds$/.test(line));
        if (sound.length !== 1) throw Error("Expected the composer Sounds control for timeline review");
        await app.click(Number(sound[0].split(" ")[0]));
        for (let attempt = 0; attempt < 12; attempt++) {
            const editor = await app.getAXState(full);
            const text = rows(editor);
            const cancel = text.filter(line => /^\d+ button Cancel$/.test(line));
            if (cancel.length !== 1 || !text.some(line => /^\d+ text Audio$/.test(line))) continue;
            try {
                return await app.getScreenshot({emit: false});
            } finally {
                await app.click(Number(cancel[0].split(" ")[0]));
                await app.getAXState(full);
            }
        }
        throw Error("The native creative timeline could not be read safely");
    }
    async function capture(m, observed) {
        if (typeof app.getScreenshot !== "function") throw Error("Native preview image capture is unavailable");
        const start = await app.getAXState(full);
        const player = rows(start).filter(line => /^\d+ (?:text|button) Play$/.test(line));
        if (player.length !== 1) throw Error("Expected one native preview Play control");
        const samples = [];
        const started = Date.now();
        await app.click(Number(player[0].split(" ")[0]));
        while (Date.now() - started < 35000) {
            const state = await app.getAXState(full);
            const text = rows(state);
            const ids = [...new Set([...state.matchAll(/[?&]draft_id=(\d{8,24})/g)].map(match => match[1]))];
            const file = text.filter(line => line.replace(/^\d+ (?:text|link) /, "").replace(/ \d{3,4}P$/, "") === m.filename);
            if (ids.length !== (observed.draft_id ? 1 : 0) || (ids[0] ?? null) !== (observed.draft_id ?? null)
                || !file.length) throw Error("Native preview changed composer, draft or filename during playback");
            const timers = text.flatMap(line => [...line.matchAll(/^\d+ text (\d\d:\d\d:\d\d)\s*\/\s*(\d\d:\d\d:\d\d)$/g)]);
            if (timers.length !== 1) throw Error("Expected one native preview time counter");
            const [, position, duration] = timers[0];
            const second = seconds(position), length = seconds(duration);
            const playing = text.some(line => /^\d+ (?:text|button) Pause$/.test(line));
            const stopped = text.some(line => /^\d+ (?:text|button) Play$/.test(line));
            if (!length || length > 30 || playing === stopped) throw Error("Native player state is ambiguous");
            if (playing && second !== samples.at(-1)?.second) {
                if (second !== samples.length || (samples.length && length !== samples[0].length)) {
                    throw Error("Native preview skipped time or changed duration");
                }
                samples.push({second, length, image: await app.getScreenshot({emit: false})});
            }
            if (samples.length && stopped) {
                if (second < length - 1 || samples.at(-1).second < length - 1
                    || Date.now() - started < (length - 1) * 1000) {
                    throw Error("Native playback stopped before the end");
                }
                return {samples, length, end_second: second, draft_id: observed.draft_id ?? null,
                    timeline_image: await inspectTimeline(state)};
            }
            await new Promise(resolve => setTimeout(resolve, 200));
        }
        throw Error("Native playback did not settle at the end");
    }
    async function readCreative(m, observed) {
        if (typeof inspectRendered !== "function" || typeof hash !== "function") {
            throw Error("Native rendered-frame reviewer or creative binding unavailable");
        }
        const playback = await capture(m, observed);
        const reviewed = await inspectRendered({manifest: m, playback});
        if (reviewed?.reviewed_frames !== playback.samples.length || reviewed.draft_id !== playback.draft_id
            || reviewed.timeline_inspected !== true || typeof reviewed.evidence !== "string" || !reviewed.evidence.trim()) {
            throw Error("Reviewed native frames do not bind to this playback");
        }
        return {creative_binding: await hash(m.creative_approval.content), checked_at: new Date().toISOString(),
            draft_id: playback.draft_id, full_playback: true, studio_text_layers: reviewed.studio_text_layers,
            footage_matches: reviewed.footage_matches, visible_text: reviewed.visible_text,
            evidence: `Native preview played 0 through ${playback.end_second}s of ${playback.length}s (rounded display). ${reviewed.evidence}`};
    }
    return {capture, readCreative};
}

function mayaStudioNative(app, {navigate, refresh, confirm, readVariant, writeEnabled = false, privateWrite} = {}) {
    if (writeEnabled || privateWrite) requireMayaStudioRelease();
    const base = "https://www.tiktok.com/tiktokstudio/";
    const require = (ok, message) => { if (!ok) throw Error(message); };
    let savedTrack = null;
    let attachedOffer = null;
    let identifiedDraft = null;
    const lines = state => state.split("\n").map(line => line.trim());
    const esc = value => String(value).replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
    const rx = (prefix, value) => new RegExp(prefix + esc(value) + "$");
    const scan = () => app.getAXState({emit: false, disableDiffing: true});
    const key = value => app.pressKey(value);
    const entry = /^\d+ text entry area \(settable\)/;
    const control = (state, matcher) => lines(state).filter(line => matcher.test(line));
    const has = (state, matcher) => control(state, matcher).length > 0;
    const focus = state => lines(state).find(line => line.startsWith("The focused UI element is ")) ?? "";
    const one = (state, matcher) => {
        const results = control(state, matcher);
        require(results.length === 1, "Expected one native control " + matcher);
        return results[0];
    };

    async function clickLine(line) {
        const index = line.match(/^\d+/)?.[0];
        require(index, "Native accessibility index missing");
        await app.click(Number(index));
    }

    const click = (state, matcher) => clickLine(one(state, matcher));
    async function until(check, why) {
        for (let attempt = 0; attempt < 12; attempt++) {
            const state = await scan();
            if (check(state)) return state;
        }
        throw Error("Studio did not expose " + why);
    }
    const wait = (matcher) => until(state => has(state, matcher), String(matcher));
    const scope = privateWrite && Object.freeze({...privateWrite});
    const canPrepare = m => scope ? mayaPrivateScopeMatches(scope, m) : writeEnabled;
    function requirePreparation(m) {
        require(canPrepare(m), "Studio writes are disabled for this exact private manifest");
    }
    async function preflightPrivate(m) {
        require(scope && !writeEnabled && canPrepare(m) && typeof navigate === "function"
            && ["click", "getAXState", "paste", "pressKey"].every(key => typeof app[key] === "function"),
        "Dedicated, private-only Studio controls are unavailable");
        const observed = await readAccount(await scan(), m);
        require(observed.account === m.account && urlOf(observed.state), "Wrong native Studio account or surface");
        return {account: observed.account, private_only: true, schedule: false, publish: false, delete: false};
    }
    async function put(state, matcher, text) {
        await click(state, matcher);
        await key("super+a");
        await app.paste(text);
    }

    const titleOf = stamp => {
        const iso = stamp.match(/^(\d{4})-(\d{2})-(\d{2})T(\d{2}:\d{2}):00([+-]\d{2}):00$/);
        require(iso, "Studio slot offset and time invalid");
        const date = new Date(Date.UTC(+iso[1], +iso[2] - 1, +iso[3]));
        require(date.toISOString().slice(0, 10) === stamp.slice(0, 10), "Invalid Studio calendar date");
        const day = +iso[3];
        const suffix = [11, 12, 13].includes(day) ? "th" : ({1: "st", 2: "nd", 3: "rd"}[day % 10] ?? "th");
        const intl = (options) => new Intl.DateTimeFormat("en-US", {timeZone: "UTC", ...options}).format(date);
        return {date: intl({month: "short", day: "numeric", year: "numeric"}),
            fullDate: intl({weekday: "long", month: "long"}) + " " + day + suffix + ", " + iso[1],
            time: iso[4], offset: "(GMT" + Number(iso[5]) + ") Local Time"};
    };

    function slotMatches(state, target) {
        const expected = titleOf(target);
        return has(state, rx("^\\d+ combo box .*Select date, Value: ", expected.date))
            && has(state, rx("^\\d+ combo box .*Select time, Value: ", expected.time))
            && has(state, rx("^\\d+ combo box .*", expected.offset))
            && !has(state, /\blist box (Hours|Minutes)\b/);
    }

    const urlOf = state => lines(state).find(line => /^\d+ (?:AXWebArea|HTML content|web area) .*URL: (?:https:\/\/)?(?:www\.)?tiktok\.com\/tiktokstudio\//i.test(line))
        ?.match(/URL: (\S+)/)?.[1];
    const draftId = state => urlOf(state)?.match(/[?&]draft_id=(\d{8,24})/)?.[1];
    const draftCaption = m => new RegExp("^\\d+ (?:text|link) " + esc(m.caption.replace(/\s+/g, " "))
        + "(?: [A-Z][a-z]{2} \\d{1,2}, \\d{4}, \\d{1,2}:\\d{2}\\s*[AP]M)?$");
    async function open(url) {
        require(typeof navigate === "function" && url.startsWith(base), "Dedicated Studio navigation unavailable");
        if (!scope || !identifiedDraft || new URL(url).searchParams.get("draft_id") !== identifiedDraft) {
            savedTrack = null;
        }
        await navigate(url);
    }
    function exactCaption(state, caption) {
        const all = state.split("\n");
        const positions = all.map((line, index) => ({line, index})).filter(({line}) => entry.test(line.trim()));
        if (positions.length !== 1) return false;
        const {line, index} = positions[0];
        const depth = line.search(/\S/);
        const children = [];
        for (const child of all.slice(index + 1)) {
            if (/^\s*\d+ /.test(child) && child.search(/\S/) <= depth) break;
            const value = child.trim().match(/^\d+ text (.+)$/)?.[1];
            if (value !== undefined) children.push(value);
        }
        if (children.length) return children.join("\n") === caption;
        // An older AX client exposes multiline Value instead of child text nodes.
        const match = state.match(/^\s*\d+ text entry area \(settable\)[^\n]*?Value: ([\s\S]*?)(?=\n\s*\d+ |\nThe focused UI element|(?![\s\S]))/m);
        return match?.[1].trimEnd() === caption;
    }

    function exactPreview(state, caption, m = null) {
        const previewLines = lines(state).filter(line => /^\d+ (text|static text)( |$)/.test(line))
            .map(line => line.replace(/^\d+ (?:text|static text) /, ""));
        if (m) {
            const combined = [m.anchor, m.account.slice(1), ...caption.split("\n"),
                m.commercial_label, m.ai_label].join(" ");
            // The native preview exposes this entire composite text as one node.
            return previewLines.includes(combined);
        }
        const parts = caption.split("\n");
        return previewLines.some((_, index) => parts.every((part, i) => previewLines[index + i] === part));
    }

    function exactSoundRow(state, title, artist) {
        const all = lines(state);
        const first = all.findIndex(line => /^\d+ tab \(selected\) Favorites/.test(line));
        const last = all.findIndex(line => /^\d+ text Audio$/.test(line));
        require(first >= 0 && last > first, "Favorites scope or Audio landmark missing");
        const favorites = all.slice(first + 1, last);
        const children = favorites.flatMap((line, index) => {
            const label = line.replace(/^\d+ (?:text|button) /, "").replace(/\s*·\s*/g, " · ");
            if (label === title + " · " + artist) return [favorites[index + 1]];
            if (label !== title) return [];
            const details = favorites.slice(index + 1, index + 6);
            const byline = details.findIndex(text => rx("^\\d+ text \\d+:\\d+\\s*·\\s*", artist).test(text));
            return byline < 0 ? [] : details.slice(byline + 1).filter(text => /^\d+ button$/.test(text));
        });
        require(children.length === 1 && /^\d+ button$/.test(children[0]),
            "Favorite title, artist and add control are not uniquely visible");
        return children[0];
    }

    function timeline(state, m) {
        const all = lines(state);
        const start = all.findIndex(line => /^\d+ text Audio$/.test(line));
        if (start < 0) return {title: false, artist: false};
        const audio = all.slice(start + 1, start + 25).map(line => line.replace(/^\d+ (?:text|button) /, "")
            .replace(/\s*·\s*/g, " · "));
        const artist = audio.includes(m.sound_title + " · " + m.sound_artist);
        const title = artist || audio.includes(m.sound_title)
            || audio.some(label => label.startsWith(m.sound_title + " · "));
        return {title, artist};
    }

    function observedFields(state, m) {
        const fields = {};
        const add = (key, matched) => { if (matched) fields[key] = m[key]; };
        add("account", has(state, rx("^\\d+ (?:text|link|button) ", m.account))
            || has(state, new RegExp("^\\d+ link Profile, Value: (?:https://)?(?:www\\.)?tiktok\\.com/"
                + esc(m.account) + "$")));
        add("filename", has(state, new RegExp("^\\d+ (?:text|link) " + esc(m.filename) + "(?: \\d{3,4}P)?$")));
        add("caption", exactCaption(state, m.caption));
        const compositePreview = exactPreview(state, m.caption, m);
        const axLines = state.split("\n");
        let descriptionDepth = null;
        const previewOnly = axLines.filter(line => {
            if (entry.test(line.trim())) {
                descriptionDepth = line.search(/\S/);
                return false;
            }
            if (descriptionDepth === null) return true;
            if (/^\s*\d+ /.test(line) && line.search(/\S/) <= descriptionDepth) {
                descriptionDepth = null;
                return true;
            }
            return false;
        }).join("\n");
        if (compositePreview || exactPreview(previewOnly, m.caption)) fields.preview_caption = m.caption;
        add("anchor", has(state, rx("^\\d+ (?:text|link|button) ", m.anchor)));
        add("offer_id", has(state, new RegExp("(?:/pdp/(?:[^/ ?#]+/)?|[?&]product_id=)" + esc(m.offer_id) + "(?:[?&# ,)]|$)")));
        add("variant", has(state, rx("^\\d+ (?:text|link) ", m.variant)));
        add("ai_label", compositePreview || has(state, rx("^\\d+ text ", m.ai_label)));
        add("commercial_label", compositePreview || has(state, rx("^\\d+ text ", m.commercial_label)));
        add("audience", has(state, rx("^\\d+ combo box (?:\\(settable\\) )?(?:Who can see this post, Value: )?", m.audience)));
        const terms = state.match(/^\s*\d+ text By posting, you agree to our[^\n]*\n\s*\d+ text Branded Content Policy[^\n]*\n\s*\d+ text\s+and\s*\n\s*\d+ text Music Usage Confirmation[^\n]*\n\s*\d+ text \./m);
        add("terms", lines(state).some(line => line.replace(/^\d+ text /, "") === m.terms)
            || terms && m.terms === "By posting, you agree to our Branded Content Policy and Music Usage Confirmation.");
        add("ad_setting", lines(state).some(line => line.replace(/^\d+ /, "") === m.ad_setting));
        if (m.mode === "UNTIMED_PRIVATE_DRAFT") {
            if (m.target_at === null && has(state, /^\d+ radio button Now, Value: 1$/)
                && has(state, /^\d+ radio button Schedule, Value: 0$/)
                && !has(state, /Select date|Select time|list box (Hours|Minutes)/)) {
                fields.target_at = null;
                fields.untimed = true;
            }
        } else if (slotMatches(state, m.target_at)) {
            fields.target_at = m.target_at;
            fields.time_picker_closed = true;
        }
        return fields;
    }

    function findSibling(snapshot, landmark, next) {
        const list = lines(snapshot);
        const matches = list.filter(line => landmark.test(line));
        const neighbor = matches.length === 1 ? list[list.indexOf(matches[0]) + 1] : null;
        return neighbor && next.test(neighbor) ? neighbor : null;
    }

    async function readAccount(state, m) {
        const visible = observedFields(state, m).account;
        if (visible) return {account: visible, state};
        const menu = findSibling(state, /^\d+ container Notifications$/, /^\d+ pop up button$/);
        if (!menu) return {account: null, state};
        await clickLine(menu);
        const opened = await scan();
        const account = observedFields(opened, m).account;
        const button = findSibling(opened, /^\d+ container Notifications$/, /^\d+ pop up button(?: \(expanded\))?$/);
        if (button) await clickLine(button);
        else await key("Escape");
        return {account, state: await scan()};
    }

    async function composer(m) {
        let state = await wait(/^\d+ button Sounds$/);
        const more = findSibling(state, /^\d+ text .*Show more$/, /^\d+ image$/);
        if (more) {
            await clickLine(more);
            state = await wait(/^\d+ text Show less$/);
        }
        const accountRead = await readAccount(state, m);
        state = accountRead.state;
        const result = observedFields(state, m);
        if (accountRead.account) result.account = accountRead.account;
        if (draftId(state)) {
            result.draft_id = draftId(state);
            result.draft_private = true;
            result.draft_reopened = true;
        }
        const sameCreatedDraft = Boolean(scope && identifiedDraft && result.draft_id === identifiedDraft);
        if (!result.offer_id && scope && attachedOffer?.id === m.offer_id && attachedOffer.anchor === m.anchor
            && result.filename === m.filename && result.caption === m.caption
            && result.anchor === m.anchor && (!result.draft_id || sameCreatedDraft)) {
            result.offer_id = attachedOffer.id;
        }
        // Opening the editor to read the timeline does not save or change it.
        await click(state, /^\d+ button Sounds$/);
        const audio = await wait(/^\d+ text Audio$/);
        const match = timeline(audio, m);
        if (match.title) result.sound_title = m.sound_title;
        const sameNewlySaved = savedTrack?.title === m.sound_title
            && savedTrack?.artist === m.sound_artist && (!result.draft_id || sameCreatedDraft);
        if (match.artist || match.title && sameNewlySaved) result.sound_artist = m.sound_artist;
        result.timeline_saved = match.title && (Boolean(result.draft_id) || sameNewlySaved);
        if (result.offer_id === m.offer_id) {
            const variant = typeof readVariant === "function" ? await readVariant(m)
                : scope && attachedOffer?.variant;
            const age = Date.now() - Date.parse(variant?.checked_at);
            if (variant?.offer_id === m.offer_id && variant.variant === m.variant && variant.purchasable
                && (!scope || variant.in_stock === true && age >= 0 && age < 900000)) {
                result.variant = variant.variant;
            }
        }
        if (writeEnabled && !scope) {
            await click(audio, /^\d+ button Save$/);
        } else {
            await click(audio, /^\d+ button Cancel$/);
        }
        return result;
    }

    async function openEmptyComposer(m) {
        requirePreparation(m);
        attachedOffer = null;
        identifiedDraft = null;
        if (scope) {
            await open(base + "content?tab=draft");
            const drafts = await wait(/^\d+ text Drafts \d+$/);
            require(!has(drafts, draftCaption(m)), "An existing private draft matches the approved caption");
        }
        await open(base + "upload");
        const state = await wait(/^\d+ button Select videos$/);
        require(!draftId(state) && !has(state, /^\d+ button (?:Resume|Discard)/), "Composer already has work");
        require((await readAccount(state, m)).account === m.account, "Studio account could not be verified before upload");
    }

    async function attachExactShowcaseOffer(m) {
        requirePreparation(m);
        require(m.variant_evidence?.offer_id === m.offer_id && m.variant_evidence?.variant === m.variant
            && m.variant_evidence?.purchasable === true
            && Date.now() - Date.parse(m.variant_evidence?.checked_at) >= 0
            && Date.now() - Date.parse(m.variant_evidence?.checked_at) < 15 * 60 * 1000,
        "Fresh exact variant checkout evidence required before using listing-level Showcase stock");
        await click(await scan(), /^\d+ button Add$/);
        const kind = await wait(/^\d+ combo box .*Link type.*Products/);
        await click(kind, /^\d+ button Next$/);
        await click(await wait(/^\d+ button Showcase products$/), /^\d+ button Showcase products$/);
        const search = /^\d+ text field .*Search products/;
        await put(await wait(search), search, m.offer_id);
        await key("Return");
        const offer = rx("^\\d+ text ", m.offer_id);
        const state = await wait(offer);
        const all = lines(state);
        const match = all.indexOf(one(state, offer));
        const rowBefore = all.slice(Math.max(0, match - 12), match).filter(line => /^\d+ radio button 0$/.test(line));
        const rowAfter = all.slice(match + 1, match + 8);
        require(rowBefore.length === 1 && rowAfter.some(line => /^\d+ text Active$/.test(line))
            && rowAfter.some(line => /^\d+ text [1-9][\d,]*$/.test(line)), "Exact active offer and stock not verified");
        await clickLine(rowBefore[0]);
        const selection = await scan();
        const selected = lines(selection);
        const selectedOffer = selected.indexOf(one(selection, offer));
        require(selected.slice(Math.max(0, selectedOffer - 12), selectedOffer)
            .filter(line => /^\d+ radio button(?: \(selected\))? (?:1|.*Value: 1)$/.test(line)).length === 1,
        "The exact native offer row was not visibly selected");
        await click(await wait(/^\d+ button Next$/), /^\d+ button Next$/);
        const name = /^\d+ text field \(settable\) Product name,/;
        await put(await wait(name), name, m.anchor);
        const verified = await wait(rx("^\\d+ text field \\(settable\\) Product name, Value: ", m.anchor));
        await click(verified, /^\d+ button Add$/);
        await wait(rx("^\\d+ (?:text|link|button) ", m.anchor));
        if (scope) attachedOffer = {id: m.offer_id, anchor: m.anchor, variant: structuredClone(m.variant_evidence)};
    }

    async function attachAndReopenFavorite(m) {
        requirePreparation(m);
        await click(await scan(), /^\d+ button Sounds$/);
        await click(await wait(/^\d+ tab .*Favorites/), /^\d+ tab .*Favorites/);
        const found = await until(state => {
            try { return /^\d+ button$/.test(exactSoundRow(state, m.sound_title, m.sound_artist)); }
            catch { return false; }
        }, "the exact Favorite and add control");
        await clickLine(exactSoundRow(found, m.sound_title, m.sound_artist));
        const inserted = await until(state => timeline(state, m).title, "the selected track on the Audio timeline");
        await click(inserted, /^\d+ button Save$/);
        await click(await wait(/^\d+ button Sounds$/), /^\d+ button Sounds$/);
        const reopened = await until(state => timeline(state, m).title, "the saved audio on the reopened timeline");
        await click(reopened, scope ? /^\d+ button Cancel$/ : /^\d+ button Save$/);
        savedTrack = {title: m.sound_title, artist: m.sound_artist};
    }

    async function applyNativeDisclosures(m) {
        requirePreparation(m);
        let state = await scan();
        if (has(state, /text Paid partnership$/) && has(state, /text Creator labeled as AI-generated$/)) return;
        const all = lines(state);
        const landmark = all.indexOf(one(state, /^\d+ text Show more$/));
        require(/^\d+ image$/.test(all[landmark + 1] ?? ""), "Show more chevron missing");
        await clickLine(all[landmark + 1]);
        await click(await scan(), entry);
        for (let i = 0; i < 18; i++) {
            await key("Tab");
            state = await scan();
            if (/checkbox Reuse of content/.test(focus(state))) break;
        }
        require(/checkbox Reuse of content/.test(focus(state)), "Disclosure landmark missing");
        await key("Tab");
        state = await scan();
        if (/switch off$/.test(focus(state))) await key("space");
        else require(/switch on$/.test(focus(state)), "Commercial switch focus missing");
        state = await wait(/^\d+ text Branded content$/);
        const controls = lines(state);
        const brand = controls.indexOf(one(state, /^\d+ text Branded content$/));
        if (/checkbox 0$/.test(controls[brand - 1])) await clickLine(controls[brand - 1]);
        else require(/checkbox 1$/.test(controls[brand - 1]), "Branded disclosure checkbox missing");
        state = await scan();
        if (!has(state, /text Creator labeled as AI-generated$/)) {
            await key("Tab");
            require(/switch off$/.test(focus(await scan())), "AI disclosure switch focus missing");
            await key("space");
        }
        await until(s => has(s, /text Paid partnership$/) && has(s, /text Creator labeled as AI-generated$/),
            "both required disclosure labels");
    }

    async function setAndCommitLocalSlot(m) {
        require(writeEnabled && !scope, "Scheduling writes are disabled");
        const wanted = titleOf(m.target_at);
        let state = await scan();
        if (!has(state, /combo box .*Select date/)) {
            await click(state, /^\d+ radio button Schedule, Value: 0$/);
            state = await wait(/combo box .*Select date/);
        }
        if (!has(state, rx("^\\d+ combo box .*Select date, Value: ", wanted.date))) {
            await click(state, /^\d+ combo box .*Select date/);
            const day = rx("^\\d+ button ", wanted.fullDate);
            await click(await wait(day), day);
        }
        state = await scan();
        if (slotMatches(state, m.target_at)) return;
        await click(state, /^\d+ combo box .*Select time/);
        await key("Tab");
        const move = async (name, target, limit) => {
            for (let i = 0; i < limit; i++) {
                let current = Number(focus(await scan()).match(new RegExp(name + " (\\d{1,2})$"))?.[1]);
                if (current === target) return;
                require(Number.isInteger(current), "Lost " + name + " wheel focus");
                await key(target === 0 && name === "Minutes" ? "Home" : (target > current ? "Down" : "Up"));
                const next = Number(focus(await scan()).match(new RegExp(name + " (\\d{1,2})$"))?.[1]);
                if (next === current) {
                    await key("shift+Tab");
                    await key("Tab");
                }
            }
            throw Error(name + " wheel value did not settle");
        };
        await move("Hours", Number(wanted.time.slice(0, 2)), 25);
        await key("Tab");
        await move("Minutes", Number(wanted.time.slice(3)), 61);
        state = await scan();
        if (has(state, /\blist box Hours\b/)) await click(state, /^\d+ combo box .*Select time/);
        await until(s => slotMatches(s, m.target_at), "the closed exact local time field");
    }

    async function findUniquePrivateDraft(m) {
        const state = await until(s => urlOf(s)?.includes("content?tab=draft"), "the Drafts list");
        const all = lines(state);
        const expected = one(state, draftCaption(m));
        const edit = all[all.indexOf(expected) + 1];
        require(/^\d+ button$/.test(edit ?? ""), "Exact draft edit control missing");
        await clickLine(edit);
        const draft = await until(s => Boolean(draftId(s)), "native draft URL");
        identifiedDraft = draftId(draft);
        return identifiedDraft;
    }

    async function postsRow(m, knownPostId, {refresh: refreshNow}) {
        // A held observation can inspect the current list, never navigate or reload.
        // It cannot satisfy the separate refreshed-receipt requirement.
        if (MAYA_STUDIO_INCIDENT_HOLD && refreshNow) return null;
        if (refreshNow) {
            require(typeof refresh === "function", "Studio refresh unavailable");
            await refresh();
        } else if (!MAYA_STUDIO_INCIDENT_HOLD) {
            await open(base + "content");
        }
        const state = MAYA_STUDIO_INCIDENT_HOLD ? await scan() : await wait(/Search for post description/);
        if (MAYA_STUDIO_INCIDENT_HOLD && (!/Search for post description/.test(state)
            || !/^https:\/\/(?:www\.)?tiktok\.com\/tiktokstudio\/content\/?$/.test(urlOf(state) || ""))) return null;
        // Only visible row containers are eligible to tie an ID to a caption. Never
        // infer a match from another row or from the requested slot alone.
        const rows = state.split(/\n(?=\s*\d+ row\b)/);
        const match = rows.filter(row => exactPreview(row, m.caption)
            && /\/video\/\d{8,24}/.test(row));
        if (match.length !== 1) return null;
        const row = match[0];
        const ids = [...new Set([...row.matchAll(/\/video\/(\d{8,24})/g)].map(found => found[1]))];
        if (!/^\s*\d+ row\b/.test(row) || ids.length !== 1 || knownPostId && ids[0] !== knownPostId) return null;
        const accountVerified = has(state, rx("^\\d+ (?:text|link|button) ", m.account));
        if (!accountVerified) return null;
        if (has(row, /text Failed to publish$/)) {
            return {account: m.account, caption: m.caption, post_id: ids[0], native_state: "failed"};
        }
        if (has(row, /text Processing$/)) return {native_state: "processing"};
        const time = titleOf(m.target_at);
        if (!has(row, rx("^\\d+ text ", time.date + " " + time.time))
            || !has(row, /text Scheduled$/)) return null;
        return {account: m.account, caption: m.caption, post_id: ids[0],
            native_state: "scheduled", target_at: m.target_at};
    }

    async function inspectDraft(m) {
        require(/^\d{8,24}$/.test(m.draft_id), "Existing private draft ID required");
        await open(base + "upload?from=creator_center&draft_id=" + m.draft_id + "&open_editor=0");
        const observed = await composer(m);
        require(observed.draft_id === m.draft_id && observed.draft_private, "Wrong or unavailable private draft");
        const required = ["account", "filename", "caption", "offer_id", "variant", "anchor",
            "sound_title", "sound_artist", "ai_label", "commercial_label", "audience",
            "target_at", "ad_setting", "terms"];
        const missing = required.filter(key => observed[key] === undefined || observed[key] !== m[key]);
        if (observed.preview_caption !== m.caption) missing.push("preview_caption");
        if (!observed.timeline_saved) missing.push("timeline_saved");
        if (m.mode === "UNTIMED_PRIVATE_DRAFT") {
            if (observed.untimed !== true) missing.push("untimed");
        } else if (!observed.time_picker_closed) {
            missing.push("time_picker_closed");
        }
        return {observed, missing, complete: missing.length === 0};
    }

    return {
        inspectDraft, preflightPrivate, requirePreparation,
        privateOnly: Boolean(scope),
        assertPrivateSaveState: (state, m) => {
            requirePreparation(m);
            const observed = observedFields(state, m);
            require(observed.untimed === true && observed.filename === m.filename && observed.caption === m.caption
                && observed.preview_caption === m.caption && observed.anchor === m.anchor
                && observed.commercial_label === m.commercial_label && observed.ai_label === m.ai_label,
            "Private composer changed before Save draft");
        },
        navigateDedicated: open,
        composer, openEmptyComposer, attachExactShowcaseOffer, attachAndReopenFavorite,
        applyNativeDisclosures, setAndCommitLocalSlot, findUniquePrivateDraft, postsRow,
        assertAccount: async m => has(await scan(), rx("^\\d+ (?:text|link|button) ", m.account)),
        assertSelectedFile: async (state, filename) => {
            const selected = lines(state).filter(line => /(?:selected|Value: 1)/i.test(line)
                && line.includes(filename));
            require(selected.length === 1, "Native picker did not select the exact filename");
        },
        assertCaption: async m => until(state => exactCaption(state, m.caption), "the exact pasted caption"),
        assertExactOpenDraft: async (state, id) => draftId(state) === id,
        assertFinalConfirmationControl: async (intent, state) =>
            writeEnabled && !scope && typeof confirm === "function" && await confirm(intent, state),
        fieldsFromAX: observedFields,
        readTimeline: timeline,
        slotMatches,
    };
}

// Bind an already-authorized CUA native Browser Tab. In-app DOM-only tabs
// cannot use native input. Normal Chrome can use the App binding below.
function mayaNativeTabHost(tab) {
    requireMayaStudioRelease();
    if (typeof tab.goto !== "function" || typeof tab.reload !== "function") {
        throw Error("Native Work browser tab navigation unavailable");
    }
    return {
        surface: {
            getAXState: options => tab.getAXState(options),
            click: index => tab.click(index),
            paste: text => tab.paste(null, text),
            pressKey: value => tab.pressKey(null, value),
        },
        navigate: url => tab.goto(url),
        refresh: () => tab.reload(),
    };
}

async function mayaChromeWorkHost(app) {
    requireMayaStudioRelease();
    await app.pressKey("super+t");
    const empty = await app.getAXState({emit: false, disableDiffing: true});
    if (!/HTML content New Tab, URL: chrome:\/\/new-tab-page\//.test(empty)) {
        throw Error("Could not verify a new dedicated Chrome tab");
    }
    let activeUrl;
    let lastRead;
    let pendingNavigation;
    const selectedTab = state => state.split("\n").filter(line => /^\s*\d+ tab (?:\(selected, |\(settable, )/.test(line))
        .findIndex(line => /\(selected,/.test(line));
    const tabPosition = selectedTab(empty);
    if (tabPosition < 0) throw Error("The dedicated Chrome tab could not be identified");
    function canonical(url) {
        const parsed = new URL(url.startsWith("https://") ? url : "https://" + url);
        if (parsed.hostname === "www.tiktok.com") parsed.hostname = "tiktok.com";
        parsed.hash = "";
        parsed.searchParams.sort();
        return parsed.href;
    }
    async function foreground() {
        const state = await app.getAXState({emit: false, disableDiffing: true});
        const address = state.split("\n").find(line => /^\d+ standard window .*URL: /.test(line))
            ?.match(/URL: (\S+)/)?.[1];
        if (!activeUrl || !address || selectedTab(state) !== tabPosition) {
            throw Error("Dedicated Studio tab is not in the foreground");
        }
        const actual = canonical(address);
        if (actual !== activeUrl) {
            if (!pendingNavigation?.test(actual)) throw Error("Dedicated Studio navigation changed unexpectedly");
            activeUrl = actual;
            pendingNavigation = null;
        }
        return state;
    }
    const surface = {
        getAXState: async () => {
            lastRead = await foreground();
            return lastRead;
        },
        getScreenshot: async options => { await foreground(); return app.getScreenshot(options); },
        click: async index => {
            const rows = snapshot => snapshot.split("\n").map(line => line.trim());
            const before = rows(lastRead ?? "");
            const position = before.findIndex(line => line.startsWith(index + " "));
            if (position < 0) throw Error("No preceding read of this native control");
            const label = line => line?.replace(/^\d+ /, "");
            const now = rows(await foreground());
            let matches = now.map((line, i) => ({line, i}))
                .filter(({line}) => label(line) === label(before[position]));
            if (matches.length > 1) {
                matches = matches.filter(({i}) => label(now[i - 1]) === label(before[position - 1])
                    && label(now[i + 1]) === label(before[position + 1]));
            }
            if (matches.length !== 1) throw Error("Native control changed before click");
            const clicked = label(matches[0].line);
            if (clicked === "button Save draft" && new URL(activeUrl).pathname === "/tiktokstudio/upload") {
                pendingNavigation = /^https:\/\/tiktok\.com\/tiktokstudio\/content\?tab=draft$/;
            }
            if (clicked === "button" && new URL(activeUrl).searchParams.get("tab") === "draft") {
                pendingNavigation = /^https:\/\/tiktok\.com\/tiktokstudio\/upload\?draft_id=\d{8,24}&from=creator_center&open_editor=0$/;
            }
            return app.click(Number(matches[0].line.match(/^\d+/)[0]));
        },
        paste: async text => { await foreground(); return app.paste(text); },
        pressKey: async value => { await foreground(); return app.pressKey(value); },
    };
    return {
        surface,
        navigate: async url => {
            if (!/^https:\/\/www\.tiktok\.com\/tiktokstudio\//.test(url)) throw Error("Unexpected Studio URL");
            if (activeUrl) await foreground();
            await app.pressKey("super+l");
            await app.paste(url);
            await app.pressKey("Return");
            // Chrome may canonicalize away 'www'; keep this binding scoped to the same exact URL.
            activeUrl = canonical(url);
            for (let attempt = 0; attempt < 12; attempt++) {
                try { return await foreground(); } catch (error) {
                    if (attempt === 11) throw error;
                }
            }
        },
        refresh: async () => surface.pressKey("super+r"),
        close: async () => surface.pressKey("super+w"),
    };
}

function mayaShopVariant(surface, navigate) {
    const base = "https://shop.tiktok.com/us/pdp/";
    return async (m) => {
        if (!/^\d{8,24}$/.test(m.offer_id) || !m.variant) throw Error("Exact Shop variant required");
        await navigate(base + m.offer_id);
        const state = await surface.getAXState({emit: false, disableDiffing: true});
        const doc = state.split("\n").find(line => new RegExp(
            "URL: (?:https://)?shop\\.tiktok\\.com/us/pdp/(?:[^/ ]+/)?" + m.offer_id + "(?:[?#, ]|$)").test(line));
        const labels = m.variant.split("·").map(part => part.trim()).filter(Boolean);
        const selected = state.split("\n").map(line => line.trim())
            .filter(line => /selected|checked|Value: 1/i.test(line) && !/not selected|unchecked/i.test(line));
        const exact = labels.every(label => selected.some(line => {
            const cleaned = line.replace(/^\d+ (?:radio button|button|checkbox|text) /, "")
                .replace(/^\(selected\) /, "").replace(/, Value: 1$/, "").replace(/, (?:checked|selected)$/, "");
            return cleaned === label;
        }));
        const purchasable = state.split("\n").some(line => /^\s*\d+ button (?:Buy now|Add to cart)$/i.test(line))
            && !/^\s*\d+ (?:text|button) (?:Out of stock|Sold out|Unavailable)$/im.test(state);
        if (!(doc && exact && purchasable)) throw Error("The exact Shop variant and stock are not visible");
        return {offer_id: m.offer_id, variant: m.variant, purchasable: true, in_stock: true,
            evidence: "Exact selected variant and enabled purchase control on the exact Shop listing",
            checked_at: new Date().toISOString()};
    };
}

if (typeof module !== "undefined") module.exports = {mayaStudioNative, mayaShopVariant, mayaNativeTabHost, mayaChromeWorkHost, mayaPrivateScopeMatches, mayaNativeCreativeReadback};
