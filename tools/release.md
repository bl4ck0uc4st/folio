# Cutting a release

Installed copies of Folio check `version.json` at the root of `main` (at most once a day). Its download links point at the release **tag**, so the order below matters: the tag and its files must exist on GitHub before `version.json` on `main` announces them.

1. **Bump the version.** Put the new number in `VERSION` (like `1.2.0`). At the top of `CHANGELOG.md`, add a section for it with today's date, a one-line summary (shown in Folio's update banner) and short bullet points (shown under "What's new"):

   ```markdown
   ## 1.2.0 (2027-01-31)

   Faster merging and a new crop tool.

   - Merge PDF is twice as fast.
   - ...
   ```

2. **Build and test.**

   ```sh
   python3 build.py        # dist/Folio.html, folio-scan-helper.py, version.json, Folio.zip, the updaters
   python3 test/run_tests.py fx out && python3 test/test_update.py out   # and the other tests in the README
   ```

3. **Commit and tag.** Commit the source changes together with `VERSION`, `CHANGELOG.md`, `dist/Folio.html` and `dist/folio-scan-helper.py` (the in-app updater downloads those two from the tag). Don't commit `version.json` at the root yet.

   ```sh
   git commit -am "Folio 1.2.0"
   git tag v1.2.0
   git push origin main v1.2.0
   ```

4. **Create the GitHub release** for the tag, with `dist/Folio.zip` and `dist/Folio.html` attached. The README's download link points at `releases/latest/download/Folio.zip`, so keep that file name.

   ```sh
   gh release create v1.2.0 dist/Folio.zip dist/Folio.html --title "Folio 1.2.0" --notes "<the CHANGELOG section>"
   ```

5. **Announce it, last.** This copies `dist/version.json` to the repo root after checking that the tag is on GitHub and that the files there match the fingerprints, then you push it:

   ```sh
   python3 tools/announce.py
   git add version.json && git commit -m "Announce Folio 1.2.0" && git push origin main
   ```

   Within a few minutes (GitHub caches these files for up to 5), copies of Folio that check for updates show the new version.

If something goes wrong after announcing, put the previous `version.json` back on `main`: copies that haven't updated yet will stop offering the broken version. Copies only ever install a file whose SHA-256 matches `version.json`, and never one older than themselves.
