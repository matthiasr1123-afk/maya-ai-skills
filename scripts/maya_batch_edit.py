#!/usr/bin/env python3
"""Render explicitly reviewed Maya assets from a JSON manifest."""
import argparse
import hashlib
import json
from pathlib import Path
import subprocess
import tempfile

FFMPEG = "/opt/homebrew/opt/ffmpeg-full/bin/ffmpeg"
FFPROBE = "/opt/homebrew/opt/ffmpeg-full/bin/ffprobe"
FONTS = {"standard": "Arial Bold.ttf", "seasonal": "Georgia.ttf"}


def probe(path):
    data = subprocess.check_output([
        FFPROBE, "-v", "error", "-show_streams", "-of", "json", str(path)
    ])
    return json.loads(data)["streams"]


def render(item, output_dir):
    source = Path(item["source"]).expanduser().resolve(strict=True)
    digest = hashlib.sha256(source.read_bytes()).hexdigest()
    if item["sha256"] != digest:
        raise ValueError(f"Source hash changed: {source}")
    video = next(stream for stream in probe(source) if stream["codec_type"] == "video")
    if not 0.54 <= video["width"] / video["height"] <= 0.59:
        raise ValueError(f"Expected portrait footage: {source}")
    hook = item["hook"].strip()
    if not hook or len(hook) > 32 or len(hook.splitlines()) != 1:
        raise ValueError("Use one short hook of at most 32 characters")
    height = float(item.get("hook_y", 0.18))
    duration = float(item.get("hook_seconds", 2.0))
    if not 0.12 <= height <= 0.68 or not 1 <= duration <= 3:
        raise ValueError("Hook placement or timing out of range")
    destination = output_dir / f"maya-{digest[:20]}.mp4"
    if destination.exists():
        if any(s["codec_type"] == "audio" for s in probe(destination)):
            raise ValueError(f"Unexpected audio: {destination}")
        print(f"Existing export: {destination}")
        return
    font = FONTS[item.get("style", "standard")]
    with tempfile.TemporaryDirectory(dir=output_dir) as directory:
        temp = Path(directory)
        (temp / "hook.txt").write_text(hook, encoding="utf-8")
        filters = (
            f"drawtext=fontfile=/System/Library/Fonts/Supplemental/{font}:"
            "textfile=hook.txt:expansion=none:fontcolor=white:fontsize=w*0.047:"
            f"borderw=2:bordercolor=black@0.85:x=(w-tw)/2:y=h*{height}:"
            f"enable='lt(t,{duration})'"
        )
        staged = temp / "export.mp4"
        subprocess.run([
            FFMPEG, "-nostdin", "-v", "error", "-i", str(source),
            "-map", "0:v:0", "-map_metadata", "0", "-vf", filters, "-an",
            "-c:v", "libx264", "-crf", "18", "-pix_fmt", "yuv420p",
            "-movflags", "+faststart", str(staged)
        ], cwd=temp, check=True)
        streams = probe(staged)
        if len(streams) != 1 or streams[0]["codec_name"] != "h264":
            raise ValueError("Expected a silent H.264 export")
        destination.hardlink_to(staged)
    print(f"Rendered: {destination}")


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("manifest", type=Path)
    parser.add_argument("output_dir", type=Path)
    options = parser.parse_args()
    options.output_dir.mkdir(parents=True, exist_ok=True)
    for item in json.loads(options.manifest.read_text()):
        render(item, options.output_dir.resolve())


if __name__ == "__main__":
    main()
