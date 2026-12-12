// Use the installed Google Drive connector from the authorized host tools object.
function mayaLiveWorkspace(tools, {allowWrites = false, privateReservation, integrity, reviewSchema, journal, hashText, verifyRawVideo, creativePolicy} = {}) {
    const spreadsheet_id = "1SbUqvXPwUEn02goR2ps2plWaZaL5_a5NpFjCWR2rK1U";
    const queue = {title: "Posting Queue", sheetId: 1002254428, lastColumn: "W"};
    const review = {title: "Auto-Edit Review", sheetId: 12112026, lastColumn: "N"};
    const calendar = {title: "Posting Calendar", sheetId: 1328113892, lastColumn: "F"};
    const approved = "1NNuxBGpg0p250bT_KB5sMOn56T12miMc";
    const scheduled = "1pRu-b7booavn_jCeLSmiwPsrIO7xGqoN";
    const account = "@maya._.finds";
    const uploads = new Set();
    const schema = reviewSchema ?? (typeof require === "function" ? require("./maya_review_schema.json") : null);
    const lower = value => String(value ?? "").trim().toLowerCase();
    const profileOf = value => schema?.profiles[lower(value)];
    const approvedReview = value => schema?.statuses.includes(lower(value));
    const fields = "formattedValue,userEnteredValue,effectiveValue,dataValidation,chipRuns,hyperlink,textFormatRuns,note";
    const insist = (ok, message) => { if (!ok) throw Error(message); };
    const scope = privateReservation && Object.freeze({...privateReservation});
    const canReservePrivate = m => scope && m.mode === "UNTIMED_PRIVATE_DRAFT" && m.target_at === null
        && m.calendar_row === null && m.publishing_status === "HOLD" && m.account === account
        && ["queue_row", "drive_id", "approved_sha256"].every(key => scope[key] != null && m[key] === scope[key]);
    const generalWrite = allowWrites && !scope;
    const signatures = {
        "Posting Queue": {2: "Post caption", 8: "Posting status", 9: "Offer ID", 10: "Approved filename",
            12: "Drive file ID", 13: "Approved SHA-256", 20: "Acceptance evidence and blocker",
            21: "Independent QC"},
        "Posting Calendar": {0: "Date", 1: "Time", 3: "Calendar status", 4: "Native record",
            5: "Evidence / next action"},
    };

    async function call(action, args) {
        const result = await tools["mcp__codex_apps__google_drive_" + action](args);
        insist(!result.isError && result.structuredContent, "Google connector " + action + " failed");
        return result.structuredContent;
    }

    const range = (tab, row) => "'" + tab.title + "'!A" + row + ":" + tab.lastColumn + row;
    const value = (cells, col) => cells[col]?.formattedValue ?? "";
    const id = (text, rx) => text.match(rx)?.[1] ?? null;
    const rowNumber = (value) => Number.isInteger(value) && value >= 6;
    const stable = (value) => JSON.stringify(value);

    function nativeId(value) {
        insist(typeof value === "string" && /^\d{8,24}$/.test(value), "Invalid native ID");
        return value;
    }

    function rowCells(book, tab, row) {
        insist(book.spreadsheetId === spreadsheet_id, "Wrong spreadsheet");
        const sheet = book.sheets?.find(s => s.properties?.sheetId === tab.sheetId
            && s.properties?.title === tab.title);
        const position = row - 1;
        for (const grid of sheet?.data ?? []) {
            const offset = position - (grid.startRow ?? 0);
            if ((grid.startColumn ?? 0) === 0 && grid.rowData?.[offset]) {
                return grid.rowData[offset].values ?? [];
            }
        }
        throw Error("Missing " + tab.title + " row " + row);
    }

    function wallTime(stamp) {
        const parts = stamp.match(/^(\d{4}-\d{2}-\d{2})T(\d{2}):(\d{2}):00[+-]\d{2}:\d{2}$/);
        insist(parts, "An exact slot with offset is required");
        const hour = Number(parts[2]);
        return [parts[1], (hour % 12 || 12) + ":" + parts[3] + (hour >= 12 ? " PM" : " AM")];
    }

    async function readRows(m) {
        const privateMode = m.mode === "UNTIMED_PRIVATE_DRAFT";
        insist(rowNumber(m.queue_row) && (privateMode ? m.target_at === null && m.calendar_row === null
            && m.publishing_status === "HOLD" : rowNumber(m.calendar_row)), "Exact queue and applicable calendar required");
        const ranges = [range(queue, 5), range(queue, m.queue_row)];
        if (!privateMode) ranges.push(range(calendar, 5), range(calendar, m.calendar_row));
        const got = await call("get_spreadsheet_cells", {spreadsheet_id, cell_fields: fields, ranges});
        for (const tab of privateMode ? [queue] : [queue, calendar]) {
            const header = rowCells(got, tab, 5);
            for (const [col, name] of Object.entries(signatures[tab.title])) {
                insist(value(header, col) === name, "Changed " + tab.title + " header " + name);
            }
        }
        const q = rowCells(got, queue, m.queue_row);
        for (const [field, col] of Object.entries({caption: 2, offer_id: 9, filename: 10,
                                                  drive_id: 12, approved_sha256: 13})) {
            insist(value(q, col) === m[field], "Queue " + field + " changed");
        }
        if (privateMode) {
            const status = value(q, 8);
            const reserved = id(status, /^Reserved · verified private Studio draft (\d{8,24}) · untimed(?: · Publishing HOLD)?$/)
                === m.draft_id && Boolean(m.draft_id);
            return {q, reserved, written: false, unclaimed: /^(?:Ready|Eligible)(?: · .*)?$/.test(status)};
        }
        const c = rowCells(got, calendar, m.calendar_row);
        const [date, time] = wallTime(m.target_at);
        insist(value(c, 0) === date && value(c, 1).toUpperCase() === time, "Calendar time changed");
        const qStatus = value(q, 8);
        const cStatus = value(c, 3);
        const stagedId = id(qStatus, /^Reserved · verified private Studio draft (\d{8,24}) · /);
        const calendarDraft = id(value(c, 4), /[?&]draft_id=(\d{8,24})/);
        const queueReceipt = qStatus.match(/^(Scheduled|Published) · native Studio verified · (\S+) · (\d{8,24})$/);
        const calendarReceipt = id(value(c, 4), /^https:\/\/www\.tiktok\.com\/@maya\._\.finds\/video\/(\d{8,24})$/);
        const reserved = stagedId === m.draft_id && calendarDraft === m.draft_id
            && qStatus.endsWith(" · " + m.target_at)
            && cStatus === "Reserved · private Studio draft awaiting approval";
        const title = (m.queue_status ?? "").replace(/^./, c => c.toUpperCase());
        const written = Boolean(m.post_id && queueReceipt?.[1] === title
            && queueReceipt[2] === m.target_at && queueReceipt[3] === m.post_id
            && cStatus === title + " · native Studio verified" && calendarReceipt === m.post_id
            && value(q, 20).includes("V2 draft " + m.draft_id + " → post " + m.post_id)
            && value(c, 5).includes("V2 draft " + m.draft_id + " → post " + m.post_id));
        const unclaimed = /^(?:Ready|Eligible)(?: · .*)?$/.test(qStatus)
            && /^(?:Open|Available|Unassigned)(?: · .*)?$/.test(cStatus) && !value(c, 4);
        return {q, c, reserved, written, unclaimed};
    }

    async function file(m) {
        const data = await call("get_file_metadata", {
            fileId: m.drive_id, fields: "id,name,parents,mimeType,sha256Checksum,trashed,modifiedTime",
        });
        const parents = data.parent_ids ?? [];
        insist(data.id === m.drive_id && data.title === m.filename
            && data.mime_type === "video/mp4" && data.sha256_checksum === m.approved_sha256,
        "Drive file, filename, MIME type or SHA-256 changed");
        insist(parents.includes(approved) !== parents.includes(scheduled),
            "Drive file is not in exactly one Maya inventory folder");
        return {drive_id: data.id, filename: data.title, approved_sha256: data.sha256_checksum,
            drive_parent: parents.includes(approved) ? approved : scheduled, parents: [...parents].sort()};
    }

    function qcFrom(rows, m) {
        const note = rows.q[22]?.note ?? "";
        const digest = id(note, /^V2 independent QC: ([a-f0-9]{64})$/m);
        const identity = "Studio draft " + m.draft_id + " · Approved Drive " + m.drive_id
            + " · SHA-256 " + m.approved_sha256;
        return {status: value(rows.q, 21), draft_id: m.draft_id, drive_id: m.drive_id,
            approved_sha256: m.approved_sha256, qc_sha256: note.split("\n")[1] === identity ? digest : null,
            checked_at: new Date().toISOString()};
    }

    async function uploadApproved(ticket) {
        insist(generalWrite && integrity, "Authorized policy-checked Drive upload is disabled");
        const m = ticket.handoff;
        const age = Date.now() - Date.parse(ticket.at);
        insist(ticket.action === "upload_approved_drive" && /^[a-f0-9]{32}$/.test(ticket.intent)
            && age >= 0 && age < 5 * 60 * 1000 && m?.folder_id === approved
            && ticket.handoff_sha256 === await integrity.hash(m) && !uploads.has(ticket.intent),
        "New checkpointed Approved upload intent required");
        const options = {privateDraft: m.mode === "UNTIMED_PRIVATE_DRAFT"};
        await integrity.verifyUpload(m, options);
        const lookup = await call("search", {topn: 2, best_effort_fetch: false,
            special_filter_query_str: "trashed = false and '" + approved + "' in parents and name = '" + m.filename + "'"});
        insist(Array.isArray(lookup.results), "Unable to reconcile existing Approved exports");
        if (lookup.results.length === 1 && !lookup.next_page_token) {
            const match = lookup.results[0].id;
            insist(match, "Existing Drive export identity unavailable");
            const existing = await file({...m, drive_id: match, approved_sha256: m.sha256});
            insist(existing.drive_parent === approved, "Existing export moved outside Approved");
            return existing;
        }
        insist(lookup.results.length === 0 && !lookup.next_page_token, "Conflicting Approved export names");
        await integrity.verifyUpload(m, options);
        uploads.add(ticket.intent);
        const saved = await call("upload_file", {file_uri: m.path, file_name: m.filename,
            mime_type: "video/mp4", parent_folder_id: approved});
        insist(saved.success === true && saved.id, "Approved upload response is uncertain; reconcile by name and hash");
        const verified = await file({...m, drive_id: saved.id, approved_sha256: m.sha256});
        insist(verified.drive_parent === approved, "Uploaded export is outside Approved");
        return verified;
    }

    async function inspectDraft(manifest) {
        nativeId(manifest.draft_id);
        const [current, media] = await Promise.all([readRows(manifest), file(manifest)]);
        insist(current.reserved && media.drive_parent === approved,
            "Draft, queue reservation, calendar reservation or Approved parent disagrees");
        return {queue_row: manifest.queue_row, calendar_row: manifest.calendar_row,
            draft_id: manifest.draft_id, target_at: manifest.target_at,
            ...(manifest.mode === "UNTIMED_PRIVATE_DRAFT" ? {publishing_status: "HOLD"} : {}),
            caption: value(current.q, 2), offer_id: value(current.q, 9),
            hook: value(current.q, 3), variant: value(current.q, 15),
            sound: value(current.q, 19), queue_qc: qcFrom(current, manifest), ...media};
    }

    function writeCell(tab, row, cells, col, text) {
        const cell = cells[col] ?? {};
        insist(!cell.userEnteredValue?.formulaValue && !cell.dataValidation
            && !cell.chipRuns?.length && !cell.textFormatRuns?.length
            && (!cell.hyperlink || cell.hyperlink === cell.userEnteredValue?.stringValue),
        "Unsafe structured cell in " + tab.title + " row " + row + ", column " + (col + 1));
        return {updateCells: {start: {sheetId: tab.sheetId, rowIndex: row - 1, columnIndex: col},
            rows: [{values: [{userEnteredValue: {stringValue: text}}]}], fields: "userEnteredValue"}};
    }

    async function preflightPrivateReservation(m, {challenge} = {}) {
        insist(!allowWrites && canReservePrivate(m) && integrity
            && typeof tools.mcp__codex_apps__google_drive_batch_update_spreadsheet === "function",
        "Scoped private queue writer or creative guard unavailable");
        await integrity.validate(m, {privateDraft: true});
        const [current, media] = await Promise.all([readRows(m), file(m)]);
        insist(current.unclaimed && value(current.q, 21) === "HOLD" && media.drive_parent === approved,
            "Exact unclaimed queue row with Publishing HOLD required");
        writeCell(queue, m.queue_row, current.q, 8, value(current.q, 8));
        // Match and replace the same literal in the one reservation cell. A
        // concurrent change cannot match this request and gets caught below.
        const status = value(current.q, 8);
        const checked = await call("batch_update_spreadsheet", {spreadsheet_id, requests: [{findReplace: {
            find: status, replacement: status, matchEntireCell: true, matchCase: true,
            range: {sheetId: queue.sheetId, startRowIndex: m.queue_row - 1, endRowIndex: m.queue_row,
                startColumnIndex: 8, endColumnIndex: 9},
        }}]});
        insist(checked.spreadsheetId === spreadsheet_id && checked.replies?.length === 1
            && checked.replies[0]?.findReplace?.occurrencesChanged === 1,
        "Queue writer could not verify the exact reservation cell");
        const after = await readRows(m);
        insist(stable(current) === stable(after), "Queue changed during writer preflight");
        const proof = {queue_row: m.queue_row, private_only: true, publishing_status: "HOLD", ...media};
        if (challenge !== undefined) {
            insist(typeof challenge === "string" && /^[a-f0-9-]{36}$/.test(challenge)
                && typeof integrity.hash === "function", "Exact private preflight challenge required");
            return {...proof, challenge, manifest_sha256: await integrity.hash(m), checked_at: new Date().toISOString()};
        }
        return proof;
    }

    async function reserveDraft(m, observed) {
        if (scope) {
            insist(!allowWrites && canReservePrivate(m) && integrity, "Private queue reservation is outside its scope");
            const {binding, content} = await integrity.validate(m, {privateDraft: true});
            const actual = observed.creative_preview;
            const age = Date.now() - Date.parse(actual?.checked_at);
            insist(actual?.draft_id === m.draft_id && actual.creative_binding === binding && age >= 0 && age < 900000
                && actual.full_playback === true && actual.footage_matches === true && actual.studio_text_layers === 0
                && stable(actual.visible_text) === stable(content.visible_text)
                && ["variant", "sound_title", "sound_artist", "commercial_label", "ai_label", "anchor", "account"]
                    .every(key => typeof m[key] === "string" && m[key] && observed[key] === m[key])
                && observed.preview_caption === m.caption && observed.timeline_saved === true,
            "Fresh verified native creative, product, music and disclosure evidence required");
        }
        nativeId(m.draft_id);
        insist(observed.draft_id === m.draft_id && observed.draft_private === true
            && observed.draft_reopened === true && observed.filename === m.filename
            && observed.caption === m.caption && observed.target_at === m.target_at
            && observed.offer_id === m.offer_id, "Exact reopened native draft required");
        const [before, media] = await Promise.all([readRows(m), file(m)]);
        if (before.reserved) return inspectDraft(m);
        insist(before.unclaimed && media.drive_parent === approved && (!scope || value(before.q, 21) === "HOLD"),
            "Sheet rows are not open for this draft");
        const current = await readRows(m);
        insist(stable(current) === stable(before), "Sheet rows changed before reservation");
        const url = "https://www.tiktok.com/tiktokstudio/upload?from=creator_center&draft_id="
            + m.draft_id + "&open_editor=0";
        const privateMode = m.mode === "UNTIMED_PRIVATE_DRAFT";
        insist(!privateMode || observed.untimed === true, "Native draft has a posting time");
        const requests = [writeCell(queue, m.queue_row, current.q, 8,
            "Reserved · verified private Studio draft " + m.draft_id + " · "
            + (privateMode ? "untimed · Publishing HOLD" : m.target_at))];
        if (!privateMode) requests.push(
            writeCell(calendar, m.calendar_row, current.c, 3, "Reserved · private Studio draft awaiting approval"),
            writeCell(calendar, m.calendar_row, current.c, 4, url));

        insist(generalWrite || canReservePrivate(m), "Live workflow writes are disabled");
        await call("batch_update_spreadsheet", {spreadsheet_id, requests});
        return inspectDraft(m);
    }

    async function reconcileRevision(proposal, manifest, clearance, {preview = true} = {}) {
        insist(integrity && proposal.status === "pending_exact_queue_revision"
            && rowNumber(proposal.queue_row) && Number.isInteger(proposal.review_row) && proposal.review_row >= 2,
        "Exact reviewed successor proposal required");
        insist(proposal.queue_row === manifest.queue_row && proposal.review_drive_id === manifest.drive_id
            && proposal.review_sha256 === manifest.approved_sha256 && proposal.review_filename === manifest.filename
            && proposal.offer_id === manifest.offer_id && proposal.caption === manifest.caption
            && proposal.hook === manifest.hook && manifest.mode === "UNTIMED_PRIVATE_DRAFT",
        "Auto-Edit successor no longer matches the approved private manifest");
        await integrity.validate(manifest, {privateDraft: true});
        const read = async () => {
            const book = await call("get_spreadsheet_cells", {spreadsheet_id, cell_fields: fields,
                ranges: [range(queue, 5), range(queue, proposal.queue_row), range(review, 1), range(review, proposal.review_row)]});
            const header = rowCells(book, queue, 5);
            const approvalHeader = rowCells(book, review, 1);
            insist(Object.entries(signatures[queue.title]).every(([col, expected]) => value(header, col) === expected)
                && Object.entries({1: "Hook treatment", 2: "Hook text", 3: "Individual caption",
                    6: "Review Drive file ID", 7: "Review SHA-256", 9: "Source Drive file ID",
                    10: "Source SHA-256", 11: "Exact offer ID", 12: "Review status"})
                    .every(([col, expected]) => value(approvalHeader, col) === expected),
            "Queue or Auto-Edit Review columns changed");
            return {q: rowCells(book, queue, proposal.queue_row), r: rowCells(book, review, proposal.review_row)};
        };
        const [current, media] = await Promise.all([read(), file(manifest)]);
        const {q, r} = current;
        insist(media.drive_parent === approved && value(r, 6) === manifest.drive_id
            && value(r, 7) === manifest.approved_sha256 && value(r, 9) === proposal.current_drive_id
            && value(r, 10) === proposal.current_sha256 && value(r, 3) === manifest.caption
            && value(r, 2) === proposal.hook
            && profileOf(value(r, 1)) === manifest.creative_approval.content.profile
            && (value(r, 11) || value(q, 9)) === manifest.offer_id
            && approvedReview(value(r, 12)),
        "Reviewed media, source or creative approval changed");
        if (value(q, 12) === manifest.drive_id && value(q, 13) === manifest.approved_sha256) {
            insist(value(q, 10) === manifest.filename && value(q, 2) === manifest.caption,
                "Existing promoted revision has inconsistent queue fields");
            return {action: "already_current", queue_row: proposal.queue_row};
        }
        insist(value(q, 12) === proposal.current_drive_id && value(q, 13) === proposal.current_sha256
            && /^(?:Ready|Eligible|Held)(?:$| · )/i.test(value(q, 8))
            && !/\b(?:scheduled|published|reserv\w*|draft|fail\w*|pending|quarantin\w*)\b/i.test(value(q, 8)),
        "Preserve the existing queue assignment or native receipt");
        const age = Date.now() - Date.parse(clearance?.checked_at);
        insist(age >= 0 && age < 15 * 60 * 1000 && clearance?.native_clear === true
            && clearance?.source_sha256 === proposal.current_sha256
            && clearance?.approved_sha256 === manifest.approved_sha256, "Fresh exact duplicate reconciliation required");
        const note = "V2 Auto-Edit Review row " + proposal.review_row + " · prior Drive " + proposal.current_drive_id
            + " · SHA-256 " + proposal.current_sha256 + " · Publishing HOLD";
        const updates = {
            2: manifest.caption, 3: proposal.hook, 8: "Ready · untimed private preparation · Publishing HOLD",
            9: manifest.offer_id, 10: manifest.filename, 11: "https://drive.google.com/file/d/" + manifest.drive_id + "/view",
            12: manifest.drive_id, 13: manifest.approved_sha256,
            20: [value(q, 20), note].filter(Boolean).join("\n"), 21: "HOLD",
        };
        if (preview) return {action: "proposed", queue_row: proposal.queue_row, changed_columns: Object.keys(updates)};
        insist(generalWrite, "Live workflow writes are disabled");
        insist(stable(await read()) === stable(current), "Queue or review changed before exact revision write");
        const requests = Object.entries(updates).map(([col, contents]) =>
            writeCell(queue, proposal.queue_row, q, Number(col), contents));
        await call("batch_update_spreadsheet", {spreadsheet_id, requests});
        const after = await read();
        insist(Object.entries(updates).every(([col, contents]) => value(after.q, col) === contents),
            "Exact queue revision readback failed");
        return {action: "verified_current", queue_row: proposal.queue_row};
    }

    function fileId(text) {
        return id(text, /^https:\/\/drive\.google\.com\/file\/d\/([A-Za-z0-9_-]+)\/view(?:[?#].*)?$/);
    }

    async function metadata(fileId) {
        const data = await call("get_file_metadata", {
            fileId, fields: "id,name,parents,mimeType,size,sha256Checksum,trashed,webViewLink",
        });
        insist(data.id === fileId && data.trashed !== true, "Exact Drive file not available");
        return data;
    }

    async function reviewRow(spec) {
        const got = await call("get_spreadsheet_cells", {spreadsheet_id, cell_fields: fields, ranges: [
            range(queue, 5), range(queue, spec.queue_row), range(review, 1), range(review, spec.review_row),
        ]});
        const h = rowCells(got, queue, 5);
        const rh = rowCells(got, review, 1);
        insist(Object.entries({...signatures[queue.title], 3: "Existing hook", 11: "Exact Drive link",
            22: "Dec 11 QC evidence"}).every(([c, name]) => value(h, c) === name)
            && Object.entries({1: "Hook treatment", 2: "Hook text", 3: "Individual caption", 4: "Caption file",
                5: "Review MP4", 6: "Review Drive file ID", 7: "Review SHA-256", 9: "Source Drive file ID",
                10: "Source SHA-256", 11: "Exact offer ID", 12: "Review status", 13: "QC"})
                .every(([c, name]) => value(rh, c) === name), "Exact review and queue headers required");
        return {q: rowCells(got, queue, spec.queue_row), r: rowCells(got, review, spec.review_row)};
    }

    async function competingQueueRow(spec, deliveredId) {
        const got = await call("get_spreadsheet_range", {
            spreadsheet_id, sheet_name: queue.title, range: "I6:N1000",
        });
        const hashes = new Set([spec.predecessor_sha256, spec.review_sha256]);
        const ids = new Set([spec.predecessor_id, spec.review_id, deliveredId].filter(Boolean));
        insist(Array.isArray(got.values), "Master Posting Queue inventory readback unavailable");
        return got.values.some((row, index) => index + 6 !== spec.queue_row
            && (ids.has(row[4]) || hashes.has(row[5])));
    }

    async function approvedCopies(source) {
        const matches = [];
        let page;
        const seen = new Set();
        do {
            const listed = await call("list_folder_page", {
                url: "https://drive.google.com/drive/folders/" + approved, page_size: 100,
                ...(page ? {page_token: page} : {}),
            });
            insist(Array.isArray(listed.files), "Approved inventory readback failed");
            const plausible = listed.files.filter(entry => entry.title === source.title
                || entry.mime_type === "video/mp4" && (entry.size == null || String(entry.size) === String(source.size)));
            matches.push(...await Promise.all(plausible.map(entry => metadata(entry.id))));
            page = listed.next_page_token;
            insist(!page || !seen.has(page), "Repeated Approved folder page");
            seen.add(page);
        } while (page);
        return matches.filter(entry => entry.title === source.title || entry.sha256_checksum === source.sha256_checksum);
    }

    function reviewEvidence(r, spec) {
        const profile = profileOf(value(r, 1));
        const lines = value(r, 2).split(" / ").map(part => part.trim());
        insist(approvedReview(value(r, 12)) && profile && lines.length === 2 && lines.every(Boolean),
            "Recognized approved creative status and two-line hook profile required");
        const hook = profile === "serif" ? [lines[0].replace(/^♥(.*)♥$/, "$1"), lines[1]]
            : [lines[0], lines[1].replace(/ +♡$/, "")];
        const expected = profile === "serif" ? ["♥" + hook[0] + "♥", hook[1]]
            : [hook[0], hook[1] + "  ♡"];
        insist(stable(lines) === stable(expected)
            && !hook.join(" ").normalize("NFKC").toLowerCase().replace(/[^\p{L}\p{N}]/gu, "")
                .includes("adimayearnacommission"), "Unexpected or prohibited visible overlay");
        const evidence = value(r, 13);
        const captionClaims = [...evidence.matchAll(/(?:Exact saved caption preserved, SHA-256|Caption SHA-256) ([a-f0-9]{64})\./g)];
        const rawClaims = [...evidence.matchAll(/^Raw ([A-Za-z0-9_.-]+\.mp4) SHA-256 ([a-f0-9]{64})\./gm)];
        insist(captionClaims.length === 1 && rawClaims.length === 1, "Unambiguous separate raw-video and caption hashes required");
        const [, rawFilename, rawHash] = rawClaims[0];
        const captionHash = captionClaims[0][1];
        const legacyQC = /Decoded all \d+ export frames/.test(evidence)
            && evidence.includes("visually checked the full timeline and typography")
            && evidence.includes("MP4 and caption hashes matched Drive");
        const followupQC = /Full decode of \d+ frames, visually reviewed across \d+\.\d+ s, caption preserved\./.test(evidence)
            && /Frame comparison outside hook band minimum SSIM 0\.\d+\./.test(evidence)
            && evidence.includes("Both uploaded hashes matched Drive.");
        insist(new Set([rawHash, captionHash, spec.review_sha256]).size === 3
            && new RegExp("\\b(?:Posting Queue row |Showcase recheck Q)" + spec.queue_row + "\\.").test(evidence)
            && (legacyQC || followupQC),
        "Full creative QC and exact row, source and caption evidence required");
        return {profile, hook: hook.join(" / "), visible: lines, evidence, captionHash, rawFilename, rawHash};
    }

    async function deliverReviewed(spec, {preview = true, includeHandoff = false, repairSource = false} = {}) {
        insist(schema && integrity && creativePolicy && typeof hashText === "function" && typeof verifyRawVideo === "function",
            "Shared schema, policy and caption checksum verification required");
        insist(rowNumber(spec.queue_row) && Number.isInteger(spec.review_row) && spec.review_row >= 2
            && [spec.predecessor_id, spec.review_id].every(v => typeof v === "string" && /^[A-Za-z0-9_-]+$/.test(v))
            && [spec.predecessor_sha256, spec.review_sha256].every(v => typeof v === "string" && /^[a-f0-9]{64}$/.test(v))
            && spec.review_id !== spec.predecessor_id && spec.review_sha256 !== spec.predecessor_sha256,
        "Exact reviewed delivery identity required");
        const key = "review:" + spec.queue_row + ":" + spec.review_sha256;
        let checkpoint = !preview && journal ? await journal.read(key) : null;
        const [sheet, source, predecessor] = await Promise.all([
            reviewRow(spec), metadata(spec.review_id), metadata(spec.predecessor_id),
        ]);
        const {q, r} = sheet;
        const qa = reviewEvidence(r, spec);
        insist(await verifyRawVideo(qa.rawFilename) === qa.rawHash, "Original source MP4 bytes disagree with Review lineage");
        const caption = value(r, 3);
        const offer = value(r, 11);
        insist(value(r, 6) === spec.review_id && fileId(value(r, 5)) === spec.review_id
            && value(r, 7) === spec.review_sha256 && value(r, 9) === spec.predecessor_id
            && value(r, 10) === spec.predecessor_sha256 && /^[0-9]{8,24}$/.test(offer)
            && (!value(q, 9) || value(q, 9) === offer) && value(q, 2) === caption
            && await hashText(caption) === qa.captionHash, "Review-to-Queue source, offer or caption mismatch");
        const captionId = fileId(value(r, 4));
        insist(captionId && captionId !== spec.review_id, "Exact reviewed caption sidecar required");
        const sidecar = await metadata(captionId);
        insist(sidecar.mime_type === "text/plain" && sidecar.parent_ids?.includes(schema.review_folder)
            && sidecar.sha256_checksum === qa.captionHash, "Reviewed caption sidecar checksum or parent changed");
        insist(source.mime_type === "video/mp4" && source.parent_ids?.includes(schema.review_folder)
            && source.sha256_checksum === spec.review_sha256 && /^.+\.mp4$/i.test(source.title) && Number(source.size) > 0
            && predecessor.mime_type === "video/mp4" && predecessor.parent_ids?.includes(approved)
            && predecessor.sha256_checksum === spec.predecessor_sha256, "Review or predecessor Drive evidence changed");
        const currentId = value(q, 12);
        const currentHash = value(q, 13);
        const currentStatus = value(q, 8);
        const protectedStatus = /^(?:scheduled|published)\b|\b(?:reserv\w*|draft|fail\w*|pending verification|quarantin\w*|unresolved|processing|retry)\b/i;
        const currentSuccessor = currentHash === spec.review_sha256 && currentStatus === schema.delivery_status;
        insist(currentSuccessor || !protectedStatus.test(currentStatus)
            && (/^(?:Ready|Eligible|Held)(?:$| · )/i.test(currentStatus) || approvedReview(currentStatus))
            && currentId === spec.predecessor_id && currentHash === spec.predecessor_sha256
            && fileId(value(q, 11)) === spec.predecessor_id && value(q, 10) === predecessor.title
            && ["", "HOLD"].includes(value(q, 21)), "Preserve scheduled, reserved, published or unresolved queue media");
        const matches = await approvedCopies(source);
        insist(matches.length <= 1, "Multiple Approved copies match the exact revision");
        let delivered = matches[0];
        const confirmCopy = entry => insist(entry && entry.id !== source.id && entry.title === source.title
            && entry.sha256_checksum === source.sha256_checksum && String(entry.size) === String(source.size)
            && entry.mime_type === "video/mp4" && entry.parent_ids?.length === 1 && entry.parent_ids[0] === approved,
        "Approved copy filename, SHA-256, size or parent differs");
        if (delivered) confirmCopy(delivered);
        if (currentSuccessor) {
            insist(delivered?.id === currentId && value(q, 10) === source.title && fileId(value(q, 11)) === currentId
                && value(q, 3) === qa.hook && value(q, 9) === offer && value(q, 21) === "HOLD"
                && (q[22]?.note ?? "").includes("V2 reviewed revision " + spec.review_id),
            "Queue reports delivery without the exact Approved copy and lineage");
            const prefix = "V2 creative handoff: ";
            const noteLines = (q[22]?.note ?? "").split("\n");
            const line = noteLines.slice().reverse().find(entry => entry.startsWith(prefix));
            insist(line, "Verified Queue creative evidence missing");
            let handoff = JSON.parse(line.slice(prefix.length));
            insist(handoff.drive_id === currentId && handoff.approved_sha256 === source.sha256_checksum
                && handoff.caption === caption && handoff.hook === qa.hook && handoff.offer_id === offer
                && handoff.queue_row === spec.queue_row && handoff.filename === source.title
                && stable(handoff.creative_approval?.content?.visible_text) === stable(qa.visible),
            "Existing Queue creative handoff differs from the reviewed revision");
            await integrity.validate(handoff, {privateDraft: true});
            if (handoff.source_sha256 !== qa.rawHash || handoff.asset_id !== "source-" + qa.rawHash) {
                insist(repairSource && !preview && generalWrite && journal && checkpoint?.stage === "complete"
                    && checkpoint.id === currentId && handoff.source_sha256 === qa.captionHash
                    && handoff.asset_id === "source-" + qa.captionHash
                    && await integrity.hash(checkpoint.queue_handoff) === await integrity.hash(handoff),
                "Incorrect source lineage requires the exact verified repair");
                const asset_id = "source-" + qa.rawHash;
                const content = {...handoff.creative_approval.content, asset_id, source_sha256: qa.rawHash};
                const final_export_qc = {...handoff.creative_approval.final_export_qc,
                    binding_sha256: await integrity.hash(content)};
                handoff = {...handoff, asset_id, source_sha256: qa.rawHash, creative_approval: {content, final_export_qc}};
                await integrity.validate(handoff, {privateDraft: true});
                insist(stable(await reviewRow(spec)) === stable(sheet), "Queue or Review changed before source repair");
                noteLines[noteLines.lastIndexOf(line)] = prefix + JSON.stringify(handoff);
                noteLines.push("V2 source repair: verified original " + qa.rawFilename + " SHA-256 " + qa.rawHash
                    + ". The previous source field contained caption SHA-256 " + qa.captionHash + ".");
                await call("batch_update_spreadsheet", {spreadsheet_id, requests: [{updateCells: {
                    start: {sheetId: queue.sheetId, rowIndex: spec.queue_row - 1, columnIndex: 22},
                    rows: [{values: [{note: noteLines.join("\n")}]}], fields: "note",
                }}]});
                const after = await reviewRow(spec);
                const expected = {q: q.map((cell, i) => i === 22 ? {...cell, note: noteLines.join("\n")} : cell), r};
                insist(stable(after) === stable(expected), "Exactly one queue evidence note must change during source repair");
            }
            if (repairSource && !preview && generalWrite && checkpoint?.stage === "complete"
                && checkpoint.id === currentId && checkpoint.queue_handoff?.source_sha256 === qa.captionHash) {
                insist(await journal.compareSet(key, checkpoint, {...checkpoint, queue_handoff: handoff,
                    source_repair: {raw_filename: qa.rawFilename, raw_sha256: qa.rawHash, prior_caption_sha256: qa.captionHash}}),
                "Concurrent source repair changed the checkpoint");
            }
            if (!preview && generalWrite && checkpoint?.stage === "sheet_intent" && checkpoint.id === currentId) {
                insist(await journal.compareSet(key, checkpoint, {...checkpoint, stage: "complete"}),
                    "Concurrent Review delivery changed its checkpoint");
            }
            return {action: "already_delivered", queue_row: spec.queue_row, id: currentId,
                title: source.title, sha256: source.sha256_checksum, parent_id: approved,
                ...(includeHandoff ? {queue_handoff: handoff} : {})};
        }
        insist(!await competingQueueRow(spec, delivered?.id), "A competing queue row already owns this revision");
        const content = {creative_policy: creativePolicy, asset_id: "source-" + qa.rawHash,
            source_sha256: qa.rawHash, media_sha256: spec.review_sha256, caption,
            profile: qa.profile, visible_text: qa.visible, disclosure: null};
        const creativeApproval = {content, final_export_qc: {decision: "pass", full_playback: true,
            footage_matches: true, unexpected_text_layers: 0, visible_text: qa.visible,
            binding_sha256: await integrity.hash(content), reviewer: "Recorded Auto-Edit creative QC",
            checked_at: new Date().toISOString(), evidence: "Auto-Edit Review row " + spec.review_row + ". " + qa.evidence}};
        const handoff = {mode: "UNTIMED_PRIVATE_DRAFT", target_at: null, calendar_row: null, publishing_status: "HOLD",
            creative_policy: creativePolicy, creative_approval: creativeApproval, asset_id: content.asset_id,
            source_sha256: content.source_sha256, approved_sha256: spec.review_sha256, filename: source.title,
            caption, offer_id: offer, hook: qa.hook, queue_row: spec.queue_row};
        await integrity.validate(handoff, {privateDraft: true});
        const identity = {queue_row: spec.queue_row, title: source.title, sha256: source.sha256_checksum, parent_id: approved};
        for (const col of [3, 8, 9, 10, 11, 12, 13, 20, 21, 22]) {
            writeCell(queue, spec.queue_row, q, col, value(q, col));
        }
        if (preview) return {action: delivered ? "recover_existing_copy" : "proposed_delivery", ...identity};
        insist(generalWrite && journal, "Reviewed delivery writes are disabled or lack a durable journal");

        const save = async next => {
            insist(await journal.compareSet(key, checkpoint, next), "Concurrent Review delivery changed its checkpoint");
            checkpoint = next;
        };
        if (!delivered) {
            insist(!checkpoint, "Earlier Drive copy is unresolved; inspect the Approved folder before another copy");
            insist(stable(await reviewRow(spec)) === stable(sheet)
                && !await competingQueueRow(spec), "Queue or review changed before the Drive copy");
            await save({stage: "copy_intent", ...identity, review_id: source.id});
            const copied = await call("copy_file", {
                url: "https://drive.google.com/file/d/" + source.id + "/view",
                parent_folder: approved, new_title: source.title,
            });
            insist(copied.success === true && copied.id, "Drive copy response uncertain; reconcile by exact SHA-256");
            delivered = await metadata(copied.id);
            confirmCopy(delivered);
        }
        insist(!checkpoint?.id || checkpoint.id === delivered.id, "A different Approved copy was previously pinned");
        const beforeWrite = await approvedCopies(source);
        insist(beforeWrite.length === 1 && beforeWrite[0].id === delivered.id, "Concurrent Approved inventory changed");
        insist(stable(await reviewRow(spec)) === stable(sheet) && !await competingQueueRow(spec, delivered.id),
            "Queue or review changed before writing the Approved successor");
        const queueReceipt = {...handoff, drive_id: delivered.id};
        const lineage = "V2 reviewed revision " + source.id + " · prior Drive " + spec.predecessor_id
            + " · SHA-256 " + spec.predecessor_sha256 + " · Posting status " + currentStatus;
        const evidence = [value(q, 20), lineage, "Prior filename " + value(q, 10) + " · prior hook " + value(q, 3)]
            .filter(Boolean).join("\n");
        const updates = {3: qa.hook, 8: schema.delivery_status, 9: offer, 10: delivered.title,
            11: "https://drive.google.com/file/d/" + delivered.id + "/view", 12: delivered.id, 13: spec.review_sha256,
            20: evidence, 21: "HOLD", 22: "Reviewed revision delivered · Publishing HOLD"};
        const requests = Object.entries(updates).map(([col, contents]) =>
            writeCell(queue, spec.queue_row, q, Number(col), contents));
        const qc = requests.find(req => req.updateCells.start.columnIndex === 22).updateCells;
        qc.fields += ",note";
        qc.rows[0].values[0].note = [q[22]?.note, value(q, 22), lineage,
            "V2 creative handoff: " + JSON.stringify(queueReceipt)].filter(Boolean).join("\n");
        await save({stage: "sheet_intent", ...identity, id: delivered.id, review_id: source.id, queue_handoff: queueReceipt});
        insist(stable(await reviewRow(spec)) === stable(sheet), "Queue changed after the pending write checkpoint");
        await call("batch_update_spreadsheet", {spreadsheet_id, requests});
        const after = await reviewRow(spec);
        insist(Object.entries(updates).every(([col, result]) => value(after.q, col) === result)
            && after.q[22]?.note === qc.rows[0].values[0].note && stable(after.r) === stable(r),
        "Exact completed Queue revision or preserved Review readback failed");
        confirmCopy(await metadata(delivered.id));
        const stillReview = await metadata(source.id);
        insist(stillReview.sha256_checksum === source.sha256_checksum
            && stillReview.parent_ids?.includes(schema.review_folder), "Review original changed");
        await save({...checkpoint, stage: "complete"});
        return {action: "delivered", ...identity, id: delivered.id,
            ...(includeHandoff ? {queue_handoff: queueReceipt} : {})};
    }

    async function recordQC(m, qc, digest) {
        insist(m.mode !== "UNTIMED_PRIVATE_DRAFT" && m.publishing_status !== "HOLD",
            "Private preparation cannot write publication clearance");
        insist(/^[a-f0-9]{64}$/.test(digest) && qc.draft_id === m.draft_id
            && qc.observed?.approved_sha256 === m.approved_sha256 && qc.decision === "pass"
            && qc.reviewer && qc.evidence && qc.media?.full_decode,
        "Bound, independent creative and media QC required");
        const [before, media] = await Promise.all([readRows(m), file(m)]);
        insist(before.reserved && media.drive_parent === approved, "QC target is not the reserved Approved draft");
        const existing = qcFrom(before, m);
        if (existing.qc_sha256 === digest && ["PASS", "CORRECTED"].includes(existing.status)) return existing;
        insist(!value(before.q, 21) || existing.status === "HOLD" && qc.review_disposition === "corrected",
            "Existing QC disposition requires independent reconciliation before replacement");
        const current = await readRows(m);
        insist(stable(current) === stable(before), "QC evidence changed before write");
        const status = qc.review_disposition === "corrected" ? "CORRECTED" : "PASS";
        const note = [
            "V2 independent QC: " + digest,
            "Studio draft " + m.draft_id + " · Approved Drive " + m.drive_id + " · SHA-256 " + m.approved_sha256,
            qc.checked_at + " · " + qc.reviewer, qc.evidence,
            ...(current.q[22]?.note ? ["Prior QC", current.q[22].note] : []),
        ].join("\n");
        const evidence = writeCell(queue, m.queue_row, current.q, 22, "Independent exact-draft review recorded");
        evidence.updateCells.fields += ",note";
        evidence.updateCells.rows[0].values[0].note = note;
        const requests = [writeCell(queue, m.queue_row, current.q, 21, status), evidence];
        insist(generalWrite, "Live workflow writes are disabled");
        await call("batch_update_spreadsheet", {spreadsheet_id, requests});
        const after = qcFrom(await readRows(m), m);
        insist(after.qc_sha256 === digest && after.status === status, "QC write readback failed");
        return after;
    }

    async function reconcile(plan, manifest) {
        insist(manifest.mode !== "UNTIMED_PRIVATE_DRAFT" && manifest.publishing_status !== "HOLD",
            "Private preparation cannot reconcile a publishing receipt");
        const m = plan.expected;
        insist(plan.from_parent === approved && m.drive_parent === scheduled && m.draft_id
            && ["scheduled", "published"].includes(m.queue_status) && m.calendar_status === m.queue_status,
        "Settled Maya reconciliation plan required");
        nativeId(m.post_id);
        nativeId(m.draft_id);
        for (const key of ["drive_id", "approved_sha256", "filename", "caption", "offer_id",
                           "target_at", "queue_row", "calendar_row", "draft_id"]) {
            insist(m[key] === manifest[key], "Reconciliation is not bound to the manifest: " + key);
        }
        const [before, media] = await Promise.all([readRows(m), file(m)]);
        insist(before.written || before.reserved, "Existing Sheet rows do not authorize this receipt binding");
        if (!before.written) {
            insist(media.drive_parent === approved, "Drive moved before the receipt was verified");
            const current = await readRows(m);
            insist(stable(current) === stable(before), "Master Posting Queue changed before write");
            const title = m.queue_status.replace(/^./, c => c.toUpperCase()) + " · native Studio verified";
            const line = "V2 draft " + m.draft_id + " → post " + m.post_id + " · " + m.target_at;
            const url = "https://www.tiktok.com/" + account + "/video/" + m.post_id;
            const requests = [
                writeCell(queue, m.queue_row, current.q, 8, title + " · " + m.target_at + " · " + m.post_id),
                writeCell(queue, m.queue_row, current.q, 20, [value(current.q, 20), line].filter(Boolean).join("\n")),
                writeCell(calendar, m.calendar_row, current.c, 3, title),
                writeCell(calendar, m.calendar_row, current.c, 4, url),
                writeCell(calendar, m.calendar_row, current.c, 5, [value(current.c, 5), line].filter(Boolean).join("\n")),
            ];
            insist(generalWrite, "Live workflow writes are disabled");
            await call("batch_update_spreadsheet", {spreadsheet_id, requests});
            insist((await readRows(m)).written, "Sheet receipt readback failed");
        }
        const preMove = await file(m);
        if (preMove.drive_parent === approved) {
            insist(generalWrite, "Live workflow writes are disabled");
            await call("update_file", {fileId: m.drive_id, removeParents: approved, addParents: scheduled});
            const moved = await file(m);
            const expectedParents = preMove.parents.filter(parent => parent !== approved).concat(scheduled).sort();
            insist(stable(moved.parents) === stable(expectedParents), "Drive parent readback changed unrelated parents");
        }
        const [after, currentMedia] = await Promise.all([readRows(m), file(m)]);
        insist(after.written && currentMedia.drive_parent === scheduled, "Reconciliation readback is incomplete");
        return {...afterVerified(m, after), drive_parent: currentMedia.drive_parent};
    }

    function afterVerified(m, rows) {
        insist(rows.written, "Sheet receipt was not verified");
        return {...m};
    }

    return {uploadApproved, inspectDraft, preflightPrivateReservation, reserveDraft, reconcileRevision, deliverReviewed, recordQC, reconcile};
}

if (typeof module !== "undefined") module.exports = {mayaLiveWorkspace};
