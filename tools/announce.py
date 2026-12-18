"""Verify a versioned Mac download before publishing its main/version.json feed.

Run python3 tools/announce.py after publishing the release branch or tag.
--offline checks the local Git objects only and does not publish a feed.
"""
import hashlib
import json
import pathlib
import re
import subprocess
import sys
import urllib.request

ROOT = pathlib.Path(__file__).resolve().parent.parent
offline = "--offline" in sys.argv[1:]
info = json.loads((ROOT / "dist" / "version.json").read_text(encoding="utf-8"))
version = (ROOT / "VERSION").read_text().strip()
if not re.fullmatch(r"[0-9]+\.[0-9]+\.[0-9]+", version) or info.get("version") != version or info.get("app") != "Folio":
    sys.exit("Rebuild the current version before announcing it.")
name = "v" + version
base = f"https://raw.githubusercontent.com/bl4ck0uc4st/folio/{name}/"


def git(*args):
    return subprocess.run(["git", *args], cwd=ROOT, capture_output=True, check=True).stdout


# A release can have one version branch or one tag. Reject ambiguous names.
refs = [f"refs/heads/{name}", f"refs/tags/{name}"]
if offline:
    matches = git("for-each-ref", "--format=%(refname)", *refs, f"refs/remotes/origin/{name}").decode().splitlines()
    if refs[0] in matches:
        matches = [ref for ref in matches if not ref.startswith("refs/remotes/")]
else:
    remote = git("ls-remote", "--refs", "origin", *refs).decode().splitlines()
    matches = [line.split()[1] for line in remote]
if len(matches) != 1:
    sys.exit(f"Expected exactly one published branch or tag named {name}.")
ref = matches[0]
if not offline:
    commit = remote[0].split()[0]
    if subprocess.run(["git", "cat-file", "-e", commit], cwd=ROOT, capture_output=True).returncode:
        sys.exit(f"Fetch {name} from origin first.")
    ref = commit

for key, path in (("html", "dist/Folio.html"), ("helper", "dist/folio-scan-helper.py"), ("zip", "dist/Folio.zip")):
    data = git("show", f"{ref}:{path}")
    if (info[f"{key}_url"] != base + path or len(data) != info[f"{key}_size"]
            or hashlib.sha256(data).hexdigest() != info[f"{key}_sha256"]):
        sys.exit(f"{path} at {name} differs from the update details. No changes were made.")
    if not offline:
        with urllib.request.urlopen(base + path, timeout=60) as response:
            if response.read(len(data) + 1) != data:
                sys.exit(f"GitHub hasn't served the expected {path} yet. Try again later.")

if offline:
    print(f"Local {name} release files match. The root feed has not changed.")
else:
    (ROOT / "version.json").write_bytes((ROOT / "dist" / "version.json").read_bytes())
    print(f"Review version.json and publish it on main to announce Folio {version}.")
