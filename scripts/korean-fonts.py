"""Regenerate hosted Korean UI and starter slide subsets from the bundled OFL fonts."""
from pathlib import Path

from fontTools import subset
from fontTools.ttLib import TTFont

root = Path(__file__).resolve().parent.parent
fonts = root / "assets/fonts"
sources = [root / "index.html", *(root / "src").rglob("*.js")]
hangul = {ord(c) for path in sources for c in path.read_text("utf-8") if "가" <= c <= "힣"}

for weight in ("Light", "Regular", "Bold", "ExtraBold"):
    font = TTFont(fonts / f"Pretendard-{weight}.woff", recalcTimestamp=False)
    options = subset.Options()
    options.name_IDs = ["*"]
    options.name_languages = ["*"]
    subsetter = subset.Subsetter(options)
    subsetter.populate(unicodes=hangul)
    subsetter.subset(font)
    # Pretendard is a reserved name. Give each subset its own family and ID.
    for record in font["name"].names:
        if record.nameID in (1, 3, 4, 6, 16):
            family = "OrdoKoreanUI" if record.nameID in (3, 6) else "Ordo Korean UI"
            name = record.toUnicode().replace("Pretendard", family)
            record.string = name.encode(record.getEncoding())
    font.save(fonts / f"OrdoKoreanUI-{weight}.woff")
