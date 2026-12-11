// Google Chrome's authorized CUA accessibility interface. The host must give
// this binding a dedicated Studio surface, never an owner's in-use composer.
function mayaStudioNative(app, {navigate, refresh, confirm, readVariant, writeEnabled = false} = {}) {
    const base = "https://www.tiktok.com/tiktokstudio/";
    const require = (ok, message) => { if (!ok) throw Error(message); };
    let savedTrack = null;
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
    async function open(url) {
        require(typeof navigate === "function" && url.startsWith(base), "Dedicated Studio navigation unavailable");
        savedTrack = null;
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
        add("offer_id", has(state, new RegExp("(?:/pdp/|[?&]product_id=)" + esc(m.offer_id) + "(?:[& ,)]|$)")));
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
        // Opening the editor to read the timeline does not save or change it.
        await click(state, /^\d+ button Sounds$/);
        const audio = await wait(/^\d+ text Audio$/);
        const match = timeline(audio, m);
        if (match.title) result.sound_title = m.sound_title;
        const sameNewlySaved = savedTrack?.title === m.sound_title
            && savedTrack?.artist === m.sound_artist && !result.draft_id;
        if (match.artist || match.title && sameNewlySaved) result.sound_artist = m.sound_artist;
        result.timeline_saved = match.title && (Boolean(result.draft_id) || sameNewlySaved);
        if (result.offer_id === m.offer_id && typeof readVariant === "function") {
            const variant = await readVariant(m);
            if (variant?.offer_id === m.offer_id && variant.variant === m.variant && variant.purchasable) {
                result.variant = variant.variant;
            }
        }
        if (writeEnabled) {
            await click(audio, /^\d+ button Save$/);
        } else {
            await click(audio, /^\d+ button Cancel$/);
        }
        return result;
    }

    async function openEmptyComposer(m) {
        require(writeEnabled, "Live workflow writes are disabled");
        await open(base + "upload");
        const state = await wait(/^\d+ button Select videos$/);
        require(!draftId(state) && !has(state, /^\d+ button (?:Resume|Discard)/), "Composer already has work");
        require((await readAccount(state, m)).account === m.account, "Studio account could not be verified before upload");
    }

    async function attachExactShowcaseOffer(m) {
        require(writeEnabled, "Live workflow writes are disabled");
        require(m.variant_evidence?.offer_id === m.offer_id && m.variant_evidence?.variant === m.variant
            && m.variant_evidence?.purchasable === true
            && Date.now() - Date.parse(m.variant_evidence?.checked_at) >= 0
            && Date.now() - Date.parse(m.variant_evidence?.checked_at) < 15 * 60 * 1000,
        "Fresh exact variant checkout evidence required before using listing-level Showcase stock");
        await click(await scan(), /^\d+ button Add$/);
        const kind = await wait(/^\d+ combo box .*Link type.*Products/);
        await click(kind, /^\d+ button Next$/);
        await click(await wait(/^\d+ button Showcase products$/), /^\d+ button Showcase products$/);
        await put(await wait(/^\d+ text field .*Search products/), /^\d+ text field .*Search products/, m.offer_id);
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
        await click(await wait(/^\d+ button Next$/), /^\d+ button Next$/);
        const name = /^\d+ text field \(settable\) Product name,/;
        await put(await wait(name), name, m.anchor);
        const verified = await wait(rx("^\\d+ text field \\(settable\\) Product name, Value: ", m.anchor));
        await click(verified, /^\d+ button Add$/);
        await wait(rx("^\\d+ (?:text|link|button) ", m.anchor));
    }

    async function attachAndReopenFavorite(m) {
        require(writeEnabled, "Live workflow writes are disabled");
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
        await click(reopened, /^\d+ button Save$/);
        savedTrack = {title: m.sound_title, artist: m.sound_artist};
    }

    async function applyNativeDisclosures() {
        require(writeEnabled, "Live workflow writes are disabled");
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
        require(writeEnabled, "Live workflow writes are disabled");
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
        const caption = rx("^\\d+ (?:text|link) ", m.caption.split("\n")[0]);
        const expected = one(state, caption);
        const edit = all[all.indexOf(expected) + 1];
        require(/^\d+ button$/.test(edit ?? ""), "Exact draft edit control missing");
        await clickLine(edit);
        const draft = await until(s => Boolean(draftId(s)), "native draft URL");
        return draftId(draft);
    }

    async function postsRow(m, knownPostId, {refresh: refreshNow}) {
        if (refreshNow) {
            require(typeof refresh === "function", "Studio refresh unavailable");
            await refresh();
        } else {
            await open(base + "content");
        }
        const state = await wait(/Search for post description/);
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
        inspectDraft,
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
            writeEnabled && typeof confirm === "function" && await confirm(intent, state),
        fieldsFromAX: observedFields,
        readTimeline: timeline,
        slotMatches,
    };
}

// Bind an already-authorized CUA native Browser Tab. In-app DOM-only tabs
// cannot use native input. Normal Chrome can use the App binding below.
function mayaNativeTabHost(tab) {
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
    await app.pressKey("super+t");
    const empty = await app.getAXState({emit: false, disableDiffing: true});
    if (!/HTML content New Tab, URL: chrome:\/\/new-tab-page\//.test(empty)) {
        throw Error("Could not verify a new dedicated Chrome tab");
    }
    let activeUrl;
    let lastRead;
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
        if (!activeUrl || !address || canonical(address) !== activeUrl) {
            throw Error("Dedicated Studio tab is not in the foreground");
        }
        return state;
    }
    const surface = {
        getAXState: async () => {
            lastRead = await foreground();
            return lastRead;
        },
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

if (typeof module !== "undefined") module.exports = {mayaStudioNative, mayaShopVariant, mayaNativeTabHost, mayaChromeWorkHost};
