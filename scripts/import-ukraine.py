"""Build the separate web search index from the ministry's KATOTTG workbooks."""
import hashlib
import json
import re
import sys
from collections import Counter, defaultdict
from pathlib import Path
from urllib.request import urlopen
from xml.etree import ElementTree as ET
from zipfile import ZipFile

BASE = "https://mindev.gov.ua/storage/app/sites/1/uploaded-files/"
# YYYY-MM-DD, file name, SHA-256. The last edition is authoritative.
EDITIONS = [
    ("2024-07-26", "codification-260724.xlsx", "17a382bcb9a6287edd126799d984f7bd0c7edc423eaf9b779721bba8544d119c"),
    ("2024-12-20", "kodifikator-20-12-2024-1.xlsx", "22b9bad8b97e08bfccbbf78517e5e3974c04362de00181c5c5fa9a228111edb0"),
    ("2025-12-03", "kodifikator-03-12-2025-7.xlsx", "cac716b51b56c7b140a0efd06ead3f8a0463d2be8d1f22daf1e664f5a79ff50a"),
    ("2026-06-22", "kodifikator-22-06-2026.xlsx", "ebea021ed20e65666a2fae25497cd8e083e145949ac5c2a5568b3e5c451e08d1"),
    ("2026-07-07", "kodifikator-07-07.xlsx", "5c5317759b2b90208e9b00338bc3db3c5e694272a166acf73f1543b3e18ecbea"),
]
OUT = Path(__file__).resolve().parents[1] / "web-data" / "ukraine.mjs"


def rows(path):
    with ZipFile(path) as data:
        strings = ["".join(s.itertext()).strip() for s in ET.fromstring(data.read("xl/sharedStrings.xml"))]
        for _, row in ET.iterparse(data.open("xl/worksheets/sheet1.xml")):
            if not row.tag.endswith("}row"):
                continue
            values = [""] * 7
            for cell in row:
                i = ord(cell.get("r")[0]) - ord("A")
                value = cell.findtext("{*}v")
                if value and i < 7:
                    values[i] = strings[int(value)] if cell.get("t") == "s" else value.strip()
            row.clear()
            if values[0].startswith("UA"):
                yield values


def read(cache, edition):
    date, name, sha = edition
    path = cache / name
    if not path.exists():
        with urlopen(BASE + name, timeout=60) as response:
            path.write_bytes(response.read())
    if hashlib.sha256(path.read_bytes()).hexdigest() != sha:
        raise ValueError(f"Unexpected contents of {name}. Verify against the ministry before importing.")
    regions, districts, areas, places = {}, {}, {}, {}
    for region, district, area, town, subdistrict, category, label in rows(path):
        # Four cells use Cyrillic С in the December 2024 workbook.
        category = category.replace("С", "C")
        if category in ("O", "K"):
            regions[region[:4]] = label + (" область" if category == "O" and region[:4] != "UA01" else "")
        if category == "P":
            districts[district] = label
        elif category == "H":
            areas[area[:9]] = [label, districts[district]]
        elif category in ("K", "M", "C", "X"):
            code = region if category == "K" else town
            if not re.fullmatch(r"UA\d{17}", code) or code in places or not label or subdistrict:
                raise ValueError((date, code, label))
            # Prypiat and Chornobyl repeat the oblast in both administrative columns.
            if region == district == area:
                areas[area[:9]] = ["", ""]
            if category != "K" and (code[:9] not in areas or not all(
                code.startswith(value[:size]) for value, size in [(region, 4), (district, 6), (area, 9)]
            )):
                raise ValueError((date, code, area))
            places[code] = (category, label)
        elif category not in ("O", "B"):
            raise ValueError((date, category, label))
    return regions, areas, places


def main(cache):
    cache.mkdir(parents=True, exist_ok=True)
    history = defaultdict(list)
    for edition in EDITIONS[:-1]:
        _, _, old = read(cache, edition)
        for code, (_, label) in old.items():
            if label not in history[code]:
                history[code].append(label)
    date, name, _ = EDITIONS[-1]
    regions, areas, places = read(cache, EDITIONS[-1])
    if len(regions) != 27 or {key[:4] for key in places} != set(regions):
        raise ValueError("Incomplete regional coverage")
    # Only join names by the complete, stable code. Never carry a retired code forward.
    records = [
        [code, category, label, *(n for n in history[code] if n != label)]
        for code, (category, label) in sorted(places.items())
    ]
    keys = Counter((code[:9], kind, label) for code, kind, label, *_ in records)
    ambiguous = {code for code, kind, label, *_ in records if keys[code[:9], kind, label] > 1}
    cues = json.loads(OUT.with_name("namesakes.json").read_text(encoding="utf8"))
    if ambiguous != set(cues):
        raise ValueError("Check disambiguation hints for changed namesakes before releasing")
    hints = {code: hint for code, (_, hint) in cues.items()}
    data = dict(edition=date, source=BASE + name, regions=regions, areas=areas, hints=hints, places=records)
    payload = json.dumps(data, ensure_ascii=False, separators=(",", ":")).replace("],[", "],\n[")
    if chr(96) in payload or "$" + "{" in payload or json.loads(payload) != data:
        raise ValueError("Unsafe or invalid catalog data")
    # Keep the payload as text so the schedule Worker never parses 29k rows at startup.
    OUT.parent.mkdir(exist_ok=True)
    with OUT.open("w", encoding="utf8", newline="\n") as output:
        output.write("// Generated by scripts/import-ukraine.py. Do not edit.\n")
        output.write(f"export const edition = '{date}';\n")
        output.write("export const catalog = String.raw" + chr(96) + payload + chr(96) + ";\n")
    print(date, len(records), "places,", sum(len(p)-3 for p in records), "former names")
    print(Counter(p[1] for p in records))
    print(Counter(p[0][:4] for p in records))


if __name__ == "__main__":
    main(Path(sys.argv[1]) if len(sys.argv) > 1 else Path(".wrangler/katottg"))
