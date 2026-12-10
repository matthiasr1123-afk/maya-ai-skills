# Maya local batch editor

Run from the repository on the Mac with FFmpeg Full, FFprobe and Python 3. Use a JSON array with one object per visually reviewed source. Each object needs `source`, full `sha256`, and a short product-specific `hook`. Optional fields are `style` (standard, seasonal or clean), `hook_y` (vertical fraction, default 0.18), and `hook_seconds` (default 2). List only sources that have passed full-duration movement, anatomy, faceless framing and visible garment integrity checks. Record exact reference details when available.

```sh
shasum -a 256 /path/to/source.mp4
python3 scripts/maya_batch_edit.py /path/to/manifest.json /path/to/review-exports
```

Inspect an initial export at full size. The default treatment is a single centered white Arial Bold line early in the clip. Seasonal uses Georgia. A clean comparison omits the hook and its placement and timing fields. Move the hook clear of product details and TikTok controls. The render retains source timing and framing, creates a silent H.264 MP4 and preserves the original separately. Inspect every export through the end. A stable filename based on source hash prevents overwriting existing exports. Use a separate review directory when revising an edit. The export receipt binds the original, exact spec, font and output SHA-256. Unreceipted exports qualify only through an exact match with a freshly staged intended render. Individual failures leave the remaining manifest entries runnable and result in a nonzero exit. Use the [production supervisor](maya-production-supervisor.md) for queue state, technical screening, and review and delivery gates.

After approval, reconcile the source hash and final asset against Approved and existing posts. Record available garment identification and leave unresolved identity as unknown. Save the exact listing, caption, disclosure and sound evidence before scheduling. Upload only verified edits and confirm the Drive result by readback. Verify the SKU and commercial sound separately before scheduling.
