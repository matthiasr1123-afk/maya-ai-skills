// Use the installed Google Drive connector from the authorized host tools object.
function mayaLiveWorkspace(tools, {allowWrites = false, integrity} = {}) {
    const spreadsheet_id = "1SbUqvXPwUEn02goR2ps2plWaZaL5_a5NpFjCWR2rK1U";
    const queue = {title: "Posting Queue", sheetId: 1002254428, lastColumn: "W"};
    const review = {title: "Auto-Edit Review", sheetId: 12112026, lastColumn: "N"};
    const calendar = {title: "Posting Calendar", sheetId: 1328113892, lastColumn: "F"};
    const approved = "1NNuxBGpg0p250bT_KB5sMOn56T12miMc";
    const scheduled = "1pRu-b7booavn_jCeLSmiwPsrIO7xGqoN";
    const account = "@maya._.finds";
    const uploads = new Set();
    const fields = "formattedValue,userEnteredValue,effectiveValue,dataValidation,chipRuns,hyperlink,textFormatRuns,note";
    const require = (ok, message) => { if (!ok) throw Error(message); };
    const signatures = {
        "Posting Queue": {2: "Post caption", 8: "Posting status", 9: "Offer ID", 10: "Approved filename",
            12: "Drive file ID", 13: "Approved SHA-256", 20: "Acceptance evidence and blocker",
            21: "Independent QC"},
        "Posting Calendar": {0: "Date", 1: "Time", 3: "Calendar status", 4: "Native record",
            5: "Evidence / next action"},
    };

    async function call(action, args) {
        const result = await tools["mcp__codex_apps__google_drive_" + action](args);
        require(!result.isError && result.structuredContent, "Google connector " + action + " failed");
        return result.structuredContent;
    }

    const range = (tab, row) => "'" + tab.title + "'!A" + row + ":" + tab.lastColumn + row;
    const value = (cells, col) => cells[col]?.formattedValue ?? "";
    const id = (text, rx) => text.match(rx)?.[1] ?? null;
    const rowNumber = (value) => Number.isInteger(value) && value >= 6;
    const stable = (value) => JSON.stringify(value);

    function nativeId(value) {
        require(typeof value === "string" && /^\d{8,24}$/.test(value), "Invalid native ID");
        return value;
    }

    function rowCells(book, tab, row) {
        require(book.spreadsheetId === spreadsheet_id, "Wrong spreadsheet");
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
        require(parts, "An exact slot with offset is required");
        const hour = Number(parts[2]);
        return [parts[1], (hour % 12 || 12) + ":" + parts[3] + (hour >= 12 ? " PM" : " AM")];
    }

    async function readRows(m) {
        const privateMode = m.mode === "UNTIMED_PRIVATE_DRAFT";
        require(rowNumber(m.queue_row) && (privateMode ? m.target_at === null && m.calendar_row === null
            && m.publishing_status === "HOLD" : rowNumber(m.calendar_row)), "Exact queue and applicable calendar required");
        const ranges = [range(queue, 5), range(queue, m.queue_row)];
        if (!privateMode) ranges.push(range(calendar, 5), range(calendar, m.calendar_row));
        const got = await call("get_spreadsheet_cells", {spreadsheet_id, cell_fields: fields, ranges});
        for (const tab of privateMode ? [queue] : [queue, calendar]) {
            const header = rowCells(got, tab, 5);
            for (const [col, name] of Object.entries(signatures[tab.title])) {
                require(value(header, col) === name, "Changed " + tab.title + " header " + name);
            }
        }
        const q = rowCells(got, queue, m.queue_row);
        for (const [field, col] of Object.entries({caption: 2, offer_id: 9, filename: 10,
                                                  drive_id: 12, approved_sha256: 13})) {
            require(value(q, col) === m[field], "Queue " + field + " changed");
        }
        if (privateMode) {
            const status = value(q, 8);
            const reserved = id(status, /^Reserved · verified private Studio draft (\d{8,24}) · untimed(?: · Publishing HOLD)?$/)
                === m.draft_id && Boolean(m.draft_id);
            return {q, reserved, written: false, unclaimed: /^(?:Ready|Eligible)(?: · .*)?$/.test(status)};
        }
        const c = rowCells(got, calendar, m.calendar_row);
        const [date, time] = wallTime(m.target_at);
        require(value(c, 0) === date && value(c, 1).toUpperCase() === time, "Calendar time changed");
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
        require(data.id === m.drive_id && data.title === m.filename
            && data.mime_type === "video/mp4" && data.sha256_checksum === m.approved_sha256,
        "Drive file, filename, MIME type or SHA-256 changed");
        require(parents.includes(approved) !== parents.includes(scheduled),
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
        require(allowWrites && integrity, "Authorized policy-checked Drive upload is disabled");
        const m = ticket.handoff;
        const age = Date.now() - Date.parse(ticket.at);
        require(ticket.action === "upload_approved_drive" && /^[a-f0-9]{32}$/.test(ticket.intent)
            && age >= 0 && age < 5 * 60 * 1000 && m?.folder_id === approved
            && ticket.handoff_sha256 === await integrity.hash(m) && !uploads.has(ticket.intent),
        "New checkpointed Approved upload intent required");
        const options = {privateDraft: m.mode === "UNTIMED_PRIVATE_DRAFT"};
        await integrity.verifyUpload(m, options);
        const lookup = await call("search", {topn: 2, best_effort_fetch: false,
            special_filter_query_str: "trashed = false and '" + approved + "' in parents and name = '" + m.filename + "'"});
        require(Array.isArray(lookup.results), "Unable to reconcile existing Approved exports");
        if (lookup.results.length === 1 && !lookup.next_page_token) {
            const match = lookup.results[0].id;
            require(match, "Existing Drive export identity unavailable");
            const existing = await file({...m, drive_id: match, approved_sha256: m.sha256});
            require(existing.drive_parent === approved, "Existing export moved outside Approved");
            return existing;
        }
        require(lookup.results.length === 0 && !lookup.next_page_token, "Conflicting Approved export names");
        await integrity.verifyUpload(m, options);
        uploads.add(ticket.intent);
        const saved = await call("upload_file", {file_uri: m.path, file_name: m.filename,
            mime_type: "video/mp4", parent_folder_id: approved});
        require(saved.success === true && saved.id, "Approved upload response is uncertain; reconcile by name and hash");
        const verified = await file({...m, drive_id: saved.id, approved_sha256: m.sha256});
        require(verified.drive_parent === approved, "Uploaded export is outside Approved");
        return verified;
    }

    async function inspectDraft(manifest) {
        nativeId(manifest.draft_id);
        const [current, media] = await Promise.all([readRows(manifest), file(manifest)]);
        require(current.reserved && media.drive_parent === approved,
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
        require(!cell.userEnteredValue?.formulaValue && !cell.dataValidation
            && !cell.chipRuns?.length && !cell.textFormatRuns?.length
            && (!cell.hyperlink || cell.hyperlink === cell.userEnteredValue?.stringValue),
        "Unsafe structured cell in " + tab.title + " row " + row + ", column " + (col + 1));
        return {updateCells: {start: {sheetId: tab.sheetId, rowIndex: row - 1, columnIndex: col},
            rows: [{values: [{userEnteredValue: {stringValue: text}}]}], fields: "userEnteredValue"}};
    }

    async function reserveDraft(m, observed) {
        nativeId(m.draft_id);
        require(observed.draft_id === m.draft_id && observed.draft_private === true
            && observed.draft_reopened === true && observed.filename === m.filename
            && observed.caption === m.caption && observed.target_at === m.target_at
            && observed.offer_id === m.offer_id, "Exact reopened native draft required");
        const [before, media] = await Promise.all([readRows(m), file(m)]);
        if (before.reserved) return inspectDraft(m);
        require(before.unclaimed && media.drive_parent === approved, "Sheet rows are not open for this draft");
        const current = await readRows(m);
        require(stable(current) === stable(before), "Sheet rows changed before reservation");
        const url = "https://www.tiktok.com/tiktokstudio/upload?from=creator_center&draft_id="
            + m.draft_id + "&open_editor=0";
        const privateMode = m.mode === "UNTIMED_PRIVATE_DRAFT";
        require(!privateMode || observed.untimed === true, "Native draft has a posting time");
        const requests = [writeCell(queue, m.queue_row, current.q, 8,
            "Reserved · verified private Studio draft " + m.draft_id + " · "
            + (privateMode ? "untimed · Publishing HOLD" : m.target_at))];
        if (!privateMode) requests.push(
            writeCell(calendar, m.calendar_row, current.c, 3, "Reserved · private Studio draft awaiting approval"),
            writeCell(calendar, m.calendar_row, current.c, 4, url));

        require(allowWrites, "Live workflow writes are disabled");
        await call("batch_update_spreadsheet", {spreadsheet_id, requests});
        return inspectDraft(m);
    }

    async function reconcileRevision(proposal, manifest, clearance, {preview = true} = {}) {
        require(integrity && proposal.status === "pending_exact_queue_revision"
            && rowNumber(proposal.queue_row) && Number.isInteger(proposal.review_row) && proposal.review_row >= 2,
        "Exact reviewed successor proposal required");
        require(proposal.queue_row === manifest.queue_row && proposal.review_drive_id === manifest.drive_id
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
            require(Object.entries(signatures[queue.title]).every(([col, expected]) => value(header, col) === expected)
                && Object.entries({1: "Hook treatment", 2: "Hook text", 3: "Individual caption",
                    6: "Review Drive file ID", 7: "Review SHA-256", 9: "Source Drive file ID",
                    10: "Source SHA-256", 11: "Exact offer ID", 12: "Review status"})
                    .every(([col, expected]) => value(approvalHeader, col) === expected),
            "Queue or Auto-Edit Review columns changed");
            return {q: rowCells(book, queue, proposal.queue_row), r: rowCells(book, review, proposal.review_row)};
        };
        const [current, media] = await Promise.all([read(), file(manifest)]);
        const {q, r} = current;
        require(media.drive_parent === approved && value(r, 6) === manifest.drive_id
            && value(r, 7) === manifest.approved_sha256 && value(r, 9) === proposal.current_drive_id
            && value(r, 10) === proposal.current_sha256 && value(r, 3) === manifest.caption
            && value(r, 2) === proposal.hook
            && value(r, 1).toLowerCase() === manifest.creative_approval.content.profile
            && (value(r, 11) || value(q, 9)) === manifest.offer_id
            && /^(?:visual approved|owner approved exact test|creative approved)/i.test(value(r, 12)),
        "Reviewed media, source or creative approval changed");
        if (value(q, 12) === manifest.drive_id && value(q, 13) === manifest.approved_sha256) {
            require(value(q, 10) === manifest.filename && value(q, 2) === manifest.caption,
                "Existing promoted revision has inconsistent queue fields");
            return {action: "already_current", queue_row: proposal.queue_row};
        }
        require(value(q, 12) === proposal.current_drive_id && value(q, 13) === proposal.current_sha256
            && /^(?:Ready|Eligible|Held)(?:$| · )/i.test(value(q, 8))
            && !/\b(?:scheduled|published|reserv\w*|draft|fail\w*|pending|quarantin\w*)\b/i.test(value(q, 8)),
        "Preserve the existing queue assignment or native receipt");
        const age = Date.now() - Date.parse(clearance?.checked_at);
        require(age >= 0 && age < 15 * 60 * 1000 && clearance?.native_clear === true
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
        require(allowWrites, "Live workflow writes are disabled");
        require(stable(await read()) === stable(current), "Queue or review changed before exact revision write");
        const requests = Object.entries(updates).map(([col, contents]) =>
            writeCell(queue, proposal.queue_row, q, Number(col), contents));
        await call("batch_update_spreadsheet", {spreadsheet_id, requests});
        const after = await read();
        require(Object.entries(updates).every(([col, contents]) => value(after.q, col) === contents),
            "Exact queue revision readback failed");
        return {action: "verified_current", queue_row: proposal.queue_row};
    }

    async function recordQC(m, qc, digest) {
        require(m.mode !== "UNTIMED_PRIVATE_DRAFT" && m.publishing_status !== "HOLD",
            "Private preparation cannot write publication clearance");
        require(/^[a-f0-9]{64}$/.test(digest) && qc.draft_id === m.draft_id
            && qc.observed?.approved_sha256 === m.approved_sha256 && qc.decision === "pass"
            && qc.reviewer && qc.evidence && qc.media?.full_decode,
        "Bound, independent creative and media QC required");
        const [before, media] = await Promise.all([readRows(m), file(m)]);
        require(before.reserved && media.drive_parent === approved, "QC target is not the reserved Approved draft");
        const existing = qcFrom(before, m);
        if (existing.qc_sha256 === digest && ["PASS", "CORRECTED"].includes(existing.status)) return existing;
        require(!value(before.q, 21) || existing.status === "HOLD" && qc.review_disposition === "corrected",
            "Existing QC disposition requires independent reconciliation before replacement");
        const current = await readRows(m);
        require(stable(current) === stable(before), "QC evidence changed before write");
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
        require(allowWrites, "Live workflow writes are disabled");
        await call("batch_update_spreadsheet", {spreadsheet_id, requests});
        const after = qcFrom(await readRows(m), m);
        require(after.qc_sha256 === digest && after.status === status, "QC write readback failed");
        return after;
    }

    async function reconcile(plan, manifest) {
        require(manifest.mode !== "UNTIMED_PRIVATE_DRAFT" && manifest.publishing_status !== "HOLD",
            "Private preparation cannot reconcile a publishing receipt");
        const m = plan.expected;
        require(plan.from_parent === approved && m.drive_parent === scheduled && m.draft_id
            && ["scheduled", "published"].includes(m.queue_status) && m.calendar_status === m.queue_status,
        "Settled Maya reconciliation plan required");
        nativeId(m.post_id);
        nativeId(m.draft_id);
        for (const key of ["drive_id", "approved_sha256", "filename", "caption", "offer_id",
                           "target_at", "queue_row", "calendar_row", "draft_id"]) {
            require(m[key] === manifest[key], "Reconciliation is not bound to the manifest: " + key);
        }
        const [before, media] = await Promise.all([readRows(m), file(m)]);
        require(before.written || before.reserved, "Existing Sheet rows do not authorize this receipt binding");
        if (!before.written) {
            require(media.drive_parent === approved, "Drive moved before the receipt was verified");
            const current = await readRows(m);
            require(stable(current) === stable(before), "Master Posting Queue changed before write");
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
            require(allowWrites, "Live workflow writes are disabled");
            await call("batch_update_spreadsheet", {spreadsheet_id, requests});
            require((await readRows(m)).written, "Sheet receipt readback failed");
        }
        const preMove = await file(m);
        if (preMove.drive_parent === approved) {
            require(allowWrites, "Live workflow writes are disabled");
            await call("update_file", {fileId: m.drive_id, removeParents: approved, addParents: scheduled});
            const moved = await file(m);
            const expectedParents = preMove.parents.filter(parent => parent !== approved).concat(scheduled).sort();
            require(stable(moved.parents) === stable(expectedParents), "Drive parent readback changed unrelated parents");
        }
        const [after, currentMedia] = await Promise.all([readRows(m), file(m)]);
        require(after.written && currentMedia.drive_parent === scheduled, "Reconciliation readback is incomplete");
        return {...afterVerified(m, after), drive_parent: currentMedia.drive_parent};
    }

    function afterVerified(m, rows) {
        require(rows.written, "Sheet receipt was not verified");
        return {...m};
    }

    return {uploadApproved, inspectDraft, reserveDraft, reconcileRevision, recordQC, reconcile};
}

if (typeof module !== "undefined") module.exports = {mayaLiveWorkspace};
