# Snap It API contract (v2)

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
// why: one short sentence that says why this value needs a check. Only the server's range check sets it.
// Example: "Outside what Marion has sent before (968 to 1,105)." A cell with why always has sure: false.
type Cell = { v: string | null; sure: boolean; why?: string };

type Entry = {
  id: string;
  sheetId: string | null;
  status: "draft" | "confirmed" | "removed";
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
  pages: number;                // photos in this sheet, 1 to 5
  removedBy: string | null;     // who removed it from the data
  removedAt: string | null;     // ISO time removed
};
```

**Row labels.** When `rowLabels` is set, the first column is the label column. Its cells hold the labels with `sure: true`, and the UI shows them as plain text, not as inputs.

**Main number column.** The first column of type `tally`. If there is none, the first column of type `number` that is not the label column. If there is none, `total` is null and the UI shows no total.

## Endpoints

### `GET /api/state`
```ts
{ sheets: Sheet[]; locations: string[]; readsLeft: number; samples: { id: string; name: string }[];
  readMs: number | null }   // the usual time one read takes, in ms: the median of the last 20 reads. null when there are none.
```

### `POST /api/read?location=<name>` (body: raw image bytes, `content-type: image/jpeg`)
### `POST /api/read?location=<name>&sample=<id>` (empty body, reads a built-in sample photo)
Reads one photo. Saves the photo and a draft entry.
```ts
200 { entry: Entry; sheet: Sheet; isNew: boolean; duplicates: number;
      writtenTotal: number | null;   // the total written on the paper for the main number column.
                                     // null when no total is written, or the sheet has no main number column.
      sheetLocation: string | null;  // set only when the paper names a known location that is NOT the one picked.
                                     // It holds that known location's name, spelled as in the locations list.
      dateWhy: string | null;        // set when the date read from the paper is after today or more than 7 days old:
                                     // "The date on the sheet is in the future." or "The date on the sheet is more than a week old."
      skippedRows: number }          // handwritten rows that fit no printed row label, so they were left out. 0 when none.
```
- `isNew` is true when the AI did not recognize the sheet and proposes a new kind. `sheet.id` is then null.
- `duplicates` is how many confirmed sheets of this kind already exist for the same location and date.
- `422 { error: "We couldn't read this sheet. Retake the photo in good light." }` when the photo is not a sheet.
- `422 { error: "This sheet has too many columns to read." }` when it has more than 16 columns. The server never drops columns silently.
- `429 { error: "Today's reading limit is used up. Try again tomorrow." }`

**Matching a known sheet.** A photo matches a known sheet only when the AI says so, or when its proposed name AND every
field label and column label match a known sheet. Columns are never paired by position. Otherwise it is a new kind of sheet.

**Range check.** For a known sheet, each number or tally column is compared with that column's values on confirmed sheets
of the same kind from the same location. With 20 or more of them, a value above twice the largest, or below half the
smallest (when the smallest is above 0), gets `sure: false` and a `why`.

### `GET /api/photo/<entryId>?page=<n>`
The photo for an entry. `n` runs from 1 to `entry.pages`. No `page` means page 1.

### `GET /api/entries/<id>`
```ts
{ entry: Entry; sheet: Sheet; read: { header: { [fieldKey: string]: Cell }; rows: Array<{ [columnKey: string]: Cell }> } }
```
`read` is what the AI first read, before a person changed anything. It works for drafts, so a reloaded page can pick a
draft back up, and for confirmed and removed sheets. For a draft of a new kind of sheet, `sheet` is the proposed sheet
with `id: null`. Unknown id: 404.

### `POST /api/entries/<id>/pages` (body: raw image bytes, `content-type: image/jpeg`, or `?sample=<id>` with an empty body)
Adds one more photo to a draft, for a sheet too long for one photo. Only for sheets with free rows (`rowLabels` is null).
At most 5 photos per sheet. Counts as one read.
```ts
200 { entry: Entry; sheet: Sheet; added: number }
// entry holds the old rows followed by the new rows. added is how many rows came from this photo.
409 { error: "A sent sheet can't take another page." }        // the entry is not a draft
400 { error: "This kind of sheet fits on one page." }          // the sheet has row labels
400 { error: "That is the most pages one sheet can have." }    // past 5
422 { error: "That photo is a different sheet. Send it on its own." }
422 { error: "This sheet has too many rows to read." }         // past 200 rows in all
// plus 422, 429 and 5xx as for /api/read
```
The page keeps the values the person already changed. It takes only the last `added` rows from the response and adds
them after the rows it holds.

### `POST /api/entries/<id>/confirm`
```ts
// request
{ name?: string;                       // sheet name, used only when the sheet is new. The page no longer sends it.
  date: string; location: string; by: string;
  header: { [fieldKey: string]: string };
  rows: Array<{ [columnKey: string]: string }>;
  again?: boolean }                    // true to send a second sheet of the same kind, location and date
// response
{ ok: true; entry: Entry; sheet: Sheet }
```
A confirmed entry cannot be changed.

- **Checks.** One check covers header fields and rows: a number must be a plain number, a tally a whole number,
  a date a real calendar date, a time a real time. A row that leaves out a column key is refused:
  `400 { error: "Row 3 is missing a value. Reload and try again." }` (The label column of a sheet with row labels is the server's.)
- **Duplicates.** When a confirmed sheet of the same kind already exists for the same location and date, and `again` is
  not true: `409 { error: "Marion already sent a Donor tally for Tue, Dec 1.", duplicate: true }`.
  The page then asks "Send this one too?" and sends the same request with `again: true`.
- **Fixed count.** The server works out `changes` by comparing these values with what the AI read. Rows with printed
  labels are compared label by label. Free rows are matched first where they are identical. A removed or added row counts
  its values that are not empty, a changed row counts the cells that differ. Label cells never count.
- **New sheets.** When a new sheet is confirmed and its name is taken by a different sheet, the name gets a number
  ("Inventory count 2"). When another photo of the same new form was confirmed first, this one joins that sheet.

### `POST /api/entries/<id>/remove` `{ by: string }`
Takes a sent sheet out of the data. The photo and the values are kept and marked removed. Removed sheets leave the CSV,
the sent lists, the sent counts, the duplicate checks and the range checks.
```ts
200 { ok: true }
400 { error: "Enter who is removing it." }
409 { error: "Only a sent sheet can be removed." }
```

### `DELETE /api/entries/<id>`
Throws away a draft (Retake). `{ ok: true }`. Confirmed entries are refused.

### `GET /api/sheets/<id>`
```ts
{ sheet: Sheet; entries: Entry[] }     // confirmed only, never removed ones, newest first, at most 200
```

### `GET /data/<sheetId>.csv`
One line per row on a sheet. Columns: Date, Location, each field, each column, Confirmed by, Confirmed at, Sheet ID.
Headings are unique: a field or column whose label repeats an earlier heading gets a number ("Location 2").
A confirmed sheet with no rows still gets one line, with its date, location and fields, and empty column cells.
Removed sheets are left out.
This link stays live, so Power BI and Excel can load it with Get data, From web.

### `POST /api/locations` `{ name: string }`
Adds a location. Returns `{ locations: string[] }`.

### `GET /health`
`ok`

## Limits

- 40 reads in 10 minutes per address. The address is the `x-real-ip` header that Railway sets, then the connection's
  address. The first `x-forwarded-for` value is not trusted. A page photo counts as a read.
- `DAILY_READS` reads per day in all (150 unless set).

### `GET /api/sheets/<id>` also returns removed sheets

```ts
{ sheet: Sheet; entries: Entry[]; removed: Entry[] }   // removed: newest first, at most 50
```

The sheet page lists them under the sent sheets, with who removed each one and when.
