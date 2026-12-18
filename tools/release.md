# Publishing Folio for Mac

The PDF page works offline. The separate browser and command updaters look for `version.json` on the Mac project's main branch. The links in that file point at a specific version branch or tag. Announce an update only after its files are available.

1. Set the same version in `VERSION`, `package.json` and `package-lock.json`. Start the newest section in `CHANGELOG.md` with `## 1.5.0 (2026-12-18)` using the release number and date. Follow it with a short summary and plain bullet points. Check the version in the user guide.
2. Build with `npm ci` and `python3 build.py`, or use `python3 build.py --offline` with the shipped page. Run the [tests](../README.md#build-and-test). Compare the resulting ZIP and manifest with the files in `dist/`.
3. Extract a fresh copy on macOS. Open Folio.html in Safari and Chrome with Wi-Fi off. Test a document, a protected PDF, an Adobe form and the command launchers. Verify that phone scanning works on private Wi-Fi and stops from the Mac. Refresh the screenshots using synthetic documents if the UI changed.
4. Commit the project sources, notices, tests, screenshots and the three distribution files `dist/Folio.zip`, `dist/Folio.html` and `dist/folio-scan-helper.py`. Check that no real user documents, personal settings, local caches or test output are staged. Keep the root feed unchanged during this step.
5. Publish the tested commit to the Mac repository. Create exactly one release reference named `v` followed by the version number. For 1.5.0 this is the dedicated `v1.5.0` branch. Keep published version branches and tags fixed. Never create a tag with the same name as a release branch.
6. Verify the README link to `main/dist/Folio.zip`. Run `python3 tools/announce.py` to check the release reference and the public app, scanner and ZIP against the generated manifest. It prepares `version.json` at the repository root. Review and publish that feed separately on main. Test an upgrade from an older copy. The optional `--offline` flag only compares local objects and leaves the root feed alone.

To pause distribution, publish a root feed containing only `{"app":"Folio","paused":true}`. This leaves installed copies unchanged. Publish a higher version to correct a released build.
