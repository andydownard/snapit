// Tests for the parts of the server that turn an AI answer into trusted rows.
import { expect, test } from "bun:test";
process.env.DATA_DIR = "/tmp/clipboard-test-" + Date.now();
const { cleanValue, cleanSheet, shapeRead, mainColumn, totalOf, csvCell } = await import("../src/server.ts");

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
