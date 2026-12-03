# Clipboard design

Written Dec 2, 2026. Andy asked for a generic tool that transcribes what Goodwill runs on clipboards, live in an hour, with no questions. Every choice below is Claude's call unless it says otherwise.

## Why

Goodwill stores run on paper. Donor Scan proved that the cheapest reliable data source is the paper the store already fills out: a manager photographs the donor tally sheet and confirms what was read. Donor Scan reads one sheet. Its parser is 984 lines of code written for that one printed form.

In two weeks of calls, three more sheets came up:

- **Salvage bale log.** Weights are written on cardboard with a marker, then copied to a paper sheet. Loading a truck means finding 39 bales by hand.
- **Friday inventory count.** The warehouse counts every container each week with a notepad.
- **Timesheets.** One Goodwill pays about $1,000 a day for people to hand enter them.

Writing a parser per sheet does not scale to the hundreds of forms across 150 Goodwills. Clipboard reads any sheet with no code per sheet.

## What it does

1. A manager opens Clipboard on a phone or store tablet and taps **Take photo of a sheet**.
2. AI reads the photo. If the team has sent this kind of sheet before, the AI uses the same fields and columns. If not, the AI proposes a name, fields and columns, and Clipboard remembers them.
3. The **Check the sheet** page shows the photo above the values. Values the AI was not sure of say Check. Values the AI could not read are empty and must be set. The manager fixes what is wrong and taps **I confirm this sheet**.
4. Each kind of sheet has a data page with a CSV download and a live CSV link that Power BI or Excel can load.

The manager never counts or types unless the AI got something wrong.

## Goals

- Photo to confirmed data in under 2 minutes, with no setup and no training.
- Any hand-filled sheet with fields and a table: tallies, logs, counts, timesheets, checklists.
- Data a dashboard can trust: a person confirms every sheet, the photo is kept as proof, and Clipboard records how many values the person fixed.

## Not goals for this version

- Login, roles and one workspace per Goodwill. This version is one open demo workspace.
- Editing a sheet after it is sent. Same rule as Donor Counts.
- A live camera view with corner guides, offline sending, and pushing to Power BI. The CSV link covers Power BI for now.
- Blocking a second sheet for the same store and day. Clipboard warns and lets the manager decide, because a bale log can have two sheets a day.

## What would make it a failure

- The AI guesses and the manager can't tell. So unreadable values come back empty, never as a made-up number.
- The manager has to set anything up before the first photo.
- Wrong data reaches a dashboard without a person seeing the photo next to it.

## Approaches considered

1. **One on-device parser per sheet (Donor Scan's way).** Free per read, works offline, and exact on its own form. Each new form takes days of code and a photo test set.
2. **A form builder.** An admin defines each sheet's columns, then AI fills them in. Columns are predictable. The setup step is where store tools die.
3. **AI reads the photo and learns the sheet on first sight. Picked.** No setup and no code per sheet. It costs a few cents per photo and needs a person to confirm, which Donor Counts already requires.

Donor Scan's parser stays the better choice for the donor tally sheet itself. Clipboard is for every other sheet.

## How it is built

- **One server file on Bun with no packages** (`src/server.ts`) and one page (`src/client.html`). Storage is one SQLite file and a photos folder on a Railway volume. This follows the zero-package server in `explore` and Thriftly's first SQLite backend.
- **The read** is one call to the Anthropic Messages API (`claude-sonnet-5-5`) with the photo, the list of known sheets, and a forced tool call so the answer is always the same JSON shape. For each tally row the AI must count out loud before it gives the number.
- **Two kinds of doubt.** `sure: false` means "I read 14 but check it". `null` means "I can't read it". The manager must settle every `null` before confirm turns on.
- **Trust.** The server keeps what the AI read next to what the person confirmed and counts the difference as Fixed. Fixed per sheet is the accuracy measure, the same guardrail as "hours changed" in the Donor Counts brief.
- **Cost ceiling.** 150 AI reads a day, then the app says to try tomorrow.
- **Hosting.** A Railway Function in the `rally` project, because this cloud session could not create a GitHub repo. The function source is this repo's `dist/function.ts`. The AI key is the project's shared `ANTHROPIC_API_KEY`, used by reference.

The API is in [contract.md](contract.md).

## Left for later, in order

1. Fold it into Thriftly Manager for login, stores and roles. Until then, no sheet with personal details should go in.
2. Run the 26 real donor tally photos in `donortally-ui/tally-variants` through Clipboard and compare with the on-device parser.
3. Corrections that go to one named person, as Marion Goodwill asked.
4. Days missing a sheet, per store and kind of sheet.
