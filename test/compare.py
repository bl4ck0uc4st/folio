"""Side-by-side picture and word-position drift between a reference PDF and ours."""
import re, statistics, subprocess, sys, pathlib
from PIL import Image
ref, new, out = sys.argv[1], sys.argv[2], pathlib.Path(sys.argv[3])
pages = int(sys.argv[4]) if len(sys.argv) > 4 else 1
def words(pdf, page):
    xml = subprocess.run(["pdftotext", "-bbox", "-f", str(page), "-l", str(page), pdf, "-"], capture_output=True, text=True).stdout
    return [(m.group(5), float(m.group(1)), float(m.group(4))) for m in re.finditer(r'<word xMin="([\d.]+)" yMin="([\d.]+)" xMax="([\d.]+)" yMax="([\d.]+)">([^<]*)</word>', xml)]
for pg in range(1, pages + 1):
    a, b = words(ref, pg), words(new, pg)
    used, dx, dy, ok, worst = set(), [], [], 0, []
    for t, x, y in a:
        best = None
        for j, (t2, x2, y2) in enumerate(b):
            if j in used or t2 != t: continue
            d = abs(x2 - x) + abs(y2 - y)
            if best is None or d < best[0]: best = (d, j, x2 - x, y2 - y)
        if best:
            used.add(best[1]); dx.append(best[2]); dy.append(best[3])
            if abs(best[2]) <= 3 and abs(best[3]) <= 3: ok += 1
            else: worst.append((t, round(best[2], 1), round(best[3], 1), round(y)))
        else: worst.append((t, None, None, round(y)))
    print(f"page {pg}: {len(a)} words, {ok/max(1,len(a)):.0%} within 3pt, median dx {statistics.median(dx) if dx else 0:.1f} dy {statistics.median(dy) if dy else 0:.1f}")
    for w in worst[:8]: print("    off:", w)
    for pdf, tag in ((ref, "a"), (new, "b")):
        subprocess.run(["pdftoppm", "-r", "60", "-f", str(pg), "-l", str(pg), "-png", "-singlefile", pdf, str(out) + f"_{tag}"], check=True)
    A, B = Image.open(str(out) + "_a.png"), Image.open(str(out) + "_b.png")
    im = Image.new("RGB", (A.width + B.width + 10, max(A.height, B.height)), (120, 120, 120))
    im.paste(A, (0, 0)); im.paste(B, (A.width + 10, 0)); im.save(f"{out}_p{pg}.png")
