/* ---------- Start ---------- */
// Handy for poking around in the browser console (and for the automated tests).
// Feature modules may add their own entries earlier with Object.assign(window.PDFToolkit || {}, {...}).
window.PDFToolkit = Object.assign(window.PDFToolkit || {}, { S, TOOL, sources, parseRanges, rangeText, jpegOrientation, stripApp1, go, detectQuad, processScan, blobToImage, createSource, analyzePage, buildLines, mapFont, docxToPdf, DocxDoc, paraGeo, prepareFlow, pptxToPdf, PptxDoc, xlsxToPdf, formatValue });
init();
