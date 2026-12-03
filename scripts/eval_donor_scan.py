#!/usr/bin/env python3
"""Reads the 26 Donor Count Sheet test photos from Donor Scan on a running Snap It and scores them by crop.md.

The photos live in the front-end repo (apps/donortally-ui/tally-variants). Point TALLY_SET at that folder.
The server needs SEED_OPEN=1. On Railway also pass the service's current deployment id.

  python3 scripts/eval_donor_scan.py read  RUN MODEL EFFORT [--deploy ID] [--base URL] [--only V01,V02] [--max N]
        reads photos (4 at once, one retry), saves raw answers to raw/RUN/<id>.json, then prints the score
  python3 scripts/eval_donor_scan.py score RUN [RUN ...]          score saved runs (per run summary, by difficulty, by photo)
  python3 scripts/eval_donor_scan.py compare RUN [RUN ...]        repeats between runs, and silent misses a second read catches
  python3 scripts/eval_donor_scan.py cells RUN                    every wrong cell with the AI's work text

Scoring (crop.md): per hour exact match, blank must match blank and 0 must match 0; mean abs error over hours where both are
numbers; total exact (blank counts as nothing); date month/day strict, year 2026 or none, null when the sheet has no date.
Silent miss = wrong value with sure true. Flagged = sure false or v null.
"""
import json, os, re, sys, time, urllib.request, urllib.parse, urllib.error
from concurrent.futures import ThreadPoolExecutor

HERE = os.path.dirname(os.path.abspath(__file__))
SET = os.path.join(os.environ.get("TALLY_SET", os.path.join(HERE, "..", "..", "front-end", "apps", "donortally-ui", "tally-variants")), "")
MAN = json.load(open(SET + "manifest.json"))
VARS = {v["id"]: v for v in MAN["variants"]}
HOURS = MAN["hour_keys"]
BASE = os.environ.get("SNAPIT_URL", "http://localhost:3000")
DEPLOY = os.environ.get("DEPLOY_ID", "local")
OUT = os.environ.get("EVAL_OUT", "/tmp/snapit-eval")   # raw answers are kept here, one folder per run
ORDER = ["easy (baseline)", "medium", "hard", "very hard"]

def hkey(s): return re.sub(r"\s+", "", str(s or "")).upper()

# ---------------- reading ----------------
def post(url, body, deploy):
    req = urllib.request.Request(url, data=body, method="POST", headers={"content-type": "image/jpeg", "x-deploy-id": deploy})
    try:
        with urllib.request.urlopen(req, timeout=180) as r: return r.status, json.loads(r.read() or b"{}")
    except urllib.error.HTTPError as e:
        try: return e.code, json.loads(e.read() or b"{}")
        except Exception: return e.code, {}
    except Exception as e:
        return 0, {"error": repr(e)}

def read_run(run, model, effort, deploy=DEPLOY, base=BASE, only=None, maxn=None):
    d = os.path.join(OUT, run); os.makedirs(d, exist_ok=True)
    ids = [i for i in VARS if not only or i in only]
    todo = [i for i in ids if not os.path.exists(os.path.join(d, i + ".json")) or json.load(open(os.path.join(d, i + ".json")))["status"] != 200]
    if maxn is not None: todo = todo[:maxn]
    q = urllib.parse.urlencode({"location": "Marion", "dry": "1", "model": model, "effort": effort})
    url = base + "/api/read?" + q
    log = open(os.path.join(HERE, "requests.log"), "a")
    def one(i):
        body = open(SET + VARS[i]["photo_file"], "rb").read()
        for attempt in (1, 2):
            t = time.time(); st, js = post(url, body, deploy); el = time.time() - t
            log.write(f"{time.strftime('%H:%M:%S')} {run} {i} attempt {attempt} status {st} {el:.1f}s\n"); log.flush()
            if st == 200 and js.get("dry") is not True:
                print("STOP: answer has no dry:true. The test switch is off.", i, str(js)[:200]); os._exit(3)
            if st == 200: break
        json.dump({"id": i, "status": st, "attempts": attempt, "client_s": el, "model": model, "effort": effort, "answer": js}, open(os.path.join(d, i + ".json"), "w"))
        return i, st, attempt
    with ThreadPoolExecutor(4) as pool:
        for i, st, a in pool.map(one, todo): print(i, st, "attempts", a, flush=True)

# ---------------- scoring ----------------
def num(v):
    try: return int(str(v).strip())
    except Exception: return None

def hour_cells(answer):
    """label -> (v, sure) from the answer rows. First column holds the hour label, the tally is the other column."""
    out = {}
    for r in answer.get("rows", []):
        keys = list(r)
        if not keys: continue
        lab = hkey(r[keys[0]]["v"])
        tally = r.get("donors") or (r[keys[1]] if len(keys) > 1 else {"v": None, "sure": False})
        out[lab] = (tally.get("v"), bool(tally.get("sure")))
    return out

def exact(truth, v):
    if truth is None: return v == ""            # blank must match blank
    return v is not None and v != "" and num(v) == truth   # 0 must match "0"

def date_ok(true_date, got):
    if true_date is None: return got in (None, "")
    if not got: return False
    m = re.match(r"^(\d{4})?-?(\d{2})-(\d{2})$", got) or re.match(r"^(\d{4})-(\d{2})-(\d{2})$", got)
    if not m: return False
    y, mo, da = m.groups()
    t = true_date.split("-")
    return mo == t[1] and da == t[2] and (y in (None, "2026"))

def score_photo(vid, raw):
    v = VARS[vid]; a = raw["answer"]
    if raw["status"] != 200: return None
    cells = hour_cells(a)
    rows = a.get("rows", [])
    if not all(h in cells for h in HOURS) and len(rows) == len(HOURS):   # labels as printed, like "8:00" twice: go by place
        cells = {}
        for h, r in zip(HOURS, rows):
            keys = list(r); t = r.get("donors") or (r[keys[1]] if len(keys) > 1 else {"v": None, "sure": False})
            cells[h] = (t.get("v"), bool(t.get("sure")))
    res = {"id": vid, "diff": v["difficulty"], "hours": {}, "date_ok": date_ok(v["true_date"], a.get("date")), "date": a.get("date"), "ms": a.get("ms"), "client_s": raw.get("client_s")}
    tot = 0; abs_err = []
    for h in HOURS:
        truth = v["hours"].get(h)
        got, sure = cells.get(h, (None, False))
        ok = exact(truth, got); flagged = (not sure) or got is None
        res["hours"][h] = {"truth": truth, "got": got, "ok": ok, "flagged": flagged}
        n = num(got)
        if n is not None: tot += n
        if truth is not None and n is not None: abs_err.append(abs(n - truth))
    res["total_ok"] = tot == v["total"]; res["total"] = tot
    res["abs_err"] = abs_err
    res["work"] = a.get("work", [])
    return res

def load_run(run):
    d = os.path.join(OUT, run); out = {}; failed = []
    for vid in VARS:
        p = os.path.join(d, vid + ".json")
        if not os.path.exists(p): continue
        raw = json.load(open(p)); s = score_photo(vid, raw)
        if s is None: failed.append(vid)
        else: out[vid] = s
    return out, failed

def summarize(run, S, failed):
    hs = [(s, h, c) for s in S.values() for h, c in s["hours"].items()]
    n = len(hs); right = sum(c["ok"] for _, _, c in hs)
    silent = sum((not c["ok"]) and not c["flagged"] for _, _, c in hs)
    flagged_wrong = sum((not c["ok"]) and c["flagged"] for _, _, c in hs)
    flagged_right = sum(c["ok"] and c["flagged"] for _, _, c in hs)
    errs = [e for s in S.values() for e in s["abs_err"]]
    secs = sorted((s["ms"] or 0) / 1000 for s in S.values())
    med = secs[len(secs) // 2] if secs else 0
    r = dict(run=run, photos=len(S), failed=failed, hours_right=right, hours=n, silent=silent, flagged_wrong=flagged_wrong, flagged_right=flagged_right,
             dates=sum(s["date_ok"] for s in S.values()), totals=sum(s["total_ok"] for s in S.values()), perfect=sum(all(c["ok"] for c in s["hours"].values()) and s["total_ok"] for s in S.values()),
             mae=(sum(errs) / len(errs) if errs else 0), median_s=med, max_s=max(secs) if secs else 0)
    return r

def show_summary(r):
    allh = 13 * (r['photos'] + len(r['failed']))
    print(f"{r['run']}: hours right {r['hours_right']}/{r['hours']} scored ({100*r['hours_right']/max(1,r['hours']):.1f}%), {r['hours_right']}/{allh} if a failed photo counts as 13 misses ({100*r['hours_right']/max(1,allh):.1f}%) | silent misses (wrong, sure) {r['silent']} | wrong flagged {r['flagged_wrong']} | right flagged {r['flagged_right']} | "
          f"dates {r['dates']}/{r['photos']} | totals exact {r['totals']}/{r['photos']} | sheets perfect {r['perfect']}/{r['photos']} | MAE {r['mae']:.2f} | median {r['median_s']:.1f}s slowest {r['max_s']:.1f}s | failed {r['failed']}")

def by_diff(S):
    for d in ORDER:
        ss = [s for s in S.values() if s["diff"] == d]
        if not ss: continue
        r = sum(c["ok"] for s in ss for c in s["hours"].values()); n = 13 * len(ss)
        print(f"   {d:16} {r}/{n} ({100*r/n:.0f}%)  sheets {len(ss)}  perfect {sum(all(c['ok'] for c in s['hours'].values()) and s['total_ok'] for s in ss)}")

def by_photo(S):
    for vid, s in S.items():
        bad = [h for h, c in s["hours"].items() if not c["ok"]]
        sil = [h for h in bad if not s["hours"][h]["flagged"]]
        print(f"   {vid} {s['diff'][:6]:6} right {13-len(bad):2}/13 silent {len(sil)} date {'ok' if s['date_ok'] else 'NO '+str(s['date'])} total {'ok' if s['total_ok'] else 'NO'}  factors: {'; '.join(VARS[vid]['factors'])[:90]}")

def cells(run):
    S, _ = load_run(run)
    for vid, s in S.items():
        for i, h in enumerate(HOURS):
            c = s["hours"][h]
            if not c["ok"]:
                w = s["work"][i] if i < len(s["work"]) else ""
                print(f"{vid} {h:5} truth {c['truth']} got {c['got']!r} {'FLAGGED' if c['flagged'] else 'SILENT'} | work: {w}")

def compare(runs):
    L = {r: load_run(r)[0] for r in runs}
    for i, a in enumerate(runs):
        for b in runs[i + 1:]:
            both = [(L[a][v]["hours"][h], L[b][v]["hours"][h]) for v in L[a] if v in L[b] for h in HOURS]
            wa = [(x, y) for x, y in both if not x["ok"]]; wb = [(x, y) for x, y in both if not y["ok"]]
            same = sum(1 for x, y in wa if not y["ok"] and x["got"] == y["got"])
            both_wrong = sum(1 for x, y in both if not x["ok"] and not y["ok"])
            sil_a = [(x, y) for x, y in both if not x["ok"] and not x["flagged"]]
            caught_a = sum(1 for x, y in sil_a if x["got"] != y["got"])
            sil_b = [(y, x) for x, y in both if not y["ok"] and not y["flagged"]]
            caught_b = sum(1 for y, x in sil_b if x["got"] != y["got"])
            disagree = sum(1 for x, y in both if x["got"] != y["got"])
            print(f"{a} vs {b}: cells {len(both)} | wrong in {a} {len(wa)}, in {b} {len(wb)} | wrong in both {both_wrong} (same wrong value {same}) | cells that differ {disagree}")
            print(f"   silent misses in {a}: {len(sil_a)}, a read by {b} disagrees on {caught_a}; silent misses in {b}: {len(sil_b)}, a read by {a} disagrees on {caught_b}")
    if len(runs) >= 2:   # a flag by either read or a disagreement between any two
        vids = set.intersection(*[set(L[r]) for r in runs])
        tot = caught = 0
        for r in runs:
            for v in vids:
                for h in HOURS:
                    c = L[r][v]["hours"][h]
                    if not c["ok"] and not c["flagged"]:
                        tot += 1
                        caught += any(L[o][v]["hours"][h]["got"] != c["got"] for o in runs if o != r)
        print(f"all of {runs}: silent misses {tot}, caught by a disagreement with at least one other run {caught}")

if __name__ == "__main__":
    a = sys.argv[1:]
    if not a: print(__doc__); sys.exit()
    mode = a[0]
    if mode == "read":
        opts = {"--deploy": DEPLOY, "--base": BASE, "--only": None, "--max": None}
        pos = []; i = 1
        while i < len(a):
            if a[i] in opts: opts[a[i]] = a[i + 1]; i += 2
            else: pos.append(a[i]); i += 1
        run, model, effort = pos
        read_run(run, model, effort, opts["--deploy"], opts["--base"], set(opts["--only"].split(",")) if opts["--only"] else None, int(opts["--max"]) if opts["--max"] else None)
        S, f = load_run(run); show_summary(summarize(run, S, f))
    elif mode == "score":
        for run in a[1:]:
            S, f = load_run(run); show_summary(summarize(run, S, f)); by_diff(S); by_photo(S)
    elif mode == "compare": compare(a[1:])
    elif mode == "cells": cells(a[1])
