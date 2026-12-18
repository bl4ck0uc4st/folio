"""Offline Glacier Reader and Protect PDF workflows. Pass make_fixtures.py and make_xfa_fixture.py's output directory."""
import io
import pathlib
import sys
import tempfile
import zipfile

from playwright.sync_api import sync_playwright
from pypdf import PdfReader, PdfWriter

ROOT = pathlib.Path(__file__).resolve().parents[1]
APP = (ROOT / "dist/Folio.html").as_uri()
FX = pathlib.Path(sys.argv[1])
SECRET = "Local test #7!"
ORIGINAL = FX / "a.pdf"
OWNER = "owner of restriction"


def protect(open_password, owner, algorithm):
    writer = PdfWriter(clone_from=ORIGINAL)
    writer.encrypt(open_password, owner, algorithm=algorithm, permissions_flag=4)
    data = io.BytesIO()
    writer.write(data)
    return {"name": algorithm + ".pdf", "mimeType": "application/pdf", "buffer": data.getvalue()}


def assert_copy(bytes_):
    reader = PdfReader(io.BytesIO(bytes_))
    assert not reader.is_encrypted
    assert len(reader.pages) == 3 and "TOPMARK A1" in reader.pages[0].extract_text()


def smoke(page, out):
    errors, downloads, network = [], [], []
    page.on("pageerror", lambda error: errors.append(str(error)))
    page.on("download", lambda download: downloads.append(download.suggested_filename))
    page.on("request", lambda request: network.append(request.url) if request.url.startswith(("http:", "https:")) else None)
    page.set_default_timeout(12000)
    page.goto(APP + "#/")
    page.wait_for_selector(".home")

    def choose(tool, files):
        page.evaluate("(id) => PDFToolkit.go(id)", tool)
        clear = page.locator(".head-actions").get_by_text("Clear", exact=True)
        if clear.count():
            clear.click()
        page.set_input_files("#file-input", files)

    def save():
        with page.expect_download() as result:
            page.click("#primary")
        page.wait_for_selector("#busy", state="hidden")
        path = out / result.value.suggested_filename
        result.value.save_as(path)
        return path

    def rejected(text):
        n = len(downloads)
        page.click("#primary")
        page.locator(".field-error").filter(has_text=text).first.wait_for()
        page.wait_for_selector("#busy", state="hidden")
        assert len(downloads) == n

    choose("lock", ORIGINAL)
    for pw, confirm, why in [
        (" ", " ", "Choose a password"),
        ("é" * 64, "é" * 64, "127 bytes"),
        ("abc", "def", "don’t match"),
    ]:
        page.fill("#lock-pw", pw)
        page.fill("#lock-pw2", confirm)
        rejected(why)
    page.fill("#lock-pw", SECRET)
    page.fill("#lock-pw2", SECRET)
    page.click(".pw-show")
    assert page.get_attribute("#lock-pw", "type") == "text"
    locked = save()
    assert page.input_value("#lock-pw") == "" and page.get_attribute("#lock-pw", "type") == "password"
    encrypted = PdfReader(locked)
    assert encrypted.is_encrypted and encrypted.trailer["/Encrypt"]["/R"] == 6
    assert not encrypted.decrypt("incorrect") and encrypted.decrypt(SECRET)
    assert len(encrypted.pages) == 3
    print("PASS Lock PDF validates, creates AES-256 PDF and clears inputs")

    choose("unlock", locked)
    page.fill("#pw-input", "wrong")
    page.click("#pw-modal button.primary")
    page.locator("#pw-msg").filter(has_text="didn't work").wait_for()
    page.fill("#pw-input", SECRET)
    page.click("#pw-modal button.primary")
    page.wait_for_selector(".pdf-paper canvas")
    assert page.url.endswith("#/reader") and not page.locator("#primary").count()
    assert len(downloads) == 1
    page.get_by_role("button", name="Next", exact=True).click()
    page.wait_for_selector(".pdf-paper canvas")
    assert page.get_by_label("Page number").input_value() == "2"
    page.get_by_label("Zoom").select_option("1.25")
    page.wait_for_selector(".pdf-paper canvas")
    expected = float(encrypted.pages[1].mediabox.width) * 1.25
    assert abs(page.locator(".pdf-paper").bounding_box()["width"] - expected) < 1
    assert page.evaluate("() => ![...PDFToolkit.sources.values()].some(src => src.password)")
    print("PASS Unlock PDF opens only Reader, with working navigation and zoom")

    page.get_by_role("button", name="Remove PDF Password", exact=True).click()
    assert page.input_value("#remove-pw-0") == ""
    rejected("Enter the current password")
    page.fill("#remove-pw-0", "wrong")
    rejected("didn’t work")
    page.fill("#remove-pw-0", SECRET)
    without = save()
    assert without.name.endswith(" (no password).pdf")
    assert page.input_value("#remove-pw-0") == "" and page.is_visible(".pdf-success")
    assert_copy(without.read_bytes())
    assert PdfReader(locked).is_encrypted
    choose("reader", without)
    page.wait_for_selector(".pdf-paper canvas")
    assert not page.locator("#pw-modal").count()
    assert not page.get_by_role("button", name="Remove PDF Password", exact=True).count()
    print("PASS Remove PDF Password verifies current password, preserves text and leaves original protected")

    choose("remove", ORIGINAL)
    page.fill("#remove-pw-0", "unused")
    rejected("already unlocked")
    choose("remove", [protect("", OWNER, "AES-256"), protect("open me", OWNER, "AES-128")])
    page.fill("#remove-pw-0", "incorrect")
    page.fill("#remove-pw-1", "open me")
    rejected("didn’t work")
    page.fill("#remove-pw-0", OWNER)
    with zipfile.ZipFile(save()) as archive:
        assert len(archive.namelist()) == 2
        for name in archive.namelist():
            assert_copy(archive.read(name))
    print("PASS Batch removal accepts verified owner and open passwords, rejects unprotected and incorrect inputs")

    choose("edit", FX / "xfa_sample.pdf")
    page.wait_for_selector(".pdf-paper .xfaLayer")
    assert page.url.endswith("#/reader")
    assert "Sample visitor application" in page.inner_text(".xfaLayer")
    assert not page.locator(".xfaLayer :is(input, select, button, textarea):enabled, .xfaLayer a[href]").count()
    page.get_by_role("button", name="Next", exact=True).click()
    page.wait_for_selector(".pdf-paper .xfaLayer")
    assert "Purpose of visit" in page.inner_text(".xfaLayer")
    page.get_by_role("button", name="Fill Adobe form", exact=True).click()
    page.wait_for_selector(".xf-page input:enabled")
    assert page.url.endswith("#/xfa")
    page.locator('[xfaname="FamilyName"] input').first.fill("Test Name")
    page.locator('[xfaname="Country"] select').first.select_option("India")
    page.locator('[xfaname="Married"] input').first.check()
    filled = save()
    choose("reader", filled)
    page.wait_for_selector(".pdf-paper .xfaLayer")
    assert page.locator('[xfaname="FamilyName"] input').first.input_value() == "Test Name"
    assert page.locator('[xfaname="Country"] select').first.input_value() == "India"
    assert page.locator('[xfaname="Married"] input').first.is_checked()
    print("PASS Read-only XFA rendering, page navigation, editable handoff and filled form round trip")
    assert SECRET not in page.evaluate("() => JSON.stringify([localStorage, sessionStorage, PDFToolkit.TOOL.lock.state])")
    assert not errors and not network, (errors, network)
    print("PASS No page errors, application network requests or saved password")


if __name__ == "__main__":
    with sync_playwright() as p, tempfile.TemporaryDirectory() as output:
        browser = p.chromium.launch()
        smoke(browser.new_page(accept_downloads=True, offline=True), pathlib.Path(output))
        browser.close()
