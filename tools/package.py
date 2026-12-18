"""Release files for Folio, written after build.py makes dist/Folio.html:

- dist/version.json: what installed copies of Folio read to learn about a new version (version number,
  release notes from CHANGELOG.md, download links pinned to the version, SHA-256 fingerprints).
  tools/announce.py copies it to the repo root once the release is on GitHub.
- dist/*.command and the local browser updater from updater/.
- dist/Folio.zip: the folder people download, with Folio, the scan helper, Mac launchers, both updaters, credits and a read-me.
"""
import datetime
import hashlib
import json
import pathlib
import re
import stat
import subprocess
import sys
import zipfile

ROOT = pathlib.Path(__file__).resolve().parent.parent
DIST = ROOT / "dist"
UPDATER = ROOT / "updater"
REPO = "bl4ck0uc4st/folio"
RAW = f"https://raw.githubusercontent.com/{REPO}/"


def plain(text):
    """Release notes are shown as plain text: drop Markdown emphasis and code marks."""
    return re.sub(r"\*\*|__|`", "", text).strip()


def latest_changes(version):
    """The newest section of CHANGELOG.md: (release date, one-line summary, bullet notes)."""
    text = (ROOT / "CHANGELOG.md").read_text(encoding="utf-8")
    head = re.search(r"^## +(\d+\.\d+\.\d+) *(?:\(([^)]*)\))? *$", text, re.M)
    if not head:
        sys.exit("CHANGELOG.md needs a section like '## 1.2.0 (2027-01-31)'")
    if head.group(1) != version:
        sys.exit(f"CHANGELOG.md's newest section is {head.group(1)}, but VERSION says {version}: add a section for {version} at the top")
    when = (head.group(2) or "").strip()
    if re.fullmatch(r"\d{4}-\d{2}-\d{2}", when):
        released = when
    elif when.lower() in ("", "unreleased"):
        released = datetime.date.today().isoformat()
        print(f"note: CHANGELOG.md has no date for {version} yet, so version.json says {released}")
    else:
        sys.exit(f"CHANGELOG.md: write the date of {version} as YYYY-MM-DD (or 'unreleased'), not {when!r}")
    body = text[head.end():]
    nxt = re.search(r"^## ", body, re.M)
    if nxt:
        body = body[:nxt.start()]
    summary, notes = "", []
    for line in body.splitlines():
        s = line.strip()
        if s.startswith(("- ", "* ")):
            notes.append(plain(s[2:]))
        elif s and not notes and not summary:
            summary = plain(s)
    if not notes:
        sys.exit(f"CHANGELOG.md: list what's new in {version} as '- ' bullet points")
    return released, summary, notes


def unix_lines(text):
    return text.replace("\r\n", "\n")


def main():
    version = (ROOT / "VERSION").read_text(encoding="utf-8").strip()
    html = (DIST / "Folio.html").read_bytes()
    helper = (DIST / "folio-scan-helper.py").read_bytes()
    if f'<meta name="folio-version" content="{version}">'.encode() not in html[:16384]:
        sys.exit("dist/Folio.html doesn't carry the version from VERSION; run build.py")
    released, summary, notes = latest_changes(version)
    sha = lambda b: hashlib.sha256(b).hexdigest()
    ref = f"v{version}"
    # Flat keys with unique names, so the updaters can read them without a JSON parser.
    manifest = {
        "app": "Folio",
        "version": version,
        "released": released,
        "summary": summary,
        "notes": notes,
        "html_url": f"{RAW}{ref}/dist/Folio.html",
        "html_sha256": sha(html),
        "html_size": len(html),
        "helper_url": f"{RAW}{ref}/dist/folio-scan-helper.py",
        "helper_sha256": sha(helper),
        "helper_size": len(helper),
        "release_page": f"https://github.com/{REPO}/tree/{ref}",
        "zip_url": f"{RAW}{ref}/dist/Folio.zip",
    }

    # Build an independent updater that cannot access the open PDF tab.
    update_page = (UPDATER / "Update Folio.html").read_text(encoding="utf-8")
    policy = re.search(r'<meta http-equiv="Content-Security-Policy"[^>]*>', html[:4096].decode("utf-8", errors="ignore"))
    if not policy or "https:" in policy[0]:
        sys.exit("The document page must keep its local-only network policy")
    update_page = (update_page.replace("@@FOLIO_VERSION@@", version)
                   .replace("/*@@LOGO@@*/", (ROOT / "docs/glacier.svg").read_text(encoding="utf-8").strip())
                   .replace("/*@@POLICY@@*/", json.dumps(policy[0])))
    if "@@" in update_page:
        sys.exit("Unexpanded marker in updater")
    script = update_page.split("<script>", 1)[1].split("</script>", 1)[0]
    subprocess.run(["node", "--check"], input=script, text=True, check=True)

    contents = [("Folio.html", html, 0o644), ("folio-scan-helper.py", helper, 0o644),
                ("Update Folio.html", update_page.encode("utf-8"), 0o644)]
    for name in ("Start Folio.command", "Start Phone Scan.command", "Update Folio.command"):
        data = unix_lines((UPDATER / name).read_text(encoding="utf-8")).encode("utf-8")
        contents.append((name, data, 0o755))
    for name in ("Read me.txt", "CREDITS.txt", "NOTICES.txt"):
        contents.append((name, ((UPDATER if name == "Read me.txt" else ROOT) / name).read_bytes(), 0o644))
    for name, data, mode in contents[2:]:
        f = DIST / name
        f.write_bytes(data)
        f.chmod(mode)

    # Fixed timestamps make the zip the same every time it's built from the same files.
    stamp = tuple(int(x) for x in released.split("-")) + (12, 0, 0)

    def entry(name, mode):
        info = zipfile.ZipInfo(name, date_time=stamp)
        info.create_system = 3  # Unix, so unzip tools (and the Mac's Archive Utility) honor the permission bits
        info.external_attr = mode << 16
        return info

    tmp = DIST / "Folio.zip.tmp"
    with zipfile.ZipFile(tmp, "w") as z:
        d = entry("Folio/", stat.S_IFDIR | 0o755)
        d.external_attr |= 0x10  # MS-DOS directory flag
        z.writestr(d, b"")
        for name, data, mode in contents:
            info = entry("Folio/" + name, stat.S_IFREG | mode)
            info.compress_type = zipfile.ZIP_DEFLATED
            z.writestr(info, data, compresslevel=9)
    package = tmp.read_bytes()
    tmp.replace(DIST / "Folio.zip")
    manifest.update(zip_sha256=sha(package), zip_size=len(package))
    (DIST / "version.json").write_text(json.dumps(manifest, indent=2, ensure_ascii=True) + "\n", encoding="ascii", newline="\n")
    print(f"wrote dist/version.json ({version}, {released}) and dist/Folio.zip ({(DIST / 'Folio.zip').stat().st_size / 1e6:.2f} MB)")


if __name__ == "__main__":
    main()
