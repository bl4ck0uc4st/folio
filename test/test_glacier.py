"""Exercise the actual offline Mac page. Run with 'python3 test/test_glacier.py fx out'."""
import pathlib
import sys

from playwright.sync_api import sync_playwright
from pypdf import PdfReader

ROOT = pathlib.Path(__file__).resolve().parents[1]
APP = (ROOT / "dist/Folio.html").as_uri()
FX, OUT = map(pathlib.Path, sys.argv[1:3])
OUT.mkdir(parents=True, exist_ok=True)
WINDOWS_TOOLS = set("""reader organize split rotate crop numbers watermark lock unlock remove images
    word2pdf pdf2word toimg pdf2excel xls2pdf ppt2pdf pdf2ppt edit merge compress sign scan""".split())
SIZES = [(1440, 956), (1280, 720), (1060, 768), (992, 710), (821, 630), (768, 650),
         (621, 660), (430, 760), (390, 844), (360, 740), (320, 650)]
GEOMETRY = r"""()=>{
    const problems=[];
    for(const s of ['body','#content','.desk-top','.home','.tool-head','#bar','.desk-cta','.shortcut','.tc-name']) {
      for(const el of document.querySelectorAll(s)){
        if(el.clientWidth && el.scrollWidth>el.clientWidth+2) problems.push(s+' overflows '+(el.scrollWidth-el.clientWidth));
      }
    }
    const headers=['.brand','.theme-picker','.desk-top-search','.desk-person','.desk-privacy','#mobile-home'];
    const controls=headers.map(k=>[k,document.querySelector(k).getBoundingClientRect()]).filter(([,b])=>b.width);
    for(let i=0;i<controls.length;i++){
      const [s,b]=controls[i];
      if(b.left<0 || b.top<0 || b.right>innerWidth+1 || b.bottom>innerHeight+1)problems.push(s+' clipped');
      for(const [s2,c] of controls.slice(i+1))
        if(b.right>c.left && b.left<c.right && b.top<c.bottom && b.bottom>c.top)problems.push(s+' intersects '+s2);
    }
    return problems;
}"""


def exercise(page, theme):
    issues, requests = [], []
    page.set_default_timeout(6000)
    page.on("pageerror", lambda e: issues.append(str(e)))
    page.on("request", lambda req: requests.append(req.url) if req.url.startswith(("http:", "https:")) else None)
    page.goto(APP + "#/?mac=Local%20Mac")
    page.wait_for_selector(".home")
    assert "Local Mac" in page.inner_text("#home-greeting") and "mac=" not in page.url
    assert page.get_attribute("html", "data-theme") == theme
    assert page.locator(".desk-mark svg").count() == 1
    assert page.get_attribute(".brand", "href") == "https://github.com/bl4ck0uc4st/folio"

    def cards():
        return page.locator(".tool-card:visible").evaluate_all("els => els.map(e => e.dataset.tool)")

    def group(cat):
        page.locator(f'.desk-filter[data-group="{cat}"]:visible').first.click()

    def geometry(label):
        for w, h in [*SIZES, SIZES[0]]:
            page.set_viewport_size({"width": w, "height": h})
            page.evaluate("async()=>{await document.fonts.ready; await new Promise(r=>requestAnimationFrame(r));}")
            if label == "editor":
                # Fit width is debounced while the window is still changing.
                assert page.evaluate("""async () => {
                  const content = document.querySelector('#content');
                  const expected = Math.min(860, Math.max(280, content.clientWidth-72));
                  for(let i=0; i<100; i++) {
                    const paper = document.querySelector('.ed-page').getBoundingClientRect();
                    if (Math.abs(paper.width - expected)<1) return true;
                    await new Promise(r=>requestAnimationFrame(r));
                  }
                  return false;
                }"""), (w, h)
            for failure in page.evaluate(GEOMETRY):
                issues.append(f"{theme} {label} {w} {failure}")
            if w == 390:
                page.screenshot(path=str(OUT / f"{label}-{theme}-narrow.png"))

    assert len(cards()) == 24 and set(cards()) == WINDOWS_TOOLS | {"xfa"}
    assert page.locator("[data-shortcut]").count() == 5
    geometry("home")
    print("Checked", theme, "home at", len(SIZES), "sizes", issues)
    page.locator(".save-tool").first.click()
    page.click(".layout-view[data-layout=list]")
    page.click(".desk-person")
    page.fill("#greeting-name", "Test Person")
    page.press("#greeting-name", "Enter")
    page.reload()
    assert page.get_attribute(".directory", "data-layout") == "list"
    assert page.inner_text(".desk-person") == "TP"
    group("saved")
    assert cards() == ["reader"]
    page.locator(".save-tool:visible").click()
    assert cards() == []
    group("protect")
    assert cards() == ["lock", "unlock", "remove"]
    page.keyboard.press("/")
    assert page.evaluate("document.activeElement.id") == "tool-search"
    page.keyboard.type("remove pdf password")
    assert cards() == ["remove"]
    page.keyboard.press("Enter")
    assert page.url.endswith("#/remove"), page.url
    page.go_back()
    page.wait_for_selector(".home")
    group("history")
    assert cards() == ["remove"]
    group("all")
    page.click(".layout-view[data-layout=grid]")
    page.click(".open-scan")
    assert page.url.endswith("#/scan")
    page.keyboard.press("Meta+k")
    assert page.evaluate("document.activeElement.id") == "tool-search"
    with page.expect_file_chooser() as chooser:
        page.keyboard.press("Meta+o")
    chooser.value.set_files(FX / "a.pdf")
    page.wait_for_selector(".pdf-paper canvas")
    assert page.url.endswith("#/reader")
    page.keyboard.press("ArrowRight")
    page.wait_for_selector(".pdf-paper canvas")
    other = "light" if theme == "dark" else "dark"
    page.click(f".theme-choice[data-theme={other}]")
    assert page.get_attribute("html", "data-theme") == other
    assert page.get_by_label("Page number").input_value() == "2"
    page.reload()
    assert page.get_attribute("html", "data-theme") == other
    page.click("#mobile-home")
    page.evaluate("""buffers=>{
      const dt = new DataTransfer();
      buffers.forEach((bytes,i)=>dt.items.add(new File([new Uint8Array(bytes)],'internal-'+i+'.pdf',{type:'application/pdf'})));
      for(const type of ['dragenter','dragover','drop']) window.dispatchEvent(new DragEvent(type,{dataTransfer:dt}));
    }""", [list((FX / f).read_bytes()) for f in ("a.pdf", "b.pdf")])
    page.wait_for_selector(".main[data-tool=merge] .grid > :nth-child(2)")
    assert page.evaluate("PDFToolkit.TOOL.merge.state.items.length") == 2
    page.click("#mobile-home")
    page.set_input_files("#file-input", FX / "photo1.jpg")
    page.wait_for_selector(".main[data-tool=images] #primary")
    page.click("#mobile-home")
    page.set_input_files("#file-input", {"name": "private-name.csv", "mimeType": "text/csv",
                                          "buffer": b'Item,Value\nGlacier,17\nSummit,23\n'})
    page.wait_for_selector("#primary")
    assert page.url.endswith("#/xls2pdf")
    with page.expect_download() as pdf:
        page.click("#primary")
    output = OUT / f"{theme}-csv.pdf"
    pdf.value.save_as(output)
    raw = PdfReader(output).pages[0]
    assert "Glacier" in raw.extract_text() and b"NaN" not in raw.get_contents().get_data()
    local = page.evaluate("JSON.stringify([localStorage,sessionStorage])")
    assert all(v not in local for v in ("private-name.csv", "internal-1.pdf", "photo1.jpg", "Local Mac"))
    page.evaluate("""localStorage.setItem('pdf-toolkit/signatures',JSON.stringify({initials:'dummy'}))""")
    page.click("#stamp")
    page.get_by_role("button", name="Forget saved signatures").click()
    assert page.evaluate("localStorage.getItem('pdf-toolkit/signatures')") is None
    page.get_by_role("button", name="Done", exact=True).click()
    page.click("#mobile-home")
    page.click(f".theme-choice[data-theme={theme}]")
    page.click(".shortcut-edit")
    page.set_input_files("#file-input", FX / "a.pdf")
    page.wait_for_selector(".ed-scroll .ed-page img[src]")
    geometry("editor")
    for _ in range(7):
        page.get_by_role("button", name="Zoom in", exact=True).click()
    assert page.evaluate("""() => {
      const content = document.querySelector('#content');
      const paper = document.querySelector('.ed-page');
      content.scrollLeft = 0;
      const left = paper.getBoundingClientRect().left >= content.getBoundingClientRect().left;
      content.scrollLeft = content.scrollWidth;
      return left && paper.getBoundingClientRect().right <= content.getBoundingClientRect().right;
    }""")
    print("Checked", theme, "editor, commands, preferences, routing and CSV download", issues)
    assert not requests and not issues, (requests, issues)
    page.close()


with sync_playwright() as p:
    browser = p.chromium.launch()
    for look in ("light", "dark"):
        exercise(browser.new_page(offline=True, color_scheme=look, reduced_motion="reduce",
                                  viewport={"width": 1440, "height": 956}), look)
    browser.close()
    print("PASS Glacier light and dark, layout, navigation, tool parity, privacy and offline imports")
