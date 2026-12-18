<p align="center"><img src="docs/glacier.svg" alt="" width="66"></p>
<h1 align="center">Folio for Mac</h1>
<p align="center"><b>Glacier 1.5.0</b> · 24 PDF tools · Works offline in your browser</p>

<p align="center">
  <a href="https://raw.githubusercontent.com/bl4ck0uc4st/folio/main/dist/Folio.zip"><strong>Download Folio for Mac · Folio.zip</strong></a>
  &nbsp; · &nbsp; <a href="#automatic-updates">Automatic updates</a>
  &nbsp; · &nbsp; <a href="CHANGELOG.md">Release history</a>
</p>

**Your files stay on your Mac.** Read, edit, sign and convert documents in Safari or Chrome. No account or PDF upload is required.

1. Extract **Folio.zip** into a new folder and keep all nine files together.
2. Open **Start Folio.command** in Finder for automatic update checks. To open the workspace completely offline, double-click **Folio.html**.
3. Drop a PDF onto Home to read it. Drop several to merge them, or press **⌘K** to find a tool.

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/screenshots/home-dark.png">
  <img src="docs/screenshots/home.png" alt="Glacier workspace with five quick actions, categories, a tool search and the Light and Dark switch">
</picture>

## Privacy

The PDF workspace processes files in your browser. Its network policy blocks internet requests. It can connect to the optional scanner on this Mac at `127.0.0.1:47321`. The separate updater contacts GitHub for release information and downloads. It sends no files, filenames, passwords or signatures.

- The browser can remember your theme, display name, favorites, recent **tools** and other preferences. Choose **Remember on this Mac** to save a signature. Click the shield to clear saved signatures.
- For local storage, save your downloads outside iCloud Drive or any other synced folders. Close the tab when you're finished.
- Opening **Folio.html** directly skips update checks. Following a GitHub link opens a separate tab.

## Automatic updates

**Start Folio.command** checks the [Mac update feed](https://raw.githubusercontent.com/bl4ck0uc4st/folio/main/version.json) once a day when you launch it. If a newer version is available, Folio asks before installing it. The workspace still opens if you’re offline. Put an empty **Folio-Offline.txt** beside the launcher to skip automatic checks.

**Upgrading from 1.0 or 1.1?** [Download the complete Mac ZIP](https://raw.githubusercontent.com/bl4ck0uc4st/folio/main/dist/Folio.zip) once to get the new launchers and updater. Save your work, close open tabs and keep a copy of your old folder. A page-only update brings you the PDF tools but does not add launchers. Browser preferences may depend on your file path and profile.

- **Updates → Check for updates** opens the separate updater on demand. Chrome can back up and replace Folio.html in a folder you select. Safari can download a verified copy for manual replacement.
- **Update Folio.command** verifies the latest page and bundled scanner against their published SHA-256 fingerprints and backs up the previous files in **Older versions**.
- The command files are unsigned. If macOS blocks a script, leave it blocked and use **Folio.html** and **Update Folio.html** directly.

## Start from Home

Press **⌘O** to choose files or drop them on Home. Photos open in JPG to PDF. Word, Excel, CSV and PowerPoint files open in their respective converters. Press **Enter** in search to open the first result.

Choose **Light** or **Dark** at any time without closing a document. Star a tool to keep it in Favorites. Click the profile icon to set your greeting.

| Workspace | Tools |
| --- | --- |
| Organize | PDF Reader, Merge PDF, Organize pages, Split & delete, Rotate PDF, Crop PDF |
| Edit & sign | Edit PDF, Sign PDF, Fill Adobe form, Page numbers, Watermark PDF |
| Protect PDF | Lock PDF, Unlock PDF, Remove PDF Password |
| Optimize | Compress PDF |
| Convert to PDF | JPG to PDF, Scan to PDF, Word to PDF, Excel to PDF, PowerPoint to PDF |
| Convert from PDF | PDF to JPG, PDF to Word, PDF to Excel, PDF to PowerPoint |

| [Sign PDF](docs/screenshots/sign.png) | [Edit PDF](docs/screenshots/edit.png) |
| --- | --- |
| ![Sign PDF](docs/screenshots/sign.png) | ![Edit PDF in dark mode](docs/screenshots/edit.png) |
| ![Scan to PDF](docs/screenshots/scan.png) | ![Remove PDF Password](docs/screenshots/remove.png) |

## What changed in 1.5.0

Glacier brings the Windows workspace, logo, light and dark themes, favorites, recent tools and quick actions to Mac. It keeps the Mac form editor and Command shortcuts. See the [release history](CHANGELOG.md) for changes since 1.0.

- **Read and fill forms.** PDF Reader can display supported Adobe XFA forms, including some that open to a “Please wait” page elsewhere. Choose **Fill Adobe form** to change and save answers. Use desktop Acrobat Reader for required scripts, validation and barcodes.
- **Edit existing text.** Change part of a line or the whole line. Folio tries to preserve the existing font, size, background and color. Use **Redact** for sensitive information. A white box or a text replacement can leave the original content recoverable.
- **Add a watermark.** Preview text or a logo, adjust placement, and choose pages.
- **Compress and compare.** Compare the result with the original before saving. Optional flattening turns pages into images, which removes selectable text and interactive fields.

### Choose the right password tool

| Goal | Tool | Result |
| --- | --- | --- |
| Require a password | Lock PDF | Saves a protected copy. |
| Read a protected PDF | Unlock PDF | Opens PDF Reader for this session. The file keeps its password. |
| Save a copy that opens without a password | Remove PDF Password | Verifies the current password and creates a separate PDF. A restricted file that opens freely requires its owner password. |

Keep your original file. Changes may invalidate a digital signature. Other tools can export unencrypted copies, so use Lock PDF on the result when needed.

### Scan from a phone

1. Connect the Mac and phone to the same trusted private Wi-Fi. Open **Start Phone Scan.command** in the extracted folder. The helper needs Python 3.8 or later and uses only the standard library.
2. Scan the QR code with your phone. Photograph each page or select images. On your Mac, review, crop, rotate and reorder the pages.
3. Choose **Create PDF**, then **Stop phone scanning**. The helper clears its in-memory images when it closes. It also shuts down after 30 minutes of inactivity.

Photos travel over local HTTP. Keep the pairing link private. To use an open Folio tab, select **Pair this tab** in Scan to PDF. You can also add photos directly from your Mac without a helper.

## Conversion limits

Office conversion approximates the original layout. Complex charts, old EMF/WMF images and non-Latin text may render differently. Open protected Office documents in their original app and export an unprotected copy first. Scans without a text layer remain images. Folio has no OCR.

## Build and test

<details>
<summary>Build instructions and developer tests</summary>

Use Python 3.10 or newer and Node.js. To rebuild the supplied source archive offline, run the following from its root.

```sh
python3 build.py --offline
```

The offline build verifies and reuses six dependency scripts in the shipped `dist/Folio.html`. For a build using the lockfile, run `npm ci` and then `python3 build.py`. Both paths check the JavaScript, bundle the assets and create the Mac folder in `dist/Folio.zip`. The generated `dist/version.json` is for release preparation. See [release steps](tools/release.md) before announcing a new version.

The tests use Chromium through Playwright. The PDF and conversion suites also use Poppler, qpdf, LibreOffice, Fontconfig and the DejaVu, Liberation and Carlito fonts. Create a Python virtual environment and install the Node dependencies before running the full suite.

```sh
python3 -m pip install playwright pypdf cryptography pikepdf reportlab numpy python-docx python-pptx openpyxl pillow
python3 -m playwright install chromium
python3 test/make_fixtures.py fx
node test/make_plain_scan.mjs fx
python3 test/make_xfa_fixture.py fx
python3 test/make_scan_photos.py scanfx
python3 test/make_office_fixtures.py ofx
python3 test/make_textedit_fixtures.py tfx
python3 test/test_glacier.py fx out/glacier
python3 test/run_tests.py fx out/core
python3 test/test_reader.py fx
python3 test/test_editor.py fx out/editor
python3 test/test_textedit.py tfx out/text
python3 test/test_protect.py fx out/protect
python3 test/test_compress.py out/compress
python3 test/test_xfa.py fx out/forms
python3 test/test_scan_helper.py
python3 test/test_scan.py scanfx out/scan
python3 test/test_update.py out/updates
python3 test/test_convert.py ofx out/office
```

</details>

## Credits

Created by [Vraj Patel](https://github.com/bl4ck0uc4st). The Glacier design is shared with [Folio for Windows](https://github.com/bl4ck0uc4st/Folio-Windows). See [credits](CREDITS.txt) and [third-party notices](NOTICES.txt) for bundled libraries and fonts.
