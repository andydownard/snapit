# Clipboard API contract (v1)

The server and the phone UI both follow this file. All bodies are JSON unless noted.
Errors come back as HTTP 4xx or 5xx with `{ "error": "A plain sentence the UI can show." }`.

## Types

```ts
type Field  = { key: string; label: string; type: "text" | "number" | "date" | "time" };
type Column = { key: string; label: string; type: "text" | "number" | "tally" | "date" | "time" | "check" };

// A kind of paper sheet, such as "Donor tally" or "Salvage bale log".
type Sheet = {
  id: string | null;            // null only for a brand new sheet that is not saved yet
  name: string;
  hint: string;                 // one line on how to recognize the sheet
  fields: Field[];              // written once per sheet (store, counted by, dock door)
  columns: Column[];            // the table on the sheet
  rowLabels: string[] | null;   // printed row labels, such as "8 AM" .. "8 PM". null when rows are free.
  sent: number;                 // confirmed sheets of this kind
  lastSent: string | null;      // ISO time
};

// One value read from the paper.
// v is always a string. "" means the box is empty on the paper. null means the AI could not read it.
// number and tally cells hold digits ("14"). check cells hold "yes" or "". date is "YYYY-MM-DD". time is "HH:MM" (24 hour).
type Cell = { v: string | null; sure: boolean };

type Entry = {
  id: string;
  sheetId: string | null;
  status: "draft" | "confirmed";
  location: string;
  date: string | null;          // YYYY-MM-DD. The date written on the sheet, or today.
  dateOnSheet: boolean;         // false means the AI found no date and used today
  header: { [fieldKey: string]: Cell };
  rows: Array<{ [columnKey: string]: Cell }>;
  total: number | null;         // sum of the main number column (see below)
  changes: number;              // cells the person changed after the AI read them
  by: string | null;            // who confirmed
  at: string | null;            // ISO time confirmed
  ms: number | null;            // how long the AI took
};
```

**Row labels.** When `rowLabels` is set, the first column is the label column. Its cells hold the labels with `sure: true`, and the UI shows them as plain text, not as inputs.

**Main number column.** The first column of type `tally`. If there is none, the first column of type `number` that is not the label column. If there is none, `total` is null and the UI shows no total.

## Endpoints

### `GET /api/state`
```ts
{ sheets: Sheet[]; locations: string[]; readsLeft: number; samples: { id: string; name: string }[] }
```

### `POST /api/read?location=<name>` (body: raw image bytes, `content-type: image/jpeg`)
### `POST /api/read?location=<name>&sample=<id>` (empty body, reads a built-in sample photo)
Reads one photo. Saves the photo and a draft entry.
```ts
200 { entry: Entry; sheet: Sheet; isNew: boolean; duplicates: number }
```
- `isNew` is true when the AI did not recognize the sheet and proposes a new kind. `sheet.id` is then null.
- `duplicates` is how many confirmed sheets of this kind already exist for the same location and date.
- `422 { error: "We couldn't read this sheet. Retake the photo in good light." }` when the photo is not a sheet.
- `429 { error: "Today's reading limit is used up. Try again tomorrow." }`

### `GET /api/photo/<entryId>`
The photo for an entry.

### `POST /api/entries/<id>/confirm`
```ts
// request
{ name?: string;                       // sheet name, used only when the sheet is new
  date: string; location: string; by: string;
  header: { [fieldKey: string]: string };
  rows: Array<{ [columnKey: string]: string }> }
// response
{ ok: true; entry: Entry; sheet: Sheet }
```
The server works out `changes` by comparing these values with what the AI read. A confirmed entry cannot be changed.

### `DELETE /api/entries/<id>`
Throws away a draft (Retake). `{ ok: true }`. Confirmed entries are refused.

### `GET /api/sheets/<id>`
```ts
{ sheet: Sheet; entries: Entry[] }     // confirmed only, newest first, at most 200
```

### `GET /data/<sheetId>.csv`
One line per row on a sheet. Columns: Date, Location, each field, each column, Confirmed by, Confirmed at, Sheet ID.
This link stays live, so Power BI and Excel can load it with Get data, From web.

### `POST /api/locations` `{ name: string }`
Adds a location. Returns `{ locations: string[] }`.

### `GET /health`
`ok`
