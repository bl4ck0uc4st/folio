"""Tell installed copies of Folio about a release: copy dist/version.json to version.json at the repo root.

Folio and the updaters read https://raw.githubusercontent.com/bl4ck0uc4st/folio/main/version.json, and its
download links point at the release tag. So this is the LAST step of a release (see tools/release.md):
it refuses unless the tag exists here and on GitHub and the files at that tag match the fingerprints.

    python3 tools/announce.py            # then commit version.json and push main
    python3 tools/announce.py --offline  # skip the GitHub checks (not recommended)
"""
import hashlib
import json
import pathlib
import subprocess
import sys
import urllib.request

ROOT = pathlib.Path(__file__).resolve().parent.parent
offline = "--offline" in sys.argv[1:]
info = json.loads((ROOT / "dist" / "version.json").read_text(encoding="utf-8"))
tag = f"v{info['version']}"
git = lambda *a: subprocess.run(["git", *a], cwd=ROOT, capture_output=True)

if git("rev-parse", "-q", "--verify", f"refs/tags/{tag}").returncode:
    sys.exit(f"No tag {tag} here yet. Commit the release, tag it ({tag}), push both, then run this again.")
if not offline and not git("ls-remote", "--tags", "origin", f"refs/tags/{tag}").stdout.strip():
    sys.exit(f"Tag {tag} isn't on GitHub yet: git push origin {tag}")
for key, path in (("html", "dist/Folio.html"), ("helper", "dist/folio-scan-helper.py")):
    data = git("show", f"{tag}:{path}").stdout
    if hashlib.sha256(data).hexdigest() != info[f"{key}_sha256"]:
        sys.exit(f"{path} at {tag} doesn't match dist/version.json. Rebuild from the tagged commit (python3 build.py) and try again.")
    if not offline:
        with urllib.request.urlopen(info[f"{key}_url"], timeout=60) as r:
            if hashlib.sha256(r.read()).hexdigest() != info[f"{key}_sha256"]:
                sys.exit(f"{info[key + '_url']} doesn't match yet; GitHub may still be catching up. Try again in a few minutes.")

(ROOT / "version.json").write_text(json.dumps(info, indent=2, ensure_ascii=True) + "\n", encoding="ascii", newline="\n")
print(f"version.json now announces Folio {info['version']}. Next:")
print(f'  git add version.json && git commit -m "Announce Folio {info["version"]}" && git push origin main')
