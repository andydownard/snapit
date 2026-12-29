// Tests for the parts of the server that turn an AI answer into trusted rows.
import { expect, test } from "bun:test";

// A fake AI. Each read gets back whatever `answer` holds. No network.
let answer: any = null;
let lastAsk: any = null; // the last request the server sent to the AI
const fake = Bun.serve({ port: 0, async fetch(req) {
  lastAsk = await req.json();
  return Response.json({ stop_reason: "tool_use", content: [{ type: "tool_use", name: "record_sheet", input: answer }] });
} });
process.env.DATA_DIR = "/tmp/snapit-test-" + Date.now();
process.env.ANTHROPIC_API_KEY = "not-a-real-key";
process.env.ANTHROPIC_URL = "http://localhost:" + fake.port;
process.env.DAILY_READS = "10000";
const { cleanValue, cleanSheet, shapeRead, mainColumn, totalOf, csvCell, handle, clientIp } = await import("../src/server.ts");

test("cleanValue keeps empty and unreadable apart", () => {
  expect(cleanValue("tally", "")).toBe("");
  expect(cleanValue("tally", null)).toBe(null);
  expect(cleanValue("tally", "14")).toBe("14");
  expect(cleanValue("number", "1,450 lb")).toBe("1450");
  expect(cleanValue("number", "about ten")).toBe(null);
  expect(cleanValue("time", "8:02")).toBe("08:02");
  expect(cleanValue("time", "25:99")).toBe(null);
  expect(cleanValue("date", "2026-12-01")).toBe("2026-12-01");
  expect(cleanValue("date", "12/1/26")).toBe(null);
  expect(cleanValue("check", "Yes")).toBe("yes");
});

const donor = { name: "Donor count sheet", hint: "", fields: [{ key: "store", label: "Store", type: "text" }],
  columns: [{ key: "hour", label: "Hour", type: "text" }, { key: "donors", label: "Donors", type: "tally" }],
  rowLabels: ["8 AM", "9 AM", "10 AM"] };

test("shapeRead lines rows up with the printed labels and marks a missing row as unread", () => {
  const ai = { header: [{ key: "store", value: "Marion", sure: true }],
    rows: [ { work: "", cells: [{ key: "hour", value: "9 am", sure: true }, { key: "donors", value: "11", sure: false }] },
            { work: "", cells: [{ key: "hour", value: "8 AM", sure: true }, { key: "donors", value: "4", sure: true }] } ] };
  const { header, rows } = shapeRead(donor, ai);
  expect(header.store).toEqual({ v: "Marion", sure: true });
  expect(rows.map((r) => r.hour.v)).toEqual(["8 AM", "9 AM", "10 AM"]);
  expect(rows[0].donors).toEqual({ v: "4", sure: true });
  expect(rows[1].donors).toEqual({ v: "11", sure: false });
  expect(rows[2].donors).toEqual({ v: null, sure: false });
  expect(totalOf(donor, rows)).toBe(15);
});

test("cleanSheet makes safe keys and the total skips ID columns typed as text", () => {
  const made = cleanSheet({ name: "Salvage bale log", hint: "h", fields: [{ key: "Dock Door", label: "Dock door", type: "text" }],
    columns: [{ key: "bale #", label: "Bale #", type: "text" }, { key: "weight", label: "Weight (lb)", type: "number" }, { key: "weight", label: "Type", type: "weird" }], rowLabels: null })!;
  expect(made.def.columns.map((c) => c.key)).toEqual(["bale", "weight", "weight_2"]);
  expect(made.def.columns[2].type).toBe("text");
  expect(mainColumn(made.def)!.key).toBe("weight");
  const { rows } = shapeRead(made.def, { header: [], rows: [{ work: "", cells: [{ key: "bale #", value: "1", sure: true }, { key: "weight", value: "1500", sure: true }] }, { work: "", cells: [] }] }, made.keys);
  expect(rows.length).toBe(1);
  expect(totalOf(made.def, rows)).toBe(1500);
});

test("csvCell quotes commas and disarms formulas", () => {
  expect(csvCell("Tri-State, Inc")).toBe('"Tri-State, Inc"');
  expect(csvCell("=SUM(A1)")).toBe("'=SUM(A1)");
  expect(csvCell("-5", false)).toBe("-5");
});

test("times with AM and PM become 24 hour time", () => {
  expect(cleanValue("time", "4:13 PM")).toBe("16:13");
  expect(cleanValue("time", "12:05 am")).toBe("00:05");
  expect(cleanValue("time", "12:30 p.m.")).toBe("12:30");
});

test("a value that had to be rewritten is never marked sure, and a cell left out is unread", () => {
  const def = { name: "Log", hint: "", fields: [], columns: [{ key: "item", label: "Item", type: "text" }, { key: "hours", label: "Hours", type: "number" }, { key: "qty", label: "Qty", type: "number" }], rowLabels: null };
  const { rows } = shapeRead(def, { header: [], rows: [{ work: "", cells: [{ key: "item", value: "A", sure: true }, { key: "hours", value: "7 1/2", sure: true }] }] });
  expect(rows[0].hours).toEqual({ v: "7", sure: false });
  expect(rows[0].qty).toEqual({ v: null, sure: false });
  expect(mainColumn(def)).toBe(null); // two amount columns, so no single total
});

test("row labels never overwrite a data column, and repeated labels stay apart", () => {
  const made = cleanSheet({ name: "Two weeks", hint: "", fields: [], columns: [{ key: "hours", label: "Hours", type: "number" }], rowLabels: ["Mon", "Tue", "Mon", "Tue"] })!;
  expect(made.def.columns.map((c) => c.key)).toEqual(["row", "hours"]);
  const cell = (d: string, h: string) => ({ work: "", cells: [{ key: "row", value: d, sure: true }, { key: "hours", value: h, sure: true }] });
  const { rows } = shapeRead(made.def, { header: [], rows: [cell("Mon", "8"), cell("Tue", "7"), cell("Mon", "6"), cell("Tue", "5")] }, made.keys);
  expect(rows.map((r) => r.hours.v)).toEqual(["8", "7", "6", "5"]);
});

// ---------- the routes, with the fake AI ----------
const photo = new Uint8Array(2000).fill(7);
let ipN = 0;
const call = async (method: string, path: string, body?: unknown, ip = "ip" + ipN++) => {
  const init: RequestInit = { method };
  if (body instanceof Uint8Array) init.body = body, init.headers = { "content-type": "image/jpeg" };
  else if (body !== undefined) init.body = JSON.stringify(body), init.headers = { "content-type": "application/json" };
  const r = await handle(new Request("http://x" + path, init), ip);
  const raw = await r.text();
  let json: any = null;
  try { json = JSON.parse(raw); } catch {}
  return { status: r.status, body: json, text: raw };
};
const read = (a: any, location = "Marion", ip?: string) => ((answer = a), call("POST", "/api/read?location=" + encodeURIComponent(location), photo, ip));
const confirm = (id: string, body: any) => call("POST", `/api/entries/${id}/confirm`, body);
const cells = (o: Record<string, string | null>) => ({ work: "", cells: Object.entries(o).map(([key, value]) => ({ key, value, sure: true })) });
const plain = (rows: any[]) => rows.map((r) => Object.fromEntries(Object.entries(r).map(([k, c]: any) => [k, c.v ?? ""])));
const newSheet = (sheet: any, rows: any[], extra: any = {}) => ({ readable: true, problem: null, match: null, sheet, date: "2026-12-01", header: [], rows, ...extra });
const send = (id: string, rows: any[], extra: any = {}) => confirm(id, { date: "2026-12-01", location: "Marion", by: "T", header: {}, rows, ...extra });

test("A1. a different form with a known title is a new sheet, and its name gets a number", async () => {
  const known = { name: "Inventory count", hint: "", fields: [], rowLabels: null, columns: [{ key: "item", label: "Item", type: "text" }, { key: "qty_in", label: "Qty in", type: "number" }, { key: "qty_out", label: "Qty out", type: "number" }] };
  const first = await read(newSheet(known, [cells({ item: "Shoes", qty_in: "5", qty_out: "2" })]));
  expect((await send(first.body.entry.id, plain(first.body.entry.rows))).status).toBe(200);
  const other = { name: "Inventory Count", hint: "", fields: [], rowLabels: null, columns: [{ key: "item", label: "Item", type: "text" }, { key: "shipped", label: "Shipped", type: "number" }, { key: "received", label: "Received", type: "number" }] };
  const r = await read(newSheet(other, [cells({ item: "Shoes", shipped: "40", received: "7" })]));
  expect(r.body.isNew).toBe(true);
  expect(r.body.entry.rows[0].shipped).toEqual({ v: "40", sure: true });
  const c = await send(r.body.entry.id, plain(r.body.entry.rows), { name: "Inventory Count" });
  expect(c.status).toBe(200);
  expect(c.body.sheet.name).toBe("Inventory Count 2");
  expect(c.body.sheet.columns.map((x: any) => x.label)).toEqual(["Item", "Shipped", "Received"]);
});

test("A1. the same form described again joins the known sheet by label, in any order", async () => {
  const again = { name: "inventory count", hint: "", fields: [], rowLabels: null, columns: [{ key: "out", label: "Qty out", type: "number" }, { key: "what", label: "Item", type: "text" }, { key: "in", label: "Qty in", type: "number" }] };
  const r = await read(newSheet(again, [cells({ what: "Hats", in: "3", out: "1" })]));
  expect(r.body.isNew).toBe(false);
  expect(r.body.sheet.id).toBe("inventory-count");
  expect(plain(r.body.entry.rows)).toEqual([{ item: "Hats", qty_in: "3", qty_out: "1" }]);
});

test("A1. two photos of one new form confirmed in turn make one sheet, not two", async () => {
  const def = { name: "Rag sort", hint: "", fields: [], rowLabels: null, columns: [{ key: "bin", label: "Bin", type: "text" }, { key: "lb", label: "Pounds", type: "number" }] };
  const a = await read(newSheet(def, [cells({ bin: "A", lb: "10" })]));
  const b = await read(newSheet({ ...def, columns: [{ key: "pounds", label: "Pounds", type: "number" }, { key: "bin", label: "Bin", type: "text" }] }, [cells({ bin: "B", pounds: "20" })]), "Marion");
  expect(a.body.isNew && b.body.isNew).toBe(true);
  expect((await send(a.body.entry.id, plain(a.body.entry.rows))).status).toBe(200);
  const c = await confirm(b.body.entry.id, { date: "2026-12-02", location: "Marion", by: "T", header: {}, rows: plain(b.body.entry.rows) });
  expect(c.status).toBe(200);
  expect(c.body.sheet.id).toBe("rag-sort");
  expect(c.body.sheet.sent).toBe(2);
  expect(plain(c.body.entry.rows)).toEqual([{ bin: "B", lb: "20" }]);
  expect(c.body.entry.changes).toBe(0);
});

const bale = { name: "Bale log A", hint: "", fields: [], rowLabels: null, columns: [{ key: "bale", label: "Bale #", type: "text" }, { key: "weight", label: "Weight", type: "number" }, { key: "type", label: "Type", type: "text" }, { key: "init", label: "Initials", type: "text" }] };
const tenBales = () => Array.from({ length: 10 }, (_, i) => cells({ bale: String(i + 1), weight: String(1000 + i * 37), type: "Mixed", init: "JR" }));

test("A2. removing one row of ten counts only that row's values", async () => {
  const r = await read(newSheet(bale, tenBales()));
  const rows = plain(r.body.entry.rows);
  rows.splice(1, 1);
  const c = await send(r.body.entry.id, rows);
  expect(c.body.entry.changes).toBe(4);
});

test("A2. an added row, a changed cell and a removed row each count what they touched", async () => {
  const r = await read(newSheet(bale, tenBales()));
  const rows = plain(r.body.entry.rows);
  rows.splice(4, 1); // removed: 4 values
  rows[0].weight = "999"; // changed: 1 cell
  rows.push({ bale: "11", weight: "", type: "Shoes", init: "" }); // added: 2 values
  expect((await send(r.body.entry.id, rows, { again: true })).body.entry.changes).toBe(7);
});

test("A2. an unchanged row is matched to itself before a changed row can take it", async () => {
  const { countChanges } = await import("../src/server.ts");
  const row = (bale: string, weight: string, type: string, init: string) => ({ bale: { v: bale, sure: true }, weight: { v: weight, sure: true }, type: { v: type, sure: true }, init: { v: init, sure: true } });
  const ai = { header: {}, rows: [row("1", "10", "Mixed", "JR"), row("2", "20", "Shoes", "AB")] };
  // Row 1 now shares more with row 2 than with itself. Row 2 is unchanged and must still match row 2.
  expect(countChanges(bale, ai, {}, [row("1", "20", "Shoes", "AB"), row("2", "20", "Shoes", "AB")])).toBe(3);
});

test("A2. on a sheet with printed labels, swapping two values counts both, and the label never counts", async () => {
  const def = { name: "Hourly A2", hint: "", fields: [], rowLabels: ["8 AM", "9 AM"], columns: [{ key: "hour", label: "Hour", type: "text" }, { key: "n", label: "Donors", type: "tally" }] };
  const r = await read(newSheet(def, [cells({ hour: "8 AM", n: "4" }), cells({ hour: "9 AM", n: "11" })]));
  const c = await send(r.body.entry.id, [{ hour: "x", n: "11" }, { hour: "y", n: "4" }]);
  expect(c.body.entry.changes).toBe(2);
  expect(c.body.entry.rows.map((x: any) => x.hour.v)).toEqual(["8 AM", "9 AM"]);
});

test("A3. confirm refuses numbers, tallies and dates that are not plain, in the header and in rows", async () => {
  const def = { name: "Timesheet A3", hint: "", fields: [{ key: "total_hours", label: "Total hours", type: "number" }, { key: "day", label: "Day", type: "date" }], rowLabels: null, columns: [{ key: "who", label: "Who", type: "text" }, { key: "hours", label: "Hours", type: "number" }, { key: "marks", label: "Marks", type: "tally" }, { key: "in", label: "In", type: "time" }] };
  const r = await read(newSheet(def, [cells({ who: "A", hours: "7.5", marks: "3", in: "08:00" })], { header: [{ key: "total_hours", value: "38.5", sure: true }] }));
  const id = r.body.entry.id;
  const row = { who: "A", hours: "7.5", marks: "3", in: "08:00" };
  const go = (header: any, rows: any[], date = "2026-12-01") => confirm(id, { date, location: "Marion", by: "T", header, rows });
  expect((await go({ total_hours: ".5" }, [row])).status).toBe(400);
  expect((await go({ total_hours: "38.5", day: "2026-02-31" }, [row])).status).toBe(400);
  expect((await go({ total_hours: "38.5" }, [{ ...row, marks: "3.5" }])).status).toBe(400);
  expect((await go({ total_hours: "38.5" }, [{ ...row, hours: "7 1/2" }])).status).toBe(400);
  expect((await go({ total_hours: "38.5" }, [{ ...row, in: "25:00" }])).status).toBe(400);
  expect((await go({ total_hours: "38.5" }, [row], "2099-02-31")).status).toBe(400);
  const ok = await go({ total_hours: "1,038.5", day: "2026-11-30" }, [{ ...row, marks: "1,200" }]);
  expect(ok.status).toBe(200);
  expect(ok.body.entry.header.total_hours.v).toBe("1038.5");
});

test("A3. a row that leaves out a column key is refused", async () => {
  const def = { name: "Log A3", hint: "", fields: [], rowLabels: ["Mon", "Tue"], columns: [{ key: "day", label: "Day", type: "text" }, { key: "hours", label: "Hours", type: "number" }] };
  const r = await read(newSheet(def, [cells({ day: "Mon", hours: "8" }), cells({ day: "Tue", hours: null })]));
  const c = await send(r.body.entry.id, [{}, {}]);
  expect(c.status).toBe(400);
  expect(c.body.error).toBe("Row 1 is missing a value. Reload and try again.");
  expect((await send(r.body.entry.id, [{ hours: "8" }, { hours: null }])).status).toBe(400); // unread is not empty
  expect((await send(r.body.entry.id, [{ hours: "8" }, { hours: "6" }])).status).toBe(200); // the label column is the server's
});

test("A4. CSV headings are unique, and a sheet sent with no rows keeps one line", async () => {
  const def = { name: "Truck log A4", hint: "", fields: [{ key: "location", label: "Location", type: "text" }], rowLabels: null, columns: [{ key: "date", label: "Date", type: "date" }, { key: "lbs", label: "Lbs", type: "number" }, { key: "lbs2", label: "lbs", type: "number" }] };
  const r = await read(newSheet(def, [cells({ date: "2026-11-30", lbs: "900", lbs2: "1" })], { header: [{ key: "location", value: "Dock", sure: true }] }));
  const c = await confirm(r.body.entry.id, { date: "2026-12-01", location: "Marion", by: "T", header: { location: "Dock" }, rows: plain(r.body.entry.rows) });
  const r2 = await read(newSheet(def, [], { header: [{ key: "location", value: "Dock 2", sure: true }] }));
  expect(r2.body.sheet.id).toBe(c.body.sheet.id);
  expect((await confirm(r2.body.entry.id, { date: "2026-12-02", location: "Marion", by: "T", header: { location: "Dock 2" }, rows: [] })).status).toBe(200);
  const lines = (await call("GET", `/data/${c.body.sheet.id}.csv`)).text.trim().split("\r\n");
  expect(lines[0]).toBe("Date,Location,Location 2,Date 2,Lbs,lbs 2,Confirmed by,Confirmed at,Sheet ID");
  expect(lines.length).toBe(3);
  expect(lines[2].startsWith("2026-12-02,Marion,Dock 2,,,,T,")).toBe(true);
});

test("A5. a sheet with more than 16 columns is refused, not cut", async () => {
  const columns = Array.from({ length: 17 }, (_, i) => ({ key: "c" + (i + 1), label: "Col " + (i + 1), type: "number" }));
  const r = await read(newSheet({ name: "Wide A5", hint: "", fields: [], rowLabels: null, columns }, [cells({ c1: "1" })]));
  expect(r.status).toBe(422);
  expect(r.body.error).toBe("This sheet has too many columns to read.");
});

test("A5. handwritten rows that fit no printed label are counted as skippedRows", async () => {
  const def = { name: "Tally A5", hint: "", fields: [], rowLabels: ["8 AM", "9 AM"], columns: [{ key: "hour", label: "Hour", type: "text" }, { key: "n", label: "Donors", type: "tally" }] };
  const r = await read(newSheet(def, [cells({ hour: "8 AM", n: "3" }), cells({ hour: "9 AM", n: "4" }), cells({ hour: "10 AM", n: "22" }), cells({ hour: "", n: "" })]));
  expect(r.body.entry.rows.length).toBe(2);
  expect(r.body.skippedRows).toBe(1);
  const free = await read(newSheet(bale, tenBales()));
  expect(free.body.skippedRows).toBe(0);
});

test("A6. 40 reads in 10 minutes per address, counted by x-real-ip and not x-forwarded-for", async () => {
  const def = { name: "Limit A6", hint: "", fields: [], rowLabels: null, columns: [{ key: "a", label: "A", type: "text" }] };
  const codes: number[] = [];
  for (let i = 0; i < 41; i++) codes.push((await read(newSheet(def, [cells({ a: "x" })]), "Marion", "one-address")).status);
  expect(codes.slice(0, 40).every((c) => c === 200)).toBe(true);
  expect(codes[40]).toBe(429);
  const req = (h: Record<string, string>) => new Request("http://x/", { headers: h });
  expect(clientIp(req({ "x-real-ip": "1.2.3.4", "x-forwarded-for": "9.9.9.9" }), "5.5.5.5")).toBe("1.2.3.4");
  expect(clientIp(req({ "x-forwarded-for": "9.9.9.9" }), "5.5.5.5")).toBe("5.5.5.5");
});

// ---------- better reads ----------
test("B7. the AI is asked for written_total and location, and told the store is never a field", async () => {
  await read(newSheet({ name: "Ask B7", hint: "", fields: [], rowLabels: null, columns: [{ key: "a", label: "A", type: "text" }] }, [cells({ a: "x" })]));
  const tool = lastAsk.tools[0].input_schema;
  expect(tool.required).toContain("written_total");
  expect(tool.required).toContain("location");
  expect(lastAsk.system).toContain("The date, the store and the location are never fields.");
  expect(lastAsk.system).toContain("Totals written on the sheet are not rows.");
  expect(lastAsk.system).toContain("For a row with no tally column, work is an empty string.");
});

test("B8-10. writtenTotal, sheetLocation and dateWhy come back with the read", async () => {
  await call("POST", "/api/locations", { name: "Marion" });
  await call("POST", "/api/locations", { name: "Goodwill Sandusky" });
  const def = { name: "Bales B8", hint: "", fields: [], rowLabels: null, columns: [{ key: "bale", label: "Bale #", type: "text" }, { key: "w", label: "Weight", type: "number" }] };
  const r = await read(newSheet(def, [cells({ bale: "1", w: "900" })], { written_total: "1,900 lb", location: "Sandusky", date: "2099-01-01" }));
  expect(r.body.writtenTotal).toBe(1900);
  expect(r.body.sheetLocation).toBe("Goodwill Sandusky");
  expect(r.body.dateWhy).toBe("The date on the sheet is in the future.");
  const same = await read(newSheet(def, [cells({ bale: "1", w: "900" })], { written_total: null, location: "marion", date: "2020-01-01" }));
  expect(same.body.writtenTotal).toBe(null);
  expect(same.body.sheetLocation).toBe(null);
  expect(same.body.dateWhy).toBe("The date on the sheet is more than a week old.");
  const noMain = await read(newSheet({ ...def, name: "Two amounts B8", columns: [...def.columns, { key: "x", label: "Extra", type: "number" }] }, [cells({ bale: "1", w: "1", x: "2" })], { written_total: "3", location: "Mar", date: null }));
  expect(noMain.body.writtenTotal).toBe(null); // no single column to add up
  expect(noMain.body.sheetLocation).toBe(null); // "Mar" is too short to match by part
  expect(noMain.body.dateWhy).toBe(null); // no date on the sheet
});

test("B10. dateWhy flags only dates past today or more than 7 days old", async () => {
  const { dateWhy } = await import("../src/server.ts");
  expect(dateWhy("2026-12-03", true, "2026-12-02")).toBe("The date on the sheet is in the future.");
  expect(dateWhy("2026-11-25", true, "2026-12-02")).toBe(null);
  expect(dateWhy("2026-11-24", true, "2026-12-02")).toBe("The date on the sheet is more than a week old.");
  expect(dateWhy("2026-11-24", false, "2026-12-02")).toBe(null);
});

test("B11. a value far outside what this location sent before is flagged with why", async () => {
  const def = { name: "Bales B11", hint: "", fields: [], rowLabels: null, columns: [{ key: "bale", label: "Bale #", type: "text" }, { key: "w", label: "Weight", type: "number" }] };
  const values = Array.from({ length: 20 }, (_, i) => String(968 + Math.round((i * (1105 - 968)) / 19)));
  const first = await read(newSheet(def, values.slice(0, 10).map((w, i) => cells({ bale: String(i), w }))));
  expect((await send(first.body.entry.id, plain(first.body.entry.rows))).status).toBe(200);
  const probe = [cells({ bale: "a", w: "2300" }), cells({ bale: "b", w: "500" }), cells({ bale: "c", w: "400" })];
  const early = await read({ ...newSheet(def, probe), sheet: null, match: "bales-b11" });
  expect(early.body.entry.rows[0].w.why).toBe(undefined); // only 10 values so far
  const second = await read(newSheet(def, values.slice(10).map((w, i) => cells({ bale: String(i), w }))));
  expect((await confirm(second.body.entry.id, { date: "2026-12-02", location: "Marion", by: "T", header: {}, rows: plain(second.body.entry.rows) })).status).toBe(200);
  const r = await read({ ...newSheet(def, probe), sheet: null, match: "bales-b11" });
  const w = r.body.entry.rows.map((x: any) => x.w);
  expect(w[0]).toEqual({ v: "2300", sure: false, why: "Outside what Marion has sent before (968 to 1,105)." });
  expect(w[1]).toEqual({ v: "500", sure: true });
  expect(w[2].why).toBe("Outside what Marion has sent before (968 to 1,105).");
  const elsewhere = await read({ ...newSheet(def, probe), sheet: null, match: "bales-b11" }, "Sandusky");
  expect(elsewhere.body.entry.rows[0].w.sure).toBe(true);
});

test("B12. readMs is the median time of the last reads", async () => {
  const s = await call("GET", "/api/state");
  expect(typeof s.body.readMs).toBe("number");
});

// ---------- new routes ----------
const free = { name: "Bales C", hint: "", fields: [], rowLabels: null, columns: [{ key: "bale", label: "Bale #", type: "text" }, { key: "w", label: "Weight", type: "number" }] };

test("C13. GET /api/entries/<id> gives the entry, its sheet and what the AI first read", async () => {
  const r = await read(newSheet(free, [cells({ bale: "1", w: "900" })]));
  const g = await call("GET", "/api/entries/" + r.body.entry.id);
  expect(g.status).toBe(200);
  expect(g.body.sheet.id).toBe(null);
  expect(g.body.entry).toMatchObject({ status: "draft", pages: 1, removedBy: null, removedAt: null });
  expect(g.body.read.rows[0].w).toEqual({ v: "900", sure: true });
  const c = await send(r.body.entry.id, [{ bale: "1", w: "950" }]);
  const after = await call("GET", "/api/entries/" + r.body.entry.id);
  expect(after.body.sheet.id).toBe(c.body.sheet.id);
  expect(after.body.entry.rows[0].w.v).toBe("950");
  expect(after.body.read.rows[0].w.v).toBe("900");
  expect((await call("GET", "/api/entries/nothere")).status).toBe(404);
});

test("C14. a removed sheet leaves the CSV, the sheet page, the sent count and the duplicate check", async () => {
  const def = { ...free, name: "Bales C14" };
  const r = await read(newSheet(def, [cells({ bale: "1", w: "900" })]));
  const c = await send(r.body.entry.id, plain(r.body.entry.rows));
  const sid = c.body.sheet.id;
  expect(c.body.sheet.sent).toBe(1);
  expect((await call("POST", `/api/entries/${r.body.entry.id}/remove`, { by: " " })).status).toBe(400);
  const draft = await read({ ...newSheet(def, [cells({ bale: "2", w: "1" })]), sheet: null, match: sid });
  expect(draft.body.duplicates).toBe(1);
  expect((await call("POST", `/api/entries/${draft.body.entry.id}/remove`, { by: "Ann" })).status).toBe(409);
  const rm = await call("POST", `/api/entries/${r.body.entry.id}/remove`, { by: "Ann" });
  expect(rm.status).toBe(200);
  expect(rm.body).toEqual({ ok: true });
  expect((await call("POST", `/api/entries/${r.body.entry.id}/remove`, { by: "Ann" })).status).toBe(409);
  const g = await call("GET", "/api/entries/" + r.body.entry.id);
  expect(g.body.entry.status).toBe("removed");
  expect(g.body.entry.removedBy).toBe("Ann");
  expect(typeof g.body.entry.removedAt).toBe("string");
  const page = await call("GET", "/api/sheets/" + sid);
  expect(page.body.entries.length).toBe(0);
  expect(page.body.sheet.sent).toBe(0);
  expect((await call("GET", `/data/${sid}.csv`)).text.trim().split("\r\n").length).toBe(1);
  expect((await send(draft.body.entry.id, plain(draft.body.entry.rows))).status).toBe(200); // no duplicate now
  expect((await read({ ...newSheet(def, [cells({ bale: "4", w: "4" })]), sheet: null, match: sid })).body.duplicates).toBe(1);
});

test("C14. the migration adds the new columns to an old database without rebuilding it", async () => {
  const dir = "/tmp/clipboard-migrate-" + Date.now();
  const { mkdirSync } = await import("node:fs");
  const { Database } = await import("bun:sqlite");
  mkdirSync(dir, { recursive: true });
  const old = new Database(dir + "/snapit.db");
  old.run(`create table entries (id text primary key, sheet_id text, status text not null, location text not null,
    date text, date_on_sheet integer not null, header text not null, rows text not null, ai text not null, proposed text,
    changes integer not null default 0, by text, at text, ms integer, model text, created_at text not null)`);
  old.run("insert into entries (id, status, location, date_on_sheet, header, rows, ai, created_at) values ('old1', 'confirmed', 'Marion', 1, '{}', '[]', '{}', 'x')");
  old.close();
  const run = Bun.spawnSync([process.execPath, "-e", `await import(${JSON.stringify(import.meta.dir + "/../src/server.ts")})`], { env: { ...process.env, DATA_DIR: dir } });
  expect(run.exitCode).toBe(0);
  const db = new Database(dir + "/snapit.db");
  const cols = (db.query("pragma table_info(entries)").all() as any[]).map((c) => c.name);
  expect(cols).toContain("pages");
  expect(cols).toContain("removed_by");
  expect(cols).toContain("removed_at");
  expect(db.query("select pages from entries where id = 'old1'").get()).toEqual({ pages: 1 });
});

test("C15. confirm asks before a second sheet of the same kind, place and date, then takes it with again", async () => {
  const def = { ...free, name: "Inventory C15" };
  const a = await read(newSheet(def, [cells({ bale: "1", w: "1" })]));
  expect((await send(a.body.entry.id, plain(a.body.entry.rows))).status).toBe(200);
  const b = await read(newSheet(def, [cells({ bale: "2", w: "2" })]));
  const dup = await send(b.body.entry.id, plain(b.body.entry.rows));
  expect(dup.status).toBe(409);
  expect(dup.body).toEqual({ error: "Marion already sent an Inventory C15 for Tue, Dec 1.", duplicate: true });
  expect((await send(b.body.entry.id, plain(b.body.entry.rows), { date: "2026-12-02" })).status).toBe(200); // another day is fine
  const c = await read(newSheet(def, [cells({ bale: "3", w: "3" })]));
  expect((await send(c.body.entry.id, plain(c.body.entry.rows), { again: true })).status).toBe(200);
});

test("C17. confirm refuses a date after tomorrow, and takes today", async () => {
  const def = { ...free, name: "Inventory C17" };
  const a = await read(newSheet(def, [cells({ bale: "1", w: "1" })]));
  const far = new Date(Date.now() + 3 * 86_400_000).toISOString().slice(0, 10);
  const bad = await send(a.body.entry.id, plain(a.body.entry.rows), { date: far });
  expect(bad.status).toBe(400);
  expect(bad.body).toEqual({ error: "That date has not happened yet. Choose the date on the sheet." });
  expect((await send(a.body.entry.id, plain(a.body.entry.rows))).status).toBe(200);
});

test("C16. a second page adds its rows to the draft, and the Fixed count stays right", async () => {
  const def = { ...free, name: "Long log C16" };
  const r = await read(newSheet(def, [cells({ bale: "1", w: "10" }), cells({ bale: "2", w: "20" })]));
  const id = r.body.entry.id;
  answer = { readable: true, problem: null, match: "this-sheet", sheet: null, date: null, header: [], rows: [cells({ bale: "3", w: "30" })] };
  const p = await call("POST", `/api/entries/${id}/pages`, photo);
  expect(p.status).toBe(200);
  expect(p.body.added).toBe(1);
  expect(p.body.entry.pages).toBe(2);
  expect(plain(p.body.entry.rows)).toEqual([{ bale: "1", w: "10" }, { bale: "2", w: "20" }, { bale: "3", w: "30" }]);
  const ask = JSON.stringify(lastAsk.messages[0].content[1].text);
  expect(ask).toContain("one more page of the sheet this-sheet");
  expect(ask).toContain("Long log C16");
  expect(ask).not.toContain("Bales C14"); // only this sheet is shown
  expect((await call("GET", `/api/photo/${id}?page=2`)).status).toBe(200);
  expect((await call("GET", `/api/photo/${id}?page=3`)).status).toBe(404);
  expect((await call("GET", `/api/entries/${id}`)).body.read.rows.length).toBe(3);
  answer = { ...answer, match: null, sheet: def };
  const other = await call("POST", `/api/entries/${id}/pages`, photo);
  expect(other.status).toBe(422);
  expect(other.body.error).toBe("That photo is a different sheet. Send it on its own.");
  const c = await send(id, plain(p.body.entry.rows));
  expect(c.body.entry.changes).toBe(0);
  expect(c.body.entry.pages).toBe(2);
  answer = { ...answer, match: c.body.sheet.id, sheet: null };
  expect((await call("POST", `/api/entries/${id}/pages`, photo)).body.error).toBe("A sent sheet can't take another page.");
});

test("C16. pages stop at five, never go on a labelled sheet, and leave with the draft", async () => {
  const def = { ...free, name: "Long log C16b" };
  const r = await read(newSheet(def, [cells({ bale: "1", w: "10" })]));
  const id = r.body.entry.id;
  answer = { readable: true, problem: null, match: "this-sheet", sheet: null, date: null, header: [], rows: [cells({ bale: "n", w: "1" })] };
  for (let n = 2; n <= 5; n++) expect((await call("POST", `/api/entries/${id}/pages`, photo)).body.entry.pages).toBe(n);
  const sixth = await call("POST", `/api/entries/${id}/pages`, photo);
  expect(sixth.status).toBe(400);
  expect(sixth.body.error).toBe("That is the most pages one sheet can have.");
  const dir = process.env.DATA_DIR + "/photos/";
  expect(await Bun.file(dir + id + ".5.jpg").exists()).toBe(true);
  expect((await call("DELETE", `/api/entries/${id}`)).status).toBe(200);
  for (const f of [id + ".jpg", id + ".2.jpg", id + ".5.jpg"]) expect(await Bun.file(dir + f).exists()).toBe(false);
  const tally = { name: "Hourly C16", hint: "", fields: [], rowLabels: ["8 AM"], columns: [{ key: "hour", label: "Hour", type: "text" }, { key: "n", label: "Donors", type: "tally" }] };
  const t = await read(newSheet(tally, [cells({ hour: "8 AM", n: "3" })]));
  const labelled = await call("POST", `/api/entries/${t.body.entry.id}/pages`, photo);
  expect(labelled.status).toBe(400);
  expect(labelled.body.error).toBe("This kind of sheet fits on one page.");
});

// C18 helpers: a known sheet made by sending one entry, and a draft read as some other kind.
const kindKnown = async (name: string) => {
  const def = { ...free, name };
  const r = await read(newSheet(def, [cells({ bale: "1", w: "900" })]));
  const c = await send(r.body.entry.id, plain(r.body.entry.rows));
  return { def, id: c.body.sheet.id as string };
};
const setKind = (id: string, sheet: string) => call("POST", `/api/entries/${id}/kind`, { sheet });

test("C18. a photo read as a new kind, then set to a known sheet, takes that sheet's columns", async () => {
  const known = await kindKnown("Kind C18 known");
  const other = { ...free, name: "Kind C18 other", columns: [{ key: "item", label: "Item", type: "text" }, { key: "qty", label: "Qty", type: "number" }] };
  const draft = await read(newSheet(other, [cells({ item: "Shoes", qty: "5" })]));
  expect(draft.body.isNew).toBe(true);
  answer = newSheet(null, [cells({ bale: "7", w: "1234" })], { match: known.id });
  const r = await setKind(draft.body.entry.id, known.id);
  expect(r.status).toBe(200);
  expect(r.body.isNew).toBe(false);
  expect(r.body.sheet.id).toBe(known.id);
  expect(plain(r.body.entry.rows)).toEqual([{ bale: "7", w: "1234" }]);
  expect(Object.keys(r.body.entry.rows[0])).toEqual(["bale", "w"]);
  for (const k of ["entry", "sheet", "isNew", "duplicates", "skippedRows", "writtenTotal", "sheetLocation", "dateWhy"]) expect(r.body).toHaveProperty(k);
  const g = await call("GET", "/api/entries/" + draft.body.entry.id);
  expect(g.body.sheet.id).toBe(known.id);
});

test("C18. a photo read as a known sheet, then set to new, becomes the new sheet the AI describes", async () => {
  const known = await kindKnown("Kind C18 known two");
  const draft = await read({ ...newSheet(null, [cells({ bale: "2", w: "5" })]), match: known.id });
  expect(draft.body.isNew).toBe(false);
  const fresh = { ...free, name: "Kind C18 fresh", columns: [{ key: "item", label: "Item", type: "text" }, { key: "qty", label: "Qty", type: "number" }] };
  answer = newSheet(fresh, [cells({ item: "Hats", qty: "9" })]);
  const r = await setKind(draft.body.entry.id, "new");
  expect(r.status).toBe(200);
  expect(r.body.isNew).toBe(true);
  expect(r.body.sheet.id).toBe(null);
  expect(r.body.sheet.name).toBe("Kind C18 fresh");
  expect(plain(r.body.entry.rows)).toEqual([{ item: "Hats", qty: "9" }]);
});

test("C18. sending after a kind change saves into the chosen sheet", async () => {
  const known = await kindKnown("Kind C18 known three");
  const draft = await read(newSheet({ ...free, name: "Kind C18 stray" }, [cells({ bale: "3", w: "3" })]));
  answer = newSheet(null, [cells({ bale: "8", w: "800" })], { match: known.id });
  const r = await setKind(draft.body.entry.id, known.id);
  expect(r.status).toBe(200);
  const c = await send(draft.body.entry.id, plain(r.body.entry.rows), { date: "2026-12-02" });
  expect(c.status).toBe(200);
  expect(c.body.sheet.id).toBe(known.id);
  const page = await call("GET", "/api/sheets/" + known.id);
  expect(page.body.entries.map((e: any) => e.id)).toContain(draft.body.entry.id);
});

test("C18. a kind change refuses an unknown entry, an unknown sheet and a sent entry", async () => {
  const known = await kindKnown("Kind C18 known four");
  const draft = await read(newSheet({ ...free, name: "Kind C18 stray two" }, [cells({ bale: "4", w: "4" })]));
  expect((await setKind("nothere", known.id)).status).toBe(404);
  expect((await setKind(draft.body.entry.id, "no-such-sheet")).status).toBe(404);
  const sent = await send(draft.body.entry.id, plain(draft.body.entry.rows));
  expect(sent.status).toBe(200);
  expect((await setKind(draft.body.entry.id, known.id)).status).toBe(409);
});

test("stop the fake AI", () => { fake.stop(true); });

test("a reader that cannot be reached is not called slow", async () => {
  const r = await read(answer);
  expect(r.status).toBe(502);
  expect(r.body.error).toBe("The reader is not available right now. Try again in a minute.");
});

test("the page has Google Analytics and never sends the query or #path", async () => {
  const html = await Bun.file(new URL("../src/client.html", import.meta.url)).text();
  const head = html.slice(0, html.indexOf("</head>"));
  expect(head.split("googletagmanager.com/gtag/js?id=G-6K07VB2J9G").length).toBe(2);
  expect(head).toContain("gtag('config', 'G-6K07VB2J9G', { page_location: location.origin + location.pathname });");
  // Google reads each form's address and each download link on the page, and Google Ads reads typed emails.
  expect(html).not.toMatch(/<form(?![^>]*action="\/")/);
  expect(html).not.toMatch(/<a [^>]*download/);
  expect(head.indexOf("gtag('consent', 'default', { ad_storage: 'denied', ad_user_data: 'denied'")).toBeGreaterThan(-1);
  expect(head.indexOf("gtag('consent'")).toBeLessThan(head.indexOf("gtag('js'"));
});
