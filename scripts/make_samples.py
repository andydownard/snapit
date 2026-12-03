#!/usr/bin/env python3
"""Generate fake phone photos of filled-in Goodwill paper sheets, plus answers.json.
Only Pillow + numpy. Deterministic (fixed seeds). Run: python3 make_samples.py"""
import json, math, os, random
import numpy as np
from PIL import Image, ImageDraw, ImageFont, ImageFilter

HERE = os.path.dirname(os.path.abspath(__file__))
FONTS = os.path.join(HERE, "fonts")
OUT = os.path.join(os.path.dirname(HERE), "samples")
os.makedirs(OUT, exist_ok=True)
SANS = "/usr/share/fonts/truetype/liberation/LiberationSans-Regular.ttf"
SANSB = "/usr/share/fonts/truetype/liberation/LiberationSans-Bold.ttf"
HW = {"caveat": ("Caveat.ttf", 58), "patrick": ("PatrickHand.ttf", 48), "gloria": ("Gloria.ttf", 35)}
W, H = 1700, 2200
BLUE, BLACK = (22, 32, 120), (28, 28, 34)
_fc = {}
def font(path, size):
    k = (path, size)
    if k not in _fc: _fc[k] = ImageFont.truetype(path, size)
    return _fc[k]

# ---------- handwriting ----------
class Pen:
    def __init__(self, ink, fontkey, rnd):
        self.ink, self.rnd = ink, rnd
        self.path = os.path.join(FONTS, HW[fontkey][0]); self.size = HW[fontkey][1]
    def text(self, x, y, s, align="l", scale=1.0, maxw=None):
        """Handwrite s; (x,y)= left/center point, y is vertical middle."""
        r = self.rnd; words = s.split(" ")
        parts = []
        for w in words:
            sz = int(self.size * scale * r.uniform(0.94, 1.06))
            f = font(self.path, sz)
            parts.append((w, f, r.uniform(-2.5, 2.5), r.uniform(-3, 3), int(f.getlength(w))))
        gap = int(self.size * 0.3)
        total = sum(p[4] for p in parts) + gap * (len(parts) - 1)
        if maxw and total > maxw:
            return self.text(x, y, s, align, scale * maxw / total * 0.97)
        cx = x if align == "l" else x - total / 2
        for w, f, rot, dy, wl in parts:
            asc, desc = f.getmetrics(); mw, mh = wl + 40, asc + desc + 40
            m = Image.new("L", (mw, mh), 0)
            ImageDraw.Draw(m).text((20, mh // 2), w, font=f, fill=255, anchor="lm")
            m = m.rotate(rot, resample=Image.BICUBIC, expand=True)
            a = r.randint(200, 255)
            m = m.point(lambda v: v * a // 255)
            col = tuple(min(255, max(0, c + r.randint(-6, 6))) for c in self.ink)
            lay = Image.new("RGBA", m.size, col + (0,)); lay.putalpha(m)
            self.layer.alpha_composite(lay, (int(cx + wl / 2 - m.width / 2), int(y + dy - m.height / 2)))
            cx += wl + gap
    def line(self, pts, width, alpha=None):
        a = alpha if alpha is not None else self.rnd.randint(185, 255)
        d = ImageDraw.Draw(self.layer); col = self.ink + (a,)
        d.line(pts, fill=col, width=width, joint="curve")
        if width >= 3:
            for p in (pts[0], pts[-1]):
                d.ellipse([p[0]-width/2, p[1]-width/2, p[0]+width/2, p[1]+width/2], fill=col)
    def mark(self, style, cx, cy, bw, bh):
        r = self.rnd; w = r.choice([3, 4, 4, 5]); cx += r.uniform(-2.5, 2.5); cy += r.uniform(-3, 3)
        def rot(px, py, deg):
            t = math.radians(deg); return (cx + px*math.cos(t) - py*math.sin(t), cy + px*math.sin(t) + py*math.cos(t))
        if style == "slash":
            L = bh * r.uniform(0.34, 0.46); ang = r.uniform(-9, 9) + 22
            p0 = rot(-L*0.5, L, ang-22+0); p0 = rot(-bw*0.22, L, r.uniform(-6, 6))
            p1 = rot(bw*0.22, -L, r.uniform(-6, 6)); mid = rot(r.uniform(-2, 2), r.uniform(-3, 3), 0)
            self.line([p0, ((p0[0]+p1[0])/2+r.uniform(-2, 2), (p0[1]+p1[1])/2), p1], w)
        elif style == "x":
            L = bh * r.uniform(0.26, 0.34); k = bw * r.uniform(0.28, 0.36)
            self.line([(cx-k+r.uniform(-2, 2), cy-L+r.uniform(-2, 2)), (cx+k+r.uniform(-2, 2), cy+L+r.uniform(-2, 2))], w)
            self.line([(cx+k+r.uniform(-2, 2), cy-L+r.uniform(-2, 2)), (cx-k+r.uniform(-2, 2), cy+L+r.uniform(-2, 2))], w)
        elif style == "fill":
            mx, my = bw*0.5-4, bh*0.5-5
            poly = [(cx-mx+r.uniform(-2, 2), cy-my+r.uniform(-2, 2)), (cx+mx+r.uniform(-2, 2), cy-my+r.uniform(-2, 2)),
                    (cx+mx+r.uniform(-2, 2), cy+my+r.uniform(-2, 2)), (cx-mx+r.uniform(-2, 2), cy+my+r.uniform(-2, 2))]
            ImageDraw.Draw(self.layer).polygon(poly, fill=self.ink + (r.randint(215, 255),))
            for _ in range(2):
                self.line([(cx-mx-1, cy+r.uniform(-my, my)), (cx+mx+1, cy+r.uniform(-my, my))], 3, 230)
        elif style == "check":
            s = r.uniform(0.9, 1.15)
            pts = [(cx-11*s, cy+r.uniform(-1, 3)), (cx-4*s+r.uniform(-1, 1), cy+13*s), (cx+12*s, cy-15*s)]
            self.line([(p[0]+r.uniform(-1, 1), p[1]) for p in pts], w)

# ---------- printed helpers ----------
def printed_title(d, title, sub=None):
    f = font(SANSB, 70); d.text((W/2, 105), title, font=f, fill=(25, 25, 25), anchor="mm")
    if sub: d.text((W/2, 170), sub, font=font(SANS, 26), fill=(90, 90, 90), anchor="mm")
def labeled_line(d, x0, x1, y, label):
    f = font(SANSB, 34); d.text((x0, y), label, font=f, fill=(25, 25, 25), anchor="ls")
    lx = x0 + f.getlength(label) + 10
    d.line([lx, y+6, x1, y+6], fill=(50, 50, 50), width=2)
    return lx
def header_fields(d, pen, y, fields):
    """fields: list of (x0,x1,label,value)"""
    for x0, x1, label, val in fields:
        lx = labeled_line(d, x0, x1, y, label)
        pen.text(lx + 12, y - 12, val, maxw=x1 - lx - 20)
def grid(d, xs, ys, hdr_h=None, hdr_fill=(228, 228, 224)):
    if hdr_h: d.rectangle([xs[0], ys[0], xs[-1], ys[0]+hdr_h], fill=hdr_fill)
    for y in ys: d.line([xs[0], y, xs[-1], y], fill=(50, 50, 50), width=2)
    for x in xs: d.line([x, ys[0], x, ys[-1]], fill=(50, 50, 50), width=2)
def fmt_date(r, y, m, dd):
    return r.choice(["%d/%d/%02d", "%d-%d-%02d"]) % (m, dd, y % 100)
def new_page():
    page = Image.new("RGB", (W, H), (255, 255, 255)); return page, ImageDraw.Draw(page)

# ---------- sheets ----------
def donor_sheet(spec):
    r = random.Random(spec["seed"]); pen = Pen(spec["ink"], spec["font"], r)
    page, d = new_page(); pen.layer = Image.new("RGBA", (W, H), (0, 0, 0, 0))
    printed_title(d, "DONOR COUNT SHEET", "One mark per donor, one mark per box, fill boxes from the left")
    y0, m0, dd0 = spec["date"]
    header_fields(d, pen, 250, [(90, 560, "Store:", "Marion"), (620, 1060, "Date:", fmt_date(r, y0, m0, dd0)), (1110, 1620, "Attendant:", spec["attendant"])])
    hours = ["8 AM", "9 AM", "10 AM", "11 AM", "12 PM", "1 PM", "2 PM", "3 PM", "4 PM", "5 PM", "6 PM", "7 PM", "8 PM"]
    base = [4, 10, 15, 19, 26, 27, 26, 22, 17, 12, 8, 6, 3]
    counts = [max(0, min(30, int(b * r.uniform(0.75, 1.2) + r.uniform(-1.5, 1.5)))) for b in base]
    if spec["empty8"]: counts[-1] = 0
    top, rh, bx0, bw, bh = 330, 138, 215, 40, 56
    for i, hlabel in enumerate(hours):
        rt = top + i * rh; by = rt + 26
        d.text((150, by + bh/2), hlabel, font=font(SANSB, 38), fill=(25, 25, 25), anchor="rm")
        for k in range(35):
            x = bx0 + k * bw
            d.rectangle([x, by, x+bw, by+bh], outline=(40, 40, 40), width=3 if k % 5 == 0 else 2)
            d.text((x+bw/2, by+bh+14), str(k+1), font=font(SANS, 15), fill=(110, 110, 110), anchor="mm")
        d.line([bx0 + 35*bw, by, bx0 + 35*bw, by+bh], fill=(40, 40, 40), width=3)
        d.line([60, rt+rh-8, W-60, rt+rh-8], fill=(190, 190, 190), width=1)
        for k in range(counts[i]):
            pen.mark(spec["mark"], bx0 + k*bw + bw/2, by + bh/2, bw, bh)
    iso = "%04d-%02d-%02d" % (y0, m0, dd0)
    rows = [[h, c] for h, c in zip(hours, counts)]
    ans = dict(file=spec["file"], kind="donor-tally", sample=spec["sample"], title="Donor Count Sheet", location="Marion", date=iso,
               header={"Store": "Marion", "Attendant": spec["attendant"]}, columns=["Hour", "Donors"], rows=rows, total=sum(counts))
    return page, pen.layer, ans

def bale_sheet(spec):
    r = random.Random(spec["seed"]); pen = Pen(spec["ink"], spec["font"], r)
    page, d = new_page(); pen.layer = Image.new("RGBA", (W, H), (0, 0, 0, 0))
    printed_title(d, "SALVAGE BALE LOG")
    y0, m0, dd0 = spec["date"]; door = r.randint(1, 4)
    header_fields(d, pen, 250, [(90, 540, "Date:", fmt_date(r, y0, m0, dd0)), (590, 1030, "Dock door:", str(door)), (1080, 1620, "Buyer:", spec["buyer"])])
    n = r.randint(15, 18); nrows = 22
    xs = [80, 330, 830, 1330, 1640]; top = 330; hh = 80; rh = 74
    ys = [top, top + hh] + [top + hh + rh * (i + 1) for i in range(nrows)]
    grid(d, xs, ys, hdr_h=hh)
    for j, h in enumerate(["Bale #", "Weight (lb)", "Type", "Initials"]):
        d.text(((xs[j]+xs[j+1])/2, top+hh/2), h, font=font(SANSB, 36), fill=(25, 25, 25), anchor="mm")
    rows = []; tot = 0
    for i in range(n):
        wt = r.randint(900, 1650); ty = r.choice(["Clothing", "Shoes", "Mixed", "Linens"]); ini = "".join(r.choice("ABCDEGHJKLMNPRSTW") for _ in range(2))
        yc = (ys[i+1] + ys[i+2]) / 2
        vals = [str(i+1), str(wt), ty, ini]
        for j, v in enumerate(vals):
            pen.text((xs[j]+xs[j+1])/2, yc, v, align="c", maxw=xs[j+1]-xs[j]-30, scale=0.95)
        rows.append([i+1, wt, ty, ini]); tot += wt
    ans = dict(file=spec["file"], kind="bale-log", sample=spec["sample"], title="Salvage Bale Log", location=None,
               date="%04d-%02d-%02d" % (y0, m0, dd0), header={"Dock door": str(door), "Buyer": spec["buyer"]},
               columns=["Bale #", "Weight (lb)", "Type", "Initials"], rows=rows, total=tot)
    return page, pen.layer, ans

def inventory_sheet(spec):
    r = random.Random(spec["seed"]); pen = Pen(spec["ink"], spec["font"], r)
    page, d = new_page(); pen.layer = Image.new("RGBA", (W, H), (0, 0, 0, 0))
    printed_title(d, "FRIDAY INVENTORY COUNT")
    y0, m0, dd0 = spec["date"]
    header_fields(d, pen, 250, [(90, 540, "Date:", fmt_date(r, y0, m0, dd0)), (590, 1060, "Warehouse:", spec["wh"]), (1110, 1620, "Counted by:", spec["by"])])
    items = ["Clothing", "Shoes", "Books", "Glass", "Wares", "Linens", "Toys", "Metal", "Electronics", "Furniture"]
    cols = ["Gaylords full", "Gaylords empty", "Blue bins", "Totes"]
    xs = [80, 440, 740, 1040, 1340, 1640]; top = 330; hh = 110; rh = 150
    ys = [top, top + hh] + [top + hh + rh * (i + 1) for i in range(10)]
    grid(d, xs, ys, hdr_h=hh)
    for j, h in enumerate(cols):
        d.text(((xs[j+1]+xs[j+2])/2, top+hh/2), h, font=font(SANSB, 32), fill=(25, 25, 25), anchor="mm")
    blanks = set(r.sample([(i, j) for i in range(10) for j in range(4)], r.choice([2, 3])))
    rows = []; tot = 0
    for i, it in enumerate(items):
        yc = (ys[i+1] + ys[i+2]) / 2
        d.text((xs[0]+20, yc), it, font=font(SANSB, 38), fill=(25, 25, 25), anchor="lm")
        row = [it]
        for j in range(4):
            if (i, j) in blanks: row.append(None); continue
            v = r.randint(0, 60); row.append(v)
            if j == 0: tot += v
            pen.text((xs[j+1]+xs[j+2])/2, yc, str(v), align="c", scale=1.15)
        rows.append(row)
    ans = dict(file=spec["file"], kind="inventory-count", sample=spec["sample"], title="Friday Inventory Count", location="Warehouse " + spec["wh"],
               date="%04d-%02d-%02d" % (y0, m0, dd0), header={"Warehouse": spec["wh"], "Counted by": spec["by"]},
               columns=["Item"] + cols, rows=rows, total=tot)
    return page, pen.layer, ans

def timesheet(spec):
    r = random.Random(spec["seed"]); pen = Pen(spec["ink"], spec["font"], r)
    page, d = new_page(); pen.layer = Image.new("RGBA", (W, H), (0, 0, 0, 0))
    printed_title(d, "WEEKLY TIMESHEET")
    y0, m0, dd0 = spec["date"]
    header_fields(d, pen, 250, [(90, 640, "Employee:", spec["emp"]), (690, 1060, "Store:", "Galion"), (1110, 1620, "Week ending:", fmt_date(r, y0, m0, dd0))])
    days = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"]; off = {"Thu", "Sun"}
    cols = ["Time in", "Lunch out", "Lunch in", "Time out", "Hours"]
    xs = [80, 300, 560, 820, 1080, 1340, 1640]; top = 330; hh = 100; rh = 220
    ys = [top, top + hh] + [top + hh + rh * (i + 1) for i in range(7)]
    grid(d, xs, ys, hdr_h=hh)
    for j, h in enumerate(cols):
        d.text(((xs[j+1]+xs[j+2])/2, top+hh/2), h, font=font(SANSB, 32), fill=(25, 25, 25), anchor="mm")
    rows = []; tot = 0.0
    def hm(mins): return "%d:%02d" % (mins // 60 if mins // 60 <= 12 else mins // 60 - 12, mins % 60)
    for i, dy in enumerate(days):
        yc = (ys[i+1] + ys[i+2]) / 2
        d.text((xs[0]+25, yc), dy, font=font(SANSB, 42), fill=(25, 25, 25), anchor="lm")
        if dy in off: rows.append([dy, None, None, None, None, None]); continue
        tin = 8*60 + r.randint(-5, 8); lo = 12*60 + r.randint(0, 30); li = lo + r.choice([30, 30, 32, 35, 45]); tout = 16*60 + r.randint(-5, 40)
        hrs = round((tout - tin - (li - lo)) / 60 * 4) / 4
        hs = ("%.2f" % hrs).rstrip("0"); hs = hs + "0" if hs.endswith(".") else hs
        vals = [hm(tin), hm(lo), hm(li), hm(tout), hs]
        for j, v in enumerate(vals):
            pen.text((xs[j+1]+xs[j+2])/2, yc, v, align="c", scale=1.1)
        rows.append([dy] + vals[:4] + [hrs]); tot += hrs
    ans = dict(file=spec["file"], kind="timesheet", sample=spec["sample"], title="Weekly Timesheet", location="Galion",
               date="%04d-%02d-%02d" % (y0, m0, dd0), header={"Employee": spec["emp"], "Store": "Galion", "Week ending": "%04d-%02d-%02d" % (y0, m0, dd0)},
               columns=["Day"] + cols, rows=rows, total=tot)
    return page, pen.layer, ans

# ---------- photo simulation ----------
def coeffs(out_q, in_q):
    A, B = [], []
    for (x, y), (u, v) in zip(out_q, in_q):
        A.append([x, y, 1, 0, 0, 0, -u*x, -u*y]); B.append(u)
        A.append([0, 0, 0, x, y, 1, -v*x, -v*y]); B.append(v)
    return np.linalg.solve(np.array(A, float), np.array(B, float)).tolist()

def make_desk(rng, fw, fh, grey):
    S = int(max(fw, fh) * 1.35)
    def lay(h, w):
        a = Image.fromarray((rng.random((h, w)) * 255).astype(np.uint8)).resize((S, S), Image.BICUBIC)
        return np.asarray(a, float) / 255
    n = 0.5 * lay(S // 5, 4) + 0.3 * lay(S // 12, 9) + 0.2 * lay(S // 2, 30)
    base = np.array((98, 100, 104) if grey else (112, 80, 54), float)
    k = 0.45 if grey else 0.9
    img = base[None, None, :] * (0.72 + k * 0.5 * n[..., None])
    img += rng.normal(0, 3, img.shape)
    im = Image.fromarray(np.clip(img, 0, 255).astype(np.uint8)).rotate(rng.uniform(-25, 25), resample=Image.BICUBIC)
    l, t = (S - fw) // 2, (S - fh) // 2
    return im.crop((l, t, l + fw, t + fh))

def photo(page, ink, seed):
    rng = np.random.default_rng(seed); r = random.Random(seed)
    # paper
    pg = np.asarray(page, float)
    pg = pg * np.array([244, 241, 231]) / 255.0
    grain = Image.fromarray((rng.random((H // 3, W // 3)) * 255).astype(np.uint8)).resize((W, H), Image.BICUBIC)
    pg *= (0.965 + 0.05 * (np.asarray(grain, float) / 255))[..., None]
    pg += rng.normal(0, 2.2, pg.shape)
    pgi = Image.fromarray(np.clip(pg, 0, 255).astype(np.uint8)).convert("RGBA")
    pgi.alpha_composite(ink)
    ImageDraw.Draw(pgi).rectangle([0, 0, W-1, H-1], outline=(205, 203, 196, 255), width=3)
    FW, FH = 1400, 1800
    ph = int(FH * r.uniform(0.84, 0.865)); pw = int(ph * W / H)
    pgi = pgi.resize((pw, ph), Image.LANCZOS)
    ang = math.radians(r.choice([-1, 1]) * r.uniform(1.0, 3.5))
    cx, cy = FW/2 + r.uniform(-12, 12), FH/2 + r.uniform(-12, 12)
    corners = [(-pw/2, -ph/2), (pw/2, -ph/2), (pw/2, ph/2), (-pw/2, ph/2)]
    quad = [(cx + x*math.cos(ang) - y*math.sin(ang), cy + x*math.sin(ang) + y*math.cos(ang)) for x, y in corners]
    kx = r.uniform(6, 22) * r.choice([-1, 1]); ky = r.uniform(-8, 8)
    quad[0] = (quad[0][0] + abs(kx), quad[0][1] + ky); quad[1] = (quad[1][0] - abs(kx) + kx*0.4, quad[1][1] - ky)
    quad[2] = (quad[2][0] + r.uniform(-6, 6), quad[2][1] + r.uniform(-8, 8)); quad[3] = (quad[3][0] + r.uniform(-6, 6), quad[3][1] + r.uniform(-8, 8))
    xs_, ys_ = [q[0] for q in quad], [q[1] for q in quad]
    assert min(xs_) > 25 and max(xs_) < FW - 25 and min(ys_) > 25 and max(ys_) < FH - 25, (min(xs_), max(xs_), min(ys_), max(ys_))
    c = coeffs(quad, [(0, 0), (pw, 0), (pw, ph), (0, ph)])
    warped = pgi.transform((FW, FH), Image.PERSPECTIVE, c, Image.BICUBIC)
    desk = make_desk(rng, FW, FH, grey=bool(seed % 2))
    # shadow
    al = warped.getchannel("A").filter(ImageFilter.GaussianBlur(16))
    sh = np.asarray(Image.new("L", (FW, FH)).__class__.frombytes if False else al, float) / 255
    sh = np.roll(np.roll(sh, 10, axis=0), 7, axis=1)
    deskf = np.asarray(desk, float) * (1 - 0.5 * sh)[..., None]
    out = Image.fromarray(np.clip(deskf, 0, 255).astype(np.uint8)).convert("RGBA")
    out.alpha_composite(warped)
    a = np.asarray(out.convert("RGB"), float)
    # lighting
    yy, xx = np.mgrid[0:FH, 0:FW]; t = r.uniform(0, 2*math.pi)
    proj = ((xx - FW/2) * math.cos(t) + (yy - FH/2) * math.sin(t)) / (FW * 0.7)
    light = 1.0 + 0.09 * proj
    corner = r.choice([(0, 0), (FW, 0), (0, FH), (FW, FH)]); R = 0.75 * math.hypot(FW, FH)
    dist = np.hypot(xx - corner[0], yy - corner[1]) / R
    light *= 1 - 0.24 * np.clip(1 - dist * 1.25, 0, 1) ** 1.6
    light *= 1 - 0.1 * (np.hypot(xx - FW/2, yy - FH/2) / (0.8 * math.hypot(FW, FH))) ** 2
    a *= light[..., None]
    im = Image.fromarray(np.clip(a, 0, 255).astype(np.uint8)).filter(ImageFilter.GaussianBlur(r.uniform(0.7, 1.0)))
    a = np.asarray(im, float); a += rng.normal(0, 2.6, a.shape[:2])[..., None] + rng.normal(0, 1.2, a.shape)
    return Image.fromarray(np.clip(a, 0, 255).astype(np.uint8))

# ---------- main ----------
SPECS = [
    (donor_sheet, dict(file="donor-tally-2026-11-28.jpg", seed=101, ink=BLUE, font="caveat", mark="slash", attendant="JR", date=(2026, 11, 28), empty8=False, sample=False)),
    (donor_sheet, dict(file="donor-tally-2026-11-29.jpg", seed=102, ink=BLACK, font="patrick", mark="x", attendant="DM", date=(2026, 11, 29), empty8=True, sample=False)),
    (donor_sheet, dict(file="donor-tally-2026-11-30.jpg", seed=103, ink=BLUE, font="gloria", mark="fill", attendant="TS", date=(2026, 11, 30), empty8=False, sample=False)),
    (donor_sheet, dict(file="donor-tally-2026-12-01.jpg", seed=104, ink=BLACK, font="caveat", mark="check", attendant="JR", date=(2026, 12, 1), empty8=True, sample=True)),
    (bale_sheet, dict(file="bale-log-2026-11-30.jpg", seed=201, ink=BLUE, font="patrick", buyer="Tri-State Textile", date=(2026, 11, 30), sample=False)),
    (bale_sheet, dict(file="bale-log-2026-12-01.jpg", seed=202, ink=BLACK, font="caveat", buyer="Ohio Valley Rags", date=(2026, 12, 1), sample=True)),
    (inventory_sheet, dict(file="inventory-count-2026-11-27.jpg", seed=301, ink=BLUE, font="gloria", wh="6", by="Marcus Webb", date=(2026, 11, 27), sample=False)),
    (inventory_sheet, dict(file="inventory-count-2026-12-04.jpg", seed=302, ink=BLACK, font="patrick", wh="10", by="Lena Ortiz", date=(2026, 12, 4), sample=True)),
    (timesheet, dict(file="timesheet-2026-11-28.jpg", seed=401, ink=BLUE, font="caveat", emp="Dana Whitfield", date=(2026, 11, 28), sample=True)),
]

def main():
    answers = []
    for fn, spec in SPECS:
        page, ink, ans = fn(spec)
        img = photo(page, ink, spec["seed"])
        q = 82
        while True:
            p = os.path.join(OUT, spec["file"]); img.save(p, "JPEG", quality=q, optimize=True)
            if os.path.getsize(p) < 440_000 or q <= 60: break
            q -= 3
        print(spec["file"], os.path.getsize(p) // 1024, "KB q", q, img.size)
        answers.append(ans)
    with open(os.path.join(OUT, "answers.json"), "w") as f:
        json.dump({"files": answers}, f, indent=1)

if __name__ == "__main__":
    main()
