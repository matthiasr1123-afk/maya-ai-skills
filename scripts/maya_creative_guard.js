// Mirrors the fixed Python policy pin. The normal host supplies read-only file
// hashing and independently observed native preview evidence. No editor API.
function mayaCreativeGuard({verifyFile, readCreative} = {}) {
    const pin = Object.freeze({id: "maya-creative-integrity", version: 1,
        sha256: "3215433599594d3ce8eefa47e5f75241b06606263888565291c4fa4897b29e06"});
    const allowedFields = ["asset_id", "caption", "creative_policy", "disclosure",
        "media_sha256", "profile", "source_sha256", "visible_text"];
    const require = (ok, message) => { if (!ok) throw Error(message); };
    const hasText = text => typeof text === "string" && text.trim() && !text.includes("\0");
    function ordered(value) {
        if (Array.isArray(value)) return value.map(ordered);
        if (value && typeof value === "object") {
            return Object.fromEntries(Object.keys(value).sort().map(key => [key, ordered(value[key])]));
        }
        return value;
    }
    const canonical = value => JSON.stringify(ordered(value));
    async function hash(value) {
        const bytes = new TextEncoder().encode(canonical(value));
        const result = await crypto.subtle.digest("SHA-256", bytes);
        return Array.from(new Uint8Array(result), byte => byte.toString(16).padStart(2, "0")).join("");
    }
    function normalize(value) {
        return value.normalize("NFKC").toLowerCase().replace(/[^\p{L}\p{N}]/gu, "");
    }
    async function validate(manifest, {privateDraft = false} = {}) {
        if (privateDraft) {
            require(manifest.mode === "UNTIMED_PRIVATE_DRAFT" && manifest.target_at === null
                && manifest.publishing_status === "HOLD", "Untimed private-only intent required");
        }
        const c = manifest.creative_approval?.content;
        const qc = manifest.creative_approval?.final_export_qc;
        require(canonical(manifest.creative_policy) === canonical(pin)
            && canonical(c?.creative_policy) === canonical(pin),
        "Missing or stale Maya creative policy pin");
        require(canonical(Object.keys(c).sort()) === canonical(allowedFields),
            "Exact approved creative manifest required");
        require(["asset_id", "source_sha256", "caption"].every(key => hasText(c[key]) && c[key] === manifest[key])
            && (manifest.approved_sha256 ?? manifest.sha256) === c.media_sha256
            && [c.media_sha256, c.source_sha256].every(value => /^[a-f0-9]{64}$/.test(value)),
        "Approved caption or media identity changed");
        require(["serif", "outlined"].includes(c.profile) && Array.isArray(c.visible_text)
            && c.visible_text.length >= 2 && c.visible_text.every(hasText)
            && !normalize(c.visible_text.slice(0, 2).join(" ")).includes("adimayearnacommission"),
        "Unexpected or forbidden automatic overlay");
        const d = c.disclosure;
        require(privateDraft || d?.compliant === true && typeof d.in_video_required === "boolean"
            && [d.text, d.approved_by, d.evidence].every(hasText)
            && (d.mode === "existing_video" && c.visible_text.some(line => line.includes(d.text))
                || d.mode === "caption" && !d.in_video_required && c.caption.includes(d.text)),
        "Exact approved compliant affiliate disclosure treatment required");
        const binding = await hash(c);
        require(qc?.decision === "pass" && qc.binding_sha256 === binding && qc.full_playback === true
            && qc.footage_matches === true && qc.unexpected_text_layers === 0
            && canonical(qc.visible_text) === canonical(c.visible_text)
            && [qc.reviewer, qc.evidence, qc.checked_at].every(hasText)
            && /(?:Z|[+-]\d\d:\d\d)$/.test(qc.checked_at)
            && Number.isFinite(Date.parse(qc.checked_at)) && Date.parse(qc.checked_at) <= Date.now(),
        "Verified final export QC required before upload");
        return {content: c, binding};
    }
    async function verifyUpload(manifest, options) {
        const validated = await validate(manifest, options);
        require(typeof manifest.path === "string" && manifest.path.startsWith("/")
            && manifest.path.split("/").at(-1) === manifest.filename
            && /^[a-zA-Z0-9_.-]+\.mp4$/.test(manifest.filename),
        "Expected the exact Approved local MP4 filename");
        require(typeof verifyFile === "function", "Local file SHA-256 readback unavailable");
        require(await verifyFile(manifest.path) === validated.content.media_sha256, "Approved media bytes changed");
        return validated;
    }
    async function verifyPreview(manifest, observed, options) {
        const {binding, content} = await validate(manifest, options);
        require(typeof readCreative === "function", "Native creative readback unavailable");
        const evidence = await readCreative(manifest, observed);
        const age = Date.now() - Date.parse(evidence?.checked_at);
        require(evidence?.creative_binding === binding && evidence.studio_text_layers === 0
            && evidence.draft_id === (observed.draft_id ?? null) && age >= 0 && age <= 15 * 60 * 1000
            && evidence.full_playback === true && evidence.footage_matches === true
            && canonical(evidence.visible_text) === canonical(content.visible_text) && hasText(evidence.evidence),
        "Unexpected native text layer, changed footage or incomplete creative readback");
        return evidence;
    }
    function requirePreviewCapability() {
        require(typeof readCreative === "function", "Native creative readback unavailable");
    }
    return {validate, verifyUpload, verifyPreview, requirePreviewCapability, hash};
}

if (typeof module !== "undefined") module.exports = {mayaCreativeGuard};
