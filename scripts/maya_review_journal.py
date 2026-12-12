"""Keep the Auto-Edit delivery intent in the existing production workspace."""
import argparse
import json
from pathlib import Path
import re
import sys

from maya_batch_edit import lock, write_json


def main(argv=None):
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--workspace", required=True, type=Path)
    args = parser.parse_args(argv)
    request = json.load(sys.stdin)
    key = request["key"]
    if not re.fullmatch(r"review:[0-9]{1,4}:[a-f0-9]{64}", key):
        raise ValueError("Invalid exact Review delivery key")
    root = args.workspace.resolve(strict=True)
    with lock(root / "supervisor.lock"):
        path = root / "review-delivery.json"
        state = json.loads(path.read_text(encoding="utf-8")) if path.exists() else {}
        current = state.get(key)
        if request["action"] == "read":
            print(json.dumps(current))
            return
        if request["action"] != "compare_set":
            raise ValueError("Unsupported review journal action")
        if current != request["expected"]:
            print("false")
            return
        state[key] = request["next"]
        write_json(path, state)
        print("true")


if __name__ == "__main__":
    main()
