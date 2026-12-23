"""Turn the extracted grids into data/timetable.json.
usage: python build.py grids.json coords.json ../data/timetable.json

A trip is a list of calls [stopId, minutes|null, mode, note?].
mode: "" board and alight, "b" boarding only, "a" alighting only.
minutes null = the operator publishes no time for that stop.
"""
import json, re, sys

G = json.load(open(sys.argv[1]))
COORDS = json.load(open(sys.argv[2]))
JA = G.pop("_ja")

# PDF name -> (display name, id). Only names needing a change are listed.
RENAME = {
    "Hakuba Happo Bus Terminal": "Happo Bus Terminal",
    "ABLE Hakuba GORYU ESCAL PLAZA": "Goryu Escal Plaza",
    "ABLE Hakuba GORYU IIMORI": "Goryu Iimori",
    "White Resort HAKUBA SANOSAKA": "Sanosaka",
    "Kashimayari Ski Resort Family Park (Nakatsuna Slope)": "Kashimayari (Nakatsuna Slope)",
    "Kashimayari Ski Resort Family Park (Central Slope)": "Kashimayari (Central Slope)",
    "ANA Holiday Inn Resort Shinano Omachi Kuroyon": "ANA Holiday Inn Kuroyon",
    "Omachi Onsenkyo Ent.(Kurobeji)": "Omachi Onsenkyo Entrance (Kurobeji)",
    "Kurobeji": "Omachi Onsenkyo Entrance (Kurobeji)",
    "Omachi Onsenkyo Ent.(Cafe Hinoki)": "Omachi Onsenkyo Entrance (Cafe Hinoki)",
    "Omachi Onsenkyo (Tateyama Prince Hotel Intersection)": "Omachi Onsenkyo (Tateyama Prince)",
    "Omachi Onsenkyo ＊": "Omachi Onsenkyo (Tateyama Prince)",
    "Omachi Onsenkyo": "Omachi Onsenkyo (old Sake Museum)",
    "Jigatake Snow Resort": "Jigatake",
    "Hakuba Cortina Snow Resort": "Cortina",
    "Hakuba Norikura Onsen Snow Resort": "Norikura",
    "Tsugaike Ent. (Uchikawa Sports)": "Tsugaike Entrance (Uchikawa Sports)",
    "Hakuba Iwatake Snow Field": "Iwatake",
    "Hakuba47 Mountain Resort": "Hakuba47",
    "Hakuba47 Ent.": "Hakuba47 Entrance",
    "JR Hakuba Sta.": "JR Hakuba Station",
    "JR Kamishiro Sta.": "JR Kamishiro Station",
    "JR Shinano Omachi Sta.": "JR Shinano-Omachi Station",
    "JR Minami Otari Sta.": "JR Minami-Otari Station",
    "Misorano Ent. (Ryusei Kaen)": "Ryusei Kaen (Misorano Entrance)",
    "Ryusei Kaen": "Ryusei Kaen (Misorano Entrance)",
    "Echoland Main Str.": "Echoland Main Street",
    "La Naige": "La Neige",
    "Happo Nakiyama Slope": "Happo Nakiyama",
    "Happo Gondola Lift": "Happo Gondola",
    "Happo Sakka Slope": "Happo Sakka",
    "Happo Kokusai Slope Evergreen": "Happo Kokusai",
    "Kanenonaruoka Slope": "Kanenonaruoka",
    "Tsugaike Gondola Lift": "Tsugaike Gondola",
    "SPICY Rentals Wadano,upper side": "SPICY Rentals Wadano",
    "Courtyard By Marriott Hakuba": "Courtyard by Marriott",
    "Kirikubo Ent.": "Kirikubo Entrance",
    "Hakuba Forest Ent.": "Hakuba Forest Entrance",
}
stops = {}


def stop(name):
    base = name.strip()
    key = RENAME.get(base) or RENAME.get(base.rstrip(" ＊")) or base.rstrip(" ＊")
    sid = re.sub(r"[^a-z0-9]+", "-", key.lower().replace("é", "e")).strip("-")
    if sid not in stops:
        ja = (JA.get(base) or "").rstrip(" ※")
        stops[sid] = {"id": sid, "en": key, "ja": ja}
        if sid in COORDS:
            stops[sid]["at"] = COORDS[sid]
    return sid


def mins(s):
    h, m = s.split(":")
    return int(h) * 60 + int(m)


def is_time(c):
    return ":" in c


def columns(g):
    """Indexes of trip columns, each with the nearest mark column to its left."""
    n = len(g["cols"])
    kinds = ["mark" if any(r[k] in "▲●" and r[k] for _, r in g["rows"]) and
             not any(is_time(r[k]) for _, r in g["rows"]) else "time" for k in range(n)]
    out, mark = [], None
    for k in range(n):
        if kinds[k] == "mark":
            mark = k
        else:
            out.append((k, mark))
    return out


MODE = {"▲": "b", "●": "a", "": ""}


def trips(gid, no=None, group=0, notes=None):
    """Timed trips. group picks the outbound (0) or return (1) half of a table."""
    g = G[gid]
    cols = columns(g)
    marks = []
    for _, m in cols:
        if m not in marks:
            marks.append(m)
    if gid == "I3":  # return trip 1 has its own mark column
        half = [c for c in cols if (g["cols"][c[0]] > 470) == bool(group)]
    elif len(marks) > 1:
        half = [c for c in cols if c[1] == marks[group]]
    else:
        half = cols
    res = []
    for i, (k, m) in enumerate(half):
        calls = []
        for name, r in g["rows"]:
            cell = r[k]
            if not is_time(cell):
                continue
            mode = MODE[r[m]] if m is not None else ""
            sid = stop(name)
            note = (notes or {}).get(sid)
            for t in cell.split():
                calls.append([sid, mins(t), mode] + ([note] if note else []))
        calls.sort(key=lambda c: c[1])
        res.append({"no": (no[i] if no else str(i + 1)), "calls": calls})
    return res


def start_only(gid, first_rows=None):
    """Lines that publish only the departure from the first stop."""
    g = G[gid]
    cols = columns(g)
    split = sorted({m for _, m in cols})
    names = [(n, r) for n, r in g["rows"]]
    out = []
    for group, order in ((0, names), (1, names[::-1])):
        ts = []
        for i, (k, m) in enumerate([c for c in cols if c[1] == split[group]]):
            calls, begun = [], False
            for n, r in order:
                begun = begun or is_time(r[k])
                if begun:
                    calls.append([stop(n), mins(r[k]) if is_time(r[k]) else None, MODE[r[m]]])
            ts.append({"no": str(i + 1), "calls": calls})
        out.append(ts)
    return out


def D(a, b):
    return [a, b]


V2_MAIN, V2_DOT = [D("2026-12-23", "2027-03-08")], [D("2026-12-14", "2026-12-22"), D("2027-03-09", "2027-03-20")]
V2_STAR = [D("2027-03-21", "2027-03-26")]


def v2(gid, labels):
    ts = trips(gid, [re.sub("[*+]", "", x) for x in labels])
    assert len(ts) == len(labels), (gid, len(ts), len(labels))
    for t, lab in zip(ts, labels):
        special = re.search(r"-([12])", lab)
        d = []
        if not special or special[1] == "1":
            d += V2_MAIN
        if "*" in lab:
            d += V2_DOT
        if "+" in lab:
            d += V2_STAR
        t["dates"] = d
    return ts


# * = filled circle, + = star, exactly as printed in the header row
V2S = "1 2*+ 3 4*+ 5 6*+ 7-1 7-2* 8 9 10*+ 11 12*+ 13 14 15 16 17*+ 18 19 20 21 22*+ 23 24 25 26*+ 27-1 27-2* 28*+ 29 30".split()
V2N = "1 2 3*+ 4* 5 6*+ 7 8 9 10 11 12 13*+ 14 15*+ 16 17 18 19*+ 20-1 20-2* 21*+ 22 23*+ 24 25 26 27-1 27-2*+ 28 29*+".split()

lines = []


def line(id, name, color, dates, phone, routes, kind="free", **kw):
    lines.append({"id": id, "name": name, "color": color, "dates": [dates], "phone": phone, "kind": kind,
                  "routes": [{"id": id + "-" + str(i), "dir": d, "trips": t} for i, (d, t) in enumerate(routes)], **kw})


VALLEY = dict(kind="valley", fare=1000, child=500)
line("V2", "Valley Shuttle, Cortina – Goryu", "#0b6e78", D("2026-12-14", "2027-03-26"), "0261-72-3155",
     [("Cortina to Goryu", v2("V2S", V2S)), ("Goryu to Cortina", v2("V2N", V2N))], **VALLEY)
line("V1", "Valley Shuttle, Happo – Jigatake", "#0b6e78", D("2026-12-26", "2027-03-14"), "0261-72-3155",
     [("Happo to Jigatake", trips("V1S")), ("Jigatake to Happo", trips("V1N"))], **VALLEY)
line("KN", "Konayuki Night Bus", "#7a5a1e", D("2026-12-19", "2027-02-21"), "0261-85-4150",
     [("Happo to Otari", trips("KN")[:3]), ("Otari to Happo", trips("KN")[3:])], kind="night", fare=500, child=250)
line("HAS", "Après-ski Shuttle", "#b5502f", D("2026-12-18", "2027-02-28"), "0261-75-7898",
     [], kind="night", fare=500, child=500,
     frequency={"stops": [stop("Hakuba Happo Bus Terminal"), stop("Echoland (SPICY)")], "from": 960, "to": 1380, "every": 10})

H = D("2026-12-19", "2027-03-28")
line("H1", "Happo-One Loop (clockwise)", "#1f4fa3", H, "0261-72-7872", [("Loop via Gondola, then Sakka", trips("H1"))])
line("H2", "Happo-One Loop (counterclockwise)", "#1f4fa3", H, "0261-72-7872", [("Loop via Sakka, then Gondola", trips("H2"))])
line("H3", "Happo-One from Misorano", "#1f4fa3", H, "0261-72-7872",
     [("Misorano to Sakka", trips("H3", group=0)), ("Sakka to Misorano", trips("H3", group=1))])
T = D("2026-12-18", "2027-03-28")
for i, nm, a, b, ph in (("T1", "Tsugaike from Misorano", "Misorano to Tsugaike", "Tsugaike to Misorano", "0261-72-3280"),
                    ("T2", "Tsugaike from Happo Gondola", "Gondola to Tsugaike", "Tsugaike to Gondola", "0261-72-3280"),
                    ("T3", "Tsugaike from Sakka", "Sakka to Tsugaike", "Tsugaike to Sakka", "050-1809-2606")):
    line(i, nm, "#0f7fb8", T, ph, [(a, trips(i, group=0)), (b, trips(i, group=1))])
JAN = "Stops here from mid-January"
line("I1", "Iwatake from Sakka", "#55606e", T, "0261-72-3280", [("Sakka to Iwatake", trips("I1", group=0)), ("Iwatake to Sakka", trips("I1", group=1))])
line("I2", "Iwatake from Happo", "#55606e", T, "0261-72-2474", [("Happo to Iwatake", trips("I2", group=0)), ("Iwatake to Happo", trips("I2", group=1))])
rk = {"rakuten-stay-villa-hakuba": JAN}
line("I3", "Iwatake village loop", "#55606e", T, "0261-72-2474",
     [("Village to Iwatake", trips("I3", group=0, notes=rk)), ("Iwatake to village", trips("I3", group=1, notes=rk))])
IW = "Iwatake travellers only"
for i, nm, a, b in (("E1", "Iwatake & Happo from Echoland", "Echoland to Iwatake", "Iwatake to Echoland"),
                    ("E2", "Iwatake & Happo from Misorano", "Misorano to Iwatake", "Iwatake to Misorano"),
                    ("E3", "Iwatake & Happo from Warabidaira", "Warabidaira to Iwatake", "Iwatake to Warabidaira"),
                    ("E4", "Happo Gondola & Iwatake", "Morning loop", "Afternoon loop")):
    nt = {"courtyard-by-marriott": IW, "hotel-oak-forest": IW} if i == "E2" else None
    line(i, nm, "#2b7f95", T, "0261-72-3280", [(a, trips(i, group=0, notes=nt)), (b, trips(i, group=1, notes=nt))])
line("N1", "Norikura from Echoland", "#8a4b2a", D("2026-12-26", "2027-02-28"), "0261-82-2821",
     list(zip(("Echoland to Norikura", "Norikura to Echoland"), start_only("N1"))), startOnly=True)
F = D("2026-12-19", "2027-03-31")
for i, nm in (("F1", "Misorano"), ("F2", "Misorano & Echoland"), ("F3", "Happo-guchi & Echoland"), ("F4", "Happo"),
              ("F5", "Wadano"), ("F6", "Warabidaira & Wadano")):
    a, b = start_only(i)
    line(i, "Hakuba47 from " + nm, "#c8433f", F, "0261-75-3533", [("To Hakuba47", a), ("From Hakuba47", b)], startOnly=True)
for i, nm in (("G1", "Warabidaira"), ("G2", "Misorano & Echoland"), ("G3", "Happo & Wadano"), ("G4", "Wadano & Happo"),
              ("G5", "Happo & Echoland"), ("G6", "Misorano & Echoland"), ("G7", "Goryu area"), ("G8", "Wadano & Echoland"),
              ("G9", "Omachi Onsenkyo")):
    a, b = start_only(i)
    line(i, "Goryu from " + nm, "#b3256a", F, "0261-75-2101", [("To Goryu", a), ("From Goryu", b)], startOnly=True)
line("L1", "Hakuba47 & Goryu Shuttle", "#d0342c", F, "0261-75-3533",
     [("Goryu to Hakuba47", trips("L1N")), ("Hakuba47 to Goryu", trips("L1S"))])
R_ = D("2026-12-24", "2027-03-22")
line("R1", "Sanosaka & Kashimayari from Misorano", "#3c8a3a", R_, "0261-75-2452", [("To Kashimayari", trips("R1", group=0)), ("From Kashimayari", trips("R1", group=1))])
line("R2", "Sanosaka & Kashimayari from Warabidaira", "#3c8a3a", R_, "0261-75-2452", [("To Kashimayari", trips("R2", group=0)), ("From Kashimayari", trips("R2", group=1))])
line("O1", "Jigatake & Kashimayari from Omachi", "#6f7d12", D("2026-12-24", "2027-03-22"), "0261-23-1231",
     [("Omachi to Kashimayari", trips("O1A")), ("Kashimayari to Omachi", trips("O1B"))])
G["GO"]["rows"] = [r for r in G["GO"]["rows"] if "-GO" not in r[0]]
line("GO", "Omachi-Hakuba Gurutto Bus", "#6b7a3a", D("2026-12-26", "2027-02-21"), "0261-22-0190",
     [("Omachi to Hakuba", trips("GO", group=0)), ("Hakuba to Omachi", trips("GO", group=1))])

# Short walks between neighbouring stops, in minutes. Estimates, rounded up.
WALKS = [["happo-nakiyama", "happo-gondola", 6], ["echoland-spicy", "echoland-main-street", 5],
         ["tsugaike-gondola", "kanenonaruoka", 8], ["happo-bus-terminal", "mount", 4]]
for a, b, _ in WALKS:
    assert a in stops and b in stops, (a, b)

# Areas that can be picked like a stop: any stop in the list will do.
AREAS = [
 ("happo", "Happo area", "八方エリア", "happo-bus-terminal mount happo-nakiyama happo-gondola happo-kokusai happo-no-3-parking happo-no-3-parking-b the-happo lion-cafe panorama-hotel"),
 ("wadano", "Wadano area", "和田野エリア", "hakuba-tokyu-hotel hakuba-mominoki-hotel wadano-gateway hotel-ogiya double-black-hotel gakuto-villas spicy-rentals-wadano la-neige"),
 ("echoland", "Echoland area", "エコーランドエリア", "echoland-spicy echoland-main-street la-vigne-hakuba-north-parking hotel-la-vigne-hakuba meteor hakuba-inn-bloom-parking alpine-chalets-hakuba snowlines-lodge"),
 ("misorano", "Misorano area", "みそら野エリア", "misorano-rotary ryusei-kaen-misorano-entrance seven-eleven skala-inn courtyard-by-marriott hotel-oak-forest"),
 ("tsugaike", "Tsugaike area", "栂池エリア", "tsugaike-gondola kanenonaruoka tsugaike-entrance-uchikawa-sports"),
 ("iwatake", "Iwatake area", "岩岳エリア", "iwatake kirikubo-entrance shinden-kouminkan the-gakusui suisha-goya high-village-hakuba"),
 ("goryu", "Goryu area", "五竜エリア", "goryu-escal-plaza goryu-iimori goryu-hon-dorinishi goryu-no-7-parking hakuba-goryu-bus-stop hakuba-forest-entrance pals-inn-raicho rantanrirun bosco cook hotel-st-malte mont-blanc-hakuba nonnel"),
 ("cortina-norikura", "Cortina & Norikura area", "コルチナ・乗鞍エリア", "cortina satomi norikura"),
 ("kashimayari", "Kashimayari area", "鹿島槍エリア", "kashimayari-nakatsuna-slope kashimayari-central-slope"),
 ("omachi-onsenkyo", "Omachi Onsenkyo area", "大町温泉郷エリア", "omachi-onsenkyo-tateyama-prince omachi-onsenkyo-old-sake-museum omachi-onsenkyo-entrance-cafe-hinoki omachi-onsenkyo-entrance-kurobeji alpine-route-hotel-kanouya kurobe-view-hotel kurobe-kanko-hotel ryokusuitei-keisui yakushinoyu kai-alps-hotel"),
]
areas = [{"id": "area:" + i, "en": en, "ja": ja, "stops": m.split()} for i, en, ja, m in AREAS]
for a in areas:
    assert all(s in stops for s in a["stops"]), a

# Temporary changes announced by the operators. Season times above stay as printed.
# "to": None means until further notice. "skip" removes a stop, "swap" replaces one stop with another.
# R1, R2 and O1 start dates also follow the Hakuba Valley notice of 23 December, not the PDF.
NOTICES = [
 {"lines": ["H3"], "from": "2026-12-23", "to": None, "skip": "happo-sakka", "url": "https://www.happo-one.jp/news/39887/",
  "text": "As of 23 Dec, H3 is reported not to stop at Sakka because of low snow. Happo-One says it stops at Happo Gondola. No times are published for that stop."},
 {"lines": ["E1", "E2", "E3"], "from": "2026-12-18", "to": "2026-12-25", "swap": ["happo-nakiyama", "happo-gondola"], "url": "https://www.happo-one.jp/news/40138/",
  "text": "Until 25 Dec, this bus stops at Happo Gondola instead of Happo Nakiyama. The time shown there is approximate."},
 {"lines": ["N1"], "from": "2026-12-23", "to": "2026-12-31", "url": "https://www.hakubavalley.com/info_en/7648/",
  "text": "N1 is planned to start on 26 Dec, but the start may be delayed."},
]

used = sum(1 for l in lines for r in l["routes"] for t in r["trips"] for c in t["calls"] if c[1] is not None)
grid = sum(c.count(":") for g in G.values() for _, r in g["rows"] for c in r)
assert used == grid, ("times lost", used, grid)
json.dump({"season": "2026-27", "checked": "2026-12-23",
           "source": "https://www.hakubavalley.com/en/access_en/shuttlebus_en/",
           "pdf": "https://www.hakubavalley.com/cms/wp-content/themes/hv_themes/common/pdf/shuttlebus-guide/26-27_timetable.pdf",
           "stops": sorted(stops.values(), key=lambda s: s["en"].lower()), "walks": WALKS, "areas": areas, "notices": NOTICES, "lines": lines},
          open(sys.argv[3], "w"), ensure_ascii=False, separators=(",", ":"))
print(len(stops), "stops", len(lines), "lines", used, "times, all accounted for")
