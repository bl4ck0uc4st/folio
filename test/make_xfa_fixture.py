"""Writes xfa_sample.pdf: a small dynamic XFA form (the kind Adobe Reader lays out from XML, like IRCC forms).

Its only PDF page says "Please wait...", as real ones do; the form itself lives in the XFA template:
two pages with text boxes, a multi-line box, a drop-down list, a checkbox and a yes/no choice.
Usage: python3 test/make_xfa_fixture.py OUTDIR
"""
import pathlib
import sys

import pikepdf

TEMPLATE = """<template xmlns="http://www.xfa.org/schema/xfa-template/3.3/">
<subform name="form1" layout="tb" locale="en_US">
  <pageSet>
    <pageArea name="Page1" id="Page1">
      <contentArea x="0.5in" y="0.5in" w="7.5in" h="10in"/>
      <medium stock="letter" short="8.5in" long="11in"/>
    </pageArea>
  </pageSet>
  <subform name="Page1" w="7.5in" layout="tb">
    <draw name="Title" w="7.5in" h="0.45in"><font typeface="Helvetica" size="16pt" weight="bold"/>
      <value><text>Sample visitor application</text></value></draw>
    <subform name="Name" w="7.5in" layout="lr-tb">
      <field name="FamilyName" w="3.7in" h="0.5in">
        <caption placement="top" reserve="0.18in"><font typeface="Helvetica" size="8pt"/><value><text>Family name</text></value></caption>
        <font typeface="Helvetica" size="10pt"/><ui><textEdit/></ui><value><text maxChars="60"/></value>
        <validate nullTest="error"/></field>
      <field name="GivenName" w="3.7in" h="0.5in" x="0in">
        <caption placement="top" reserve="0.18in"><font typeface="Helvetica" size="8pt"/><value><text>Given names</text></value></caption>
        <font typeface="Helvetica" size="10pt"/><ui><textEdit/></ui><value><text maxChars="60"/></value></field>
    </subform>
    <field name="Country" w="3.7in" h="0.5in">
      <caption placement="top" reserve="0.18in"><font typeface="Helvetica" size="8pt"/><value><text>Country of birth</text></value></caption>
      <font typeface="Helvetica" size="10pt"/>
      <ui><choiceList open="onEntry"/></ui>
      <items><text>Canada</text><text>India</text><text>Mexico</text></items></field>
    <field name="Married" w="3.7in" h="0.3in">
      <caption placement="right" reserve="3.3in"><font typeface="Helvetica" size="9pt"/><value><text>I am married</text></value></caption>
      <ui><checkButton size="10pt"/></ui>
      <items><integer>1</integer><integer>0</integer></items></field>
    <exclGroup name="Visited" w="7.5in" h="0.3in" layout="lr-tb">
      <field name="Yes" w="1.2in" h="0.3in">
        <caption placement="right" reserve="0.8in"><font typeface="Helvetica" size="9pt"/><value><text>Yes</text></value></caption>
        <ui><checkButton shape="round" size="10pt"/></ui><items><text>Y</text></items></field>
      <field name="No" w="1.2in" h="0.3in">
        <caption placement="right" reserve="0.8in"><font typeface="Helvetica" size="9pt"/><value><text>No</text></value></caption>
        <ui><checkButton shape="round" size="10pt"/></ui><items><text>N</text></items></field>
    </exclGroup>
  </subform>
  <subform name="Page2" w="7.5in" layout="tb">
    <breakBefore targetType="pageArea" startNew="1"/>
    <draw name="Title2" w="7.5in" h="0.45in"><font typeface="Helvetica" size="14pt" weight="bold"/>
      <value><text>Purpose of visit</text></value></draw>
    <field name="Details" w="7.5in" h="1.5in">
      <caption placement="top" reserve="0.18in"><font typeface="Helvetica" size="8pt"/><value><text>Tell us about your trip</text></value></caption>
      <font typeface="Helvetica" size="10pt"/><ui><textEdit multiLine="1"/></ui></field>
  </subform>
</subform>
</template>"""

DATASETS = """<xfa:datasets xmlns:xfa="http://www.xfa.org/schema/xfa-data/1.0/"><xfa:data><form1><Page1><Name><FamilyName/><GivenName/></Name><Country/><Married>0</Married><Visited/></Page1><Page2><Details/></Page2></form1></xfa:data></xfa:datasets>"""

PLACEHOLDER = [
    "Please wait...",
    "If this message is not eventually replaced by the proper contents of the document, your PDF",
    "viewer may not be able to display this type of document.",
]


def build(path):
    pdf = pikepdf.new()
    lines = [b"BT /F1 18 Tf 72 720 Td (%s) Tj ET" % PLACEHOLDER[0].encode()]
    for i, t in enumerate(PLACEHOLDER[1:]):
        lines.append(b"BT /F1 10 Tf 72 %d Td (%s) Tj ET" % (690 - 14 * i, t.encode()))
    font = pdf.make_indirect(pikepdf.Dictionary(Type=pikepdf.Name.Font, Subtype=pikepdf.Name.Type1, BaseFont=pikepdf.Name.Helvetica))
    page = pikepdf.Dictionary(Type=pikepdf.Name.Page, MediaBox=[0, 0, 612, 792],
                              Resources=pikepdf.Dictionary(Font=pikepdf.Dictionary(F1=font)),
                              Contents=pdf.make_stream(b"\n".join(lines)))
    pdf.pages.append(pikepdf.Page(page))
    parts = [("preamble", '<?xml version="1.0" encoding="UTF-8"?>\n<xdp:xdp xmlns:xdp="http://ns.adobe.com/xdp/">'),
             ("template", TEMPLATE), ("datasets", DATASETS), ("postamble", "</xdp:xdp>")]
    xfa = pikepdf.Array()
    for name, text in parts:
        xfa.append(pikepdf.String(name))
        xfa.append(pdf.make_stream(text.encode("utf-8")))
    pdf.Root.AcroForm = pdf.make_indirect(pikepdf.Dictionary(Fields=pikepdf.Array(), XFA=xfa))
    pdf.Root.NeedsRendering = True
    pdf.save(path, deterministic_id=True)


if __name__ == "__main__":
    out = pathlib.Path(sys.argv[1] if len(sys.argv) > 1 else ".")
    out.mkdir(parents=True, exist_ok=True)
    build(out / "xfa_sample.pdf")
    print(out / "xfa_sample.pdf")
