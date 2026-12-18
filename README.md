# Folio

PDF tools that run entirely on your Mac. Folio is one HTML file: open it in Safari or Chrome and merge, split, sign, edit and convert documents without uploading anything. Your files never leave your computer: the page's security settings block every network connection except two optional ones, the update check (it only asks GitHub for the newest version number) and the scan helper on your own computer.

![Folio home screen](docs/screenshots/home.png)

<table>
  <tr>
    <td><img src="docs/screenshots/sign.png" alt="Sign PDF"></td>
    <td><img src="docs/screenshots/edit.png" alt="Edit PDF in dark mode"></td>
  </tr>
  <tr>
    <td align="center">Sign PDF</td>
    <td align="center">Edit PDF (dark mode)</td>
  </tr>
  <tr>
    <td><img src="docs/screenshots/merge.png" alt="Merge PDF"></td>
    <td><img src="docs/screenshots/scan.png" alt="Scan to PDF with your phone"></td>
  </tr>
  <tr>
    <td align="center">Merge PDF</td>
    <td align="center">Scan to PDF with your phone</td>
  </tr>
</table>

## Use it

1. Download **[Folio.zip](https://github.com/bl4ck0uc4st/folio/releases/latest/download/Folio.zip)** from the [latest release](https://github.com/bl4ck0uc4st/folio/releases/latest) and unzip it. Keep the Folio folder somewhere permanent, like Documents.
2. Double-click **Folio.html**. It opens in your browser and works with Wi-Fi turned off.

Pick a tool on the home screen, then drop your files into it or press **⌘O**. Press **/** on the home screen (or **⌘K** anywhere) to search for a tool.

## Updating

When you're online, Folio checks at most once a day whether there's a newer version and, if so, shows a note at the top of the page. The check only asks GitHub for the newest version number; nothing else is sent. You can turn it off, or check by hand, at the bottom of the home screen.

- **Chrome or Edge:** click **Update** in the note. Folio downloads the new version, checks its fingerprint (SHA-256), and replaces your Folio file. The first time, it asks you to choose your current Folio.html; after that it's one click.
- **Safari, Firefox or any browser:** double-click **Update Folio** in your Folio folder (`Update Folio.command` on a Mac, `Update Folio.bat` on Windows). It downloads the new version, checks it, keeps your old copy in "Older versions" and opens the new one. Or let Folio download the new Folio.html and swap it in yourself.

The first time you open the updater on a Mac, macOS may say Apple could not verify it, because it's a script that isn't signed with a paid Apple developer account. Click **Done**, then open **System Settings › Privacy & Security**, scroll down and click **Open Anyway** (on macOS 14 and earlier you can right-click it and choose **Open** instead). You only need to do this once. On Windows, if SmartScreen appears, click **More info › Run anyway**.

## Tools

| Group | Tools |
| --- | --- |
| Organize | Merge PDF, Split & delete pages, Organize pages, Rotate PDF (whole file or single pages), Crop PDF |
| Edit & sign | Edit PDF (text, notes, highlight, draw, shapes, pictures, white-out, redact), Sign PDF, Fill Adobe form, Page numbers, Add watermark |
| Protect | Lock PDF (add a password), Unlock PDF (remove a password or printing and copying limits) |
| Optimize | Compress PDF |
| Convert to PDF | JPG to PDF, Scan to PDF (with your phone), Word to PDF, PowerPoint to PDF, Excel/CSV to PDF |
| Convert from PDF | PDF to JPG, PDF to Word, PDF to PowerPoint, PDF to Excel |

## Scan to PDF

Scanning with your phone needs a tiny helper that runs on your Mac, so the phone can send photos over your Wi-Fi.

1. In Folio, open **Scan to PDF** and click **Save scan helper** (or use [`dist/folio-scan-helper.py`](dist/folio-scan-helper.py)).
2. Open Terminal and run the command Folio shows you. It looks like `python3 ~/Downloads/folio-scan-helper.py <pairing code>`.
3. The first time, macOS may offer to install developer tools (they include Python) and ask whether Python can accept incoming connections. Allow both.
4. Scan the QR code with your phone's camera, take your photos, and tap **Save** on the phone.

The helper only talks to devices on your own network and stops by itself after 30 minutes without use.

## Good to know

- **Edit text** changes the words in place, in the document's own font, size and color, without covering the background. When the document's font doesn't include a letter you type, that word uses the closest built-in font.
- **Fill Adobe form** opens forms that other apps show as "Please wait…", like IRCC immigration forms. Buttons inside a form (like IRCC's **Validate**) only work in Adobe Reader, so if a form asks you to validate it, do that last step there.
- **Locked PDFs** open in every tool once you type the password, and keep their real text. What you save from other tools comes out unlocked; use **Lock PDF** to add a password again.
- Word, PowerPoint and Excel files are laid out by Folio itself, using look-alike fonts. Simple documents come out very close to the original; for a pixel-perfect copy of a complex layout, use the app's own **File › Save As › PDF**.
- Charts in Office files and old Windows pictures (EMF/WMF) appear as gray boxes.
- Text in non-Latin scripts in Office files is drawn as pictures, so it can't be searched or copied in the PDF.
- Password-protected Office files need the password removed first.

## Build from source

Requires Node.js and Python 3.

```sh
npm install
python3 build.py        # writes dist/Folio.html, folio-scan-helper.py, version.json, Folio.zip and the updaters
```

The app is written as plain JavaScript modules in `src/js/` (joined in file-name order), with styles in `src/css/app.css` and the page shell in `src/index.html`. `build.py` inlines everything, including the libraries and fonts, into a single file, stamps it with the version in `VERSION`, and packs `dist/Folio.zip` with the updaters from `updater/`. Release steps are in [tools/release.md](tools/release.md); changes are listed in [CHANGELOG.md](CHANGELOG.md).

### Tests

The tests drive the built page in Chromium with Playwright, and compare Office conversions with LibreOffice's.

```sh
pip install playwright pypdf pikepdf reportlab numpy python-docx python-pptx openpyxl pillow
python3 test/make_fixtures.py fx && node test/make_plain_scan.mjs fx
python3 test/make_office_fixtures.py ofx && python3 test/make_scan_photos.py scanfx
python3 test/make_textedit_fixtures.py tfx
python3 test/run_tests.py fx out
python3 test/test_editor.py fx out
python3 test/test_textedit.py tfx out     # needs pikepdf and poppler-utils
python3 test/test_protect.py fx out       # needs pikepdf and qpdf
python3 test/test_compress.py out
python3 test/test_xfa.py fx out           # add a folder of real XFA forms as a third argument to test those too
python3 test/test_scan.py scanfx out
python3 test/test_update.py out
python3 test/test_convert.py ofx out      # needs LibreOffice (soffice) and poppler-utils
```

## Credits

Folio bundles these open-source projects: [pdf-lib](https://github.com/Hopding/pdf-lib) (MIT), [PDF.js](https://github.com/mozilla/pdf.js) (Apache 2.0), [fflate](https://github.com/101arrowz/fflate) (MIT), [SortableJS](https://github.com/SortableJS/Sortable) (MIT), [qrcode-generator](https://github.com/kazuhikoarase/qrcode-generator) (MIT), and the Carlito and Caladea fonts (SIL Open Font License). Shape outlines come from the ECMA-376 preset shape definitions, as distributed with [Apache POI](https://github.com/apache/poi) (Apache 2.0).
