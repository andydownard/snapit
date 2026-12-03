#!/usr/bin/env python3
"""Reads the test photos in samples/ on a running Snap It and compares with samples/answers.json.

  python3 scripts/eval.py eval URL [model] [effort]   read every photo without saving, print the score
  python3 scripts/eval.py seed URL                    load the sample photos and a few days of history

Both need SEED_OPEN=1 on the server. On Railway also set DEPLOY_ID to the service's current deployment id.
"""
import json, os, re, sys, urllib.request, urllib.parse
from concurrent.futures import ThreadPoolExecutor

HERE = os.path.join(os.path.dirname(os.path.abspath(__file__)), "..", "samples")
ANSWERS = json.load(open(os.path.join(HERE, "answers.json")))["files"]
HEAD = {"x-deploy-id": os.environ.get("DEPLOY_ID", "local"), "user-agent": "snapit-seed/1"}

def call(method, url, body=None, ctype=None, timeout=180):
    headers = dict(HEAD)
    if ctype: headers["content-type"] = ctype
    req = urllib.request.Request(url, data=body, method=method, headers=headers)
    try:
        with urllib.request.urlopen(req, timeout=timeout) as r: return r.status, json.loads(r.read() or b"{}")
    except urllib.error.HTTPError as e:
        return e.code, json.loads(e.read() or b"{}")

def photo(name): return open(os.path.join(HERE, name), "rb").read()
def norm(s): return re.sub(r"[^a-z0-9]", "", str(s or "").lower())

def same_value(truth, got):
    """Is the AI's value the same as the right answer?"""
    if truth is None or truth == "": return got in ("", None)
    if got in ("", None): return truth == 0          # an empty tally row and a count of 0 are the same thing
    if isinstance(truth, (int, float)):
        try: return abs(float(got) - float(truth)) < 0.005
        except ValueError: return False
    t = re.match(r"^(\d{1,2}):(\d{2})$", str(truth))
    g = re.match(r"^(\d{1,2}):(\d{2})$", str(got))
    if t and g: return int(t[2]) == int(g[2]) and (int(t[1]) - int(g[1])) % 12 == 0   # 4:31 and 16:31 match
    return norm(truth) == norm(got)

def columns_of(sheet, state):
    if isinstance(sheet, str): sheet = next(s for s in state["sheets"] if s["id"] == sheet)
    return sheet["columns"], sheet.get("rowLabels")

def score(answer, columns, rows):
    """Counts values right, wrong, and how many wrong ones the AI flagged for a check."""
    right = wrong = flagged_wrong = flagged = 0
    for i, truth_row in enumerate(answer["rows"]):
        got_row = rows[i] if i < len(rows) else {}
        for j, truth in enumerate(truth_row):
            if j >= len(columns): continue
            cell = got_row.get(columns[j]["key"], {"v": None, "sure": False})
            ok = same_value(truth, cell["v"])
            unsure = (not cell["sure"]) or cell["v"] is None
            flagged += unsure
            if ok: right += 1
            else:
                wrong += 1; flagged_wrong += unsure
    extra = max(0, len(rows) - len(answer["rows"]))
    return right, wrong, flagged_wrong, flagged, extra

def run_eval(base, model=None, effort=None):
    _, state = call("GET", base + "/api/state")
    q = {"location": "Marion", "dry": "1"}
    if model: q["model"] = model
    if effort: q["effort"] = effort
    def one(a):
        status, r = call("POST", base + "/api/read?" + urllib.parse.urlencode(q), photo(a["file"]), "image/jpeg")
        return a, status, r
    tot = [0, 0, 0, 0]; times = []
    with ThreadPoolExecutor(4) as pool:
        for a, status, r in pool.map(one, ANSWERS):
            if status != 200: print(f"{a['file']:34} FAILED {status} {r.get('error')}"); continue
            cols, _ = columns_of(r["sheet"], state)
            right, wrong, fw, flagged, extra = score(a, cols, r["rows"])
            tot[0] += right; tot[1] += wrong; tot[2] += fw; tot[3] += flagged; times.append(r["ms"] / 1000)
            print(f"{a['file']:34} right {right:3}  wrong {wrong:2} (flagged {fw})  flagged in all {flagged:2}  extra rows {extra}  {r['ms']/1000:5.1f} s  date {r.get('date')}")
    n = tot[0] + tot[1]
    if n: print(f"\n{model or 'default model'}, effort {effort or 'default'}: {tot[0]} of {n} values right ({100*tot[0]/n:.1f}%). {tot[1]} wrong, {tot[2]} of them flagged for a check. {tot[3]} flagged in all. Median {sorted(times)[len(times)//2]:.1f} s, slowest {max(times):.1f} s.")

SAMPLES = {"donor-tally": "Donor count sheet", "bale-log": "Salvage bale log", "inventory-count": "Friday inventory count"}

def run_seed(base):
    for a in ANSWERS:
        if a["kind"] not in SAMPLES: continue          # no timesheets on an open demo
        if a["sample"]:
            print("sample", a["file"], call("PUT", f"{base}/api/samples/{a['kind']}?name=" + urllib.parse.quote(SAMPLES[a["kind"]]), photo(a["file"]), "image/jpeg"))
            continue
        model = os.environ.get("EVAL_MODEL", "claude-opus-5-5")
        status, r = call("POST", base + "/api/read?location=Marion%20East&model=" + model, photo(a["file"]), "image/jpeg")
        if status != 200: print("read failed", a["file"], status, r); continue
        sheet, entry = r["sheet"], r["entry"]
        cols = sheet["columns"]
        rows = [{cols[j]["key"]: ("" if v is None else str(v)) for j, v in enumerate(tr) if j < len(cols)} for tr in a["rows"]]
        header = {f["key"]: (entry["header"].get(f["key"], {}).get("v") or "") for f in sheet["fields"]}
        body = {"name": sheet["name"], "date": a["date"], "location": "Marion East", "by": "Sample data", "header": header, "rows": rows}
        status, c = call("POST", f"{base}/api/entries/{entry['id']}/confirm", json.dumps(body).encode(), "application/json")
        print("history", a["file"], status, c.get("error") or f"sheet {c['sheet']['id']}, {c['entry']['changes']} fixed, total {c['entry']['total']}, AI {entry['ms']/1000:.1f} s")

if __name__ == "__main__":
    mode, base = sys.argv[1], sys.argv[2].rstrip("/")
    run_seed(base) if mode == "seed" else run_eval(base, *(sys.argv[3:5]))
