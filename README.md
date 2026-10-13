# Folio

PDF tools that run entirely on your Mac. Folio is one HTML file: open it in Safari or Chrome and merge, split, sign, edit and convert documents without uploading anything. The page's security settings block every network connection, so your files never leave your computer.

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

1. Download [`dist/Folio.html`](dist/Folio.html) (on GitHub, open it and choose **Download raw file**).
2. Double-click it. It opens in your browser and works with Wi-Fi turned off.

Pick a tool on the home screen, then drop your files into it or press **⌘O**. Press **/** on the home screen (or **⌘K** anywhere) to search for a tool.

## Tools

| Group | Tools |
| --- | --- |
| Organize | Merge PDF, Split & delete pages, Organize pages, Rotate PDF (whole file or single pages), Crop PDF |
| Edit & sign | Edit PDF (text, notes, highlight, draw, shapes, pictures, white-out, redact), Sign PDF, Page numbers |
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

- Word, PowerPoint and Excel files are laid out by Folio itself, using look-alike fonts. Simple documents come out very close to the original; for a pixel-perfect copy of a complex layout, use the app's own **File › Save As › PDF**.
- Charts in Office files and old Windows pictures (EMF/WMF) appear as gray boxes.
- Text in non-Latin scripts in Office files is drawn as pictures, so it can't be searched or copied in the PDF.
- Password-protected Office files need the password removed first.

## Build from source

Requires Node.js and Python 3.

```sh
npm install
python3 build.py        # writes dist/Folio.html and dist/folio-scan-helper.py
```

The app is written as plain JavaScript modules in `src/js/` (joined in file-name order), with styles in `src/css/app.css` and the page shell in `src/index.html`. `build.py` inlines everything, including the libraries and fonts, into a single file.

### Tests

The tests drive the built page in Chromium with Playwright, and compare Office conversions with LibreOffice's.

```sh
pip install playwright pypdf python-docx python-pptx openpyxl pillow
python3 test/make_fixtures.py fx && node test/make_plain_scan.mjs fx
python3 test/make_office_fixtures.py ofx && python3 test/make_scan_photos.py scanfx
python3 test/run_tests.py fx out
python3 test/test_editor.py fx out
python3 test/test_scan.py scanfx out
python3 test/test_convert.py ofx out      # needs LibreOffice (soffice) and poppler-utils
```

## Credits

Folio bundles these open-source projects: [pdf-lib](https://github.com/Hopding/pdf-lib) (MIT), [PDF.js](https://github.com/mozilla/pdf.js) (Apache 2.0), [fflate](https://github.com/101arrowz/fflate) (MIT), [SortableJS](https://github.com/SortableJS/Sortable) (MIT), [qrcode-generator](https://github.com/kazuhikoarase/qrcode-generator) (MIT), and the Carlito and Caladea fonts (SIL Open Font License). Shape outlines come from the ECMA-376 preset shape definitions, as distributed with [Apache POI](https://github.com/apache/poi) (Apache 2.0).
