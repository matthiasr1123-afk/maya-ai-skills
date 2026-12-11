#!/usr/bin/env python3
"""Render explicitly reviewed Maya assets from a JSON manifest."""
import argparse
from contextlib import contextmanager
import fcntl
from fractions import Fraction
import hashlib
import json
import math
import os
from pathlib import Path
import re
import subprocess
import sys
import tempfile

from maya_creative_policy import POLICY, require_policy, render_visible_text

FFMPEG = "/opt/homebrew/opt/ffmpeg-full/bin/ffmpeg"
FFPROBE = "/opt/homebrew/opt/ffmpeg-full/bin/ffprobe"
FONT_DIR = Path("/System/Library/Fonts")
FONTS = {
    "serif": ("Supplemental/Georgia.ttf", "Avenir Next.ttc", "Supplemental/Arial Unicode.ttf"),
    "outlined": ("Avenir Next.ttc", "Supplemental/Arial Unicode.ttf"),
}
RENDER_VERSION = POLICY["renderer_version"]
SCREEN_VERSION = 1


def sha256(path):
    with path.open("rb") as stream:
        return hashlib.file_digest(stream, "sha256").hexdigest()


@contextmanager
def lock(path):
    with path.open("a") as stream:
        fcntl.flock(stream, fcntl.LOCK_EX | fcntl.LOCK_NB)
        yield


def sync_dir(path):
    descriptor = os.open(path, os.O_RDONLY)
    try:
        os.fsync(descriptor)
    finally:
        os.close(descriptor)


def write_json(path, value):
    with tempfile.NamedTemporaryFile(mode="w", encoding="utf-8", dir=path.parent,
                                     delete=False) as stream:
        temp = Path(stream.name)
        try:
            json.dump(value, stream, indent=2, sort_keys=True, allow_nan=False)
            stream.write("\n")
            stream.flush()
            os.fsync(stream.fileno())
            os.replace(temp, path)
            sync_dir(path.parent)
        finally:
            temp.unlink(missing_ok=True)


def run_command(command, **kwargs):
    result = subprocess.run(command, capture_output=True, text=True, timeout=180, **kwargs)
    if result.returncode:
        errors = result.stderr.strip().splitlines()
        raise ValueError(f"{Path(command[0]).name} exited {result.returncode}: "
                         + (" | ".join(errors[-4:])[:600] or "no diagnostic"))
    return result


def metadata(path):
    return json.loads(run_command([
        FFPROBE, "-v", "error", "-show_streams", "-show_format", "-of", "json", str(path)
    ]).stdout)


def probe(path):
    return metadata(path)["streams"]


def video_stream(data):
    video = next((s for s in data["streams"] if s["codec_type"] == "video"), None)
    if not video or video.get("disposition", {}).get("attached_pic"):
        raise ValueError("No playable video stream")
    return video


def portrait(video):
    return (0.54 <= video["width"] / video["height"] <= 0.59
            and video.get("sample_aspect_ratio", "1:1") in {"1:1", "N/A"}
            and not any(side.get("rotation", 0) for side in video.get("side_data_list", []))
            and not video.get("tags", {}).get("rotate"))


def duration(data, video):
    seconds = float(video.get("duration", data["format"].get("duration", 0)))
    if not math.isfinite(seconds) or seconds <= 0:
        raise ValueError("Invalid video duration")
    return seconds


def screen(path, data=None):
    """Decode the full video and flag near-static frames. Visual QC is separate."""
    data = metadata(path) if data is None else data
    video = video_stream(data)
    seconds = duration(data, video)
    result = run_command([
        FFMPEG, "-nostdin", "-hide_banner", "-v", "info", "-xerror",
        "-progress", "pipe:1", "-nostats", "-i", str(path), "-map", "0:v:0",
        "-vf", "freezedetect=n=-60dB:d=0.5", "-an", "-f", "null", "-"
    ])
    frames = re.findall(r"^frame=(\d+)$", result.stdout, re.MULTILINE)
    if not frames or int(frames[-1]) < 2 or "progress=end" not in result.stdout:
        raise ValueError("Full decode did not produce a playable timeline")
    count = int(frames[-1])
    if video.get("nb_frames", "N/A") != "N/A" and count != int(video["nb_frames"]):
        raise ValueError("Decoded frame count differs from container")
    freezes = []
    for event, time in re.findall(r"lavfi\.freezedetect\.freeze_(start|end): ([\d.e+-]+)",
                                  result.stderr):
        if event == "start":
            freezes.append([float(time), round(seconds, 4)])
        elif freezes:
            freezes[-1][1] = float(time)
    return {"portrait": portrait(video), "seconds": round(seconds, 6), "frames": count,
            "freezes": freezes, "version": SCREEN_VERSION}


def edit_spec(item):
    allowed = {"creative_policy", "source", "sha256", "asset_id", "style", "hook", "hook_subtitle",
               "caption", "keep_frames", "approved_source_text", "format", "evidence", "brief_revision"}
    if set(item) - allowed:
        raise ValueError("Unsupported Maya render fields or creative overlay controls")
    require_policy(item.get("creative_policy"))
    spec = {"version": RENDER_VERSION, "creative_policy": item["creative_policy"]}
    if "keep_frames" in item:
        ranges = item["keep_frames"]
        if not isinstance(ranges, list) or not ranges:
            raise ValueError("keep_frames must contain one or more frame ranges")
        end = 0
        for bounds in ranges:
            if (not isinstance(bounds, list) or len(bounds) != 2
                    or any(type(frame) is not int for frame in bounds)
                    or not end <= bounds[0] < bounds[1]):
                raise ValueError("Frame ranges must be ordered, nonoverlapping [start, end) pairs")
            end = bounds[1]
        spec["keep_frames"] = ranges
    style = item.get("style", "serif")
    if style not in FONTS or {"hook_y", "hook_seconds"} & item.keys():
        raise ValueError("Use the serif or outlined reference treatment with fixed placement and timing")
    for field in ("hook", "hook_subtitle"):
        value = item.get(field, "").strip()
        limit = 18 if field == "hook" and style == "serif" else 30
        if not value or len(value) > limit or len(value.splitlines()) != 1 or re.search(r"[{}\\\x00]", value):
            raise ValueError(f"Use a single line of at most {limit} plain-text characters for {field}")
        spec[field] = value
    spec["visible_text"] = render_visible_text(style, spec["hook"], spec["hook_subtitle"],
                                              item.get("approved_source_text"))
    caption = item.get("caption")
    if not isinstance(caption, str) or not caption.strip() or "\x00" in caption:
        raise ValueError("An individual caption is required for every export")
    return {**spec, "style": style,
            "caption_sha256": hashlib.sha256(caption.encode("utf-8")).hexdigest(),
            "font_sha256": {name: sha256(FONT_DIR / name) for name in FONTS[style]}}


def subtitles(spec):
    # Positions use the uncropped 1080×1920 reference canvas.
    script = """[Script Info]
ScriptType: v4.00+
PlayResX: 1080
PlayResY: 1920
ScaledBorderAndShadow: yes
WrapStyle: 2
YCbCr Matrix: None

[V4+ Styles]
Format: Name, Fontname, Fontsize, PrimaryColour, SecondaryColour, OutlineColour, BackColour, Bold, Italic, Underline, StrikeOut, ScaleX, ScaleY, Spacing, Angle, BorderStyle, Outline, Shadow, Alignment, MarginL, MarginR, MarginV, Encoding
Style: Serif,Georgia,124,&H00FFFFFF,&H00FFFFFF,&H68000000,&H99000000,0,0,0,0,100,100,0,0,1,1,1,8,0,0,0,1
Style: Subtitle,Avenir Next,68,&H00FFFFFF,&H00FFFFFF,&H42000000,&H99000000,-1,0,0,0,100,100,0,0,1,2,1,8,0,0,0,1
Style: Outline,Avenir Next,91,&H00FFFFFF,&H00FFFFFF,&H1A141414,&H99000000,0,0,0,0,100,100,0,0,1,2.3,0.8,8,0,0,0,1

[Events]
Format: Layer, Start, End, Style, Name, MarginL, MarginR, MarginV, Effect, Text
"""
    title, subtitle = spec["hook"], spec["hook_subtitle"]
    if spec["style"] == "serif":
        heart = r"{\fnArial Unicode MS\fs105\c&H525252&\bord0\shad0}♥"
        reset = r"{\rSerif}"
        lines = [
            ("Serif", rf"{{\pos(540,955)}}{heart}{reset}{title}{heart}"),
            ("Subtitle", rf"{{\pos(540,1090)}}{subtitle}"),
        ]
    else:
        lines = [
            ("Outline", rf"{{\pos(540,277)}}{title}"),
            ("Outline", rf"{{\pos(540,373)\fs56\bord1.75}}{subtitle}  {{\fnArial Unicode MS\c&HD8CCCA&}}♡"),
            ("Outline", r"{\an7\pos(344,460)\p1\bord0\shad0\c&HE3DDDC&}m 0 0 l 392 0 392 2 0 2"),
        ]
    return script + "".join(
        f"Dialogue: 0,0:00:00.00,9:59:59.99,{style},,0,0,0,,{line}\n"
        for style, line in lines
    )


def encode(source, spec, staged):
    require_policy(spec.get("creative_policy"))
    render_visible_text(spec["style"], spec["hook"], spec["hook_subtitle"])
    command = [FFMPEG, "-nostdin", "-v", "error", "-xerror", "-i", str(source),
               "-map", "0:v:0", "-map", "0:a?", "-map_metadata", "0"]
    filters = []
    if "keep_frames" in spec:
        selected = "+".join(f"between(n,{start},{end - 1})" for start, end in spec["keep_frames"])
        filters.extend([f"select='{selected}'", "setpts=N/FRAME_RATE/TB"])
        # Selected frame ranges are an existing silent-edit workflow.
        command.extend(["-an"])
    font_dir = staged.parent / "fonts"
    font_dir.mkdir()
    for name in FONTS[spec["style"]]:
        (font_dir / Path(name).name).symlink_to(FONT_DIR / name)
    (staged.parent / "hook.ass").write_text(subtitles(spec), encoding="utf-8")
    filters.append("ass=hook.ass:fontsdir=fonts")
    command += ["-vf", ",".join(filters), "-c:a", "copy", "-c:v", "libx264",
                "-preset", "slow", "-crf", "16", "-pix_fmt", "yuv420p",
                "-fps_mode", "passthrough", "-movflags", "+faststart", str(staged)]
    run_command(command, cwd=staged.parent)


def validate_export(path, source_video, expected_timeline):
    data = metadata(path)
    video = video_stream(data)
    if (any(stream["codec_type"] not in {"video", "audio"} for stream in data["streams"])
            or video["codec_name"] != "h264"
            or video.get("pix_fmt") != "yuv420p" or not portrait(video)
            or "mp4" not in data["format"]["format_name"].split(",")
            or any(video[key] != source_video[key] for key in ("width", "height"))):
        raise ValueError("Expected an H.264 MP4 with source framing")
    inspection = screen(path, data)
    if (inspection["frames"] != expected_timeline["frames"]
            or abs(inspection["seconds"] - expected_timeline["seconds"]) > 0.04):
        raise ValueError("Export does not match the intended timeline")
    return inspection


def render(item, output_dir, source_screen=None):
    spec = edit_spec(item)
    source = Path(item["source"]).expanduser().resolve(strict=True)
    digest = sha256(source)
    if item["sha256"] != digest:
        raise ValueError(f"Source hash changed: {source}")
    source_video = video_stream(metadata(source))
    if not portrait(source_video):
        raise ValueError(f"Expected portrait footage: {source}")
    if source_screen is None:
        source_screen = screen(source)
    expected_timeline = source_screen
    if "keep_frames" in spec:
        ranges = spec["keep_frames"]
        if ranges[-1][1] > source_screen["frames"]:
            raise ValueError("Frame range extends past the source")
        fps = Fraction(source_video.get("r_frame_rate", "0"))
        if (fps <= 0 or Fraction(source_video.get("avg_frame_rate", "0")) != fps
                or abs(source_screen["seconds"] - source_screen["frames"] / fps) > 0.04):
            raise ValueError("Frame-range edits require constant-frame-rate footage")
        count = sum(end - start for start, end in ranges)
        seconds = float(count / fps)
        if count < 2:
            raise ValueError("Retained footage must be playable")
        expected_timeline = {"frames": count, "seconds": seconds}
    destination = output_dir / f"maya-{digest[:20]}.mp4"
    receipt = destination.with_suffix(".render.json")
    caption_path = destination.with_suffix(".txt")
    expected = {"source_sha256": digest, "edit": spec}
    with lock(destination.with_suffix(".lock")):
        if (destination.is_symlink() or receipt.is_symlink()
                or caption_path.is_symlink() or destination == source):
            raise ValueError("Unsafe export or receipt path")
        if caption_path.exists() and sha256(caption_path) != spec["caption_sha256"]:
            raise ValueError("Existing caption differs from the intended delivery")
        if destination.exists() and receipt.exists():
            recorded = json.loads(receipt.read_text())
            if any(recorded.get(key) != value for key, value in expected.items()):
                raise ValueError("Existing export has a different edit specification")
            if sha256(destination) != recorded["sha256"]:
                raise ValueError("Existing export hash does not match its render receipt")
            if recorded["screen"].get("version") != SCREEN_VERSION:
                recorded["screen"] = validate_export(destination, source_video, expected_timeline)
                write_json(receipt, recorded)
            if not caption_path.exists():
                raise ValueError("Existing export is missing its caption")
            return {"path": str(destination), "caption_path": str(caption_path),
                    **recorded, "reused": True}
        with tempfile.TemporaryDirectory(prefix=".render-", dir=output_dir) as directory:
            staged = Path(directory) / "export.mp4"
            encode(source, spec, staged)
            final_hash = sha256(staged)
            existing = destination.exists()
            if existing and sha256(destination) != final_hash:
                raise ValueError("Unreceipted export differs from the intended render")
            inspection = validate_export(staged, source_video, expected_timeline)
            if sha256(source) != digest:
                raise ValueError("Source changed during rendering")
            if not existing:
                with staged.open("rb") as stream:
                    os.fsync(stream.fileno())
                destination.hardlink_to(staged)
                sync_dir(output_dir)
            if not caption_path.exists():
                staged_caption = staged.with_suffix(".txt")
                with staged_caption.open("wb") as stream:
                    stream.write(item["caption"].encode("utf-8"))
                    stream.flush()
                    os.fsync(stream.fileno())
                caption_path.hardlink_to(staged_caption)
                sync_dir(output_dir)
            recorded = {**expected, "sha256": final_hash, "screen": inspection}
            write_json(receipt, recorded)
            return {"path": str(destination), "caption_path": str(caption_path),
                    **recorded, "reused": existing}


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("manifest", type=Path)
    parser.add_argument("output_dir", type=Path)
    options = parser.parse_args()
    output = options.output_dir.resolve()
    output.mkdir(parents=True, exist_ok=True)
    failed = False
    for index, item in enumerate(json.loads(options.manifest.read_text()), 1):
        try:
            result = render(item, output)
            action = "Existing export" if result["reused"] else "Rendered"
            print(f"{action}: {result['path']}")
        except (KeyError, ValueError, OSError, TypeError, subprocess.SubprocessError) as error:
            failed = True
            print(f"Item {index}: {error}", file=sys.stderr)
    return int(failed)


if __name__ == "__main__":
    sys.exit(main())
