# Snap It design

Written Dec 2, 2026. Andy asked for a generic tool that transcribes what Goodwill runs on clipboards, with no questions asked. He then named its address, snapit.thriftly.com, and asked for the Thriftly design system, more features, and more reviewers. Every other choice below is Claude's call.

## Why

Goodwill stores run on paper. Donor Scan proved that the cheapest reliable data source is the paper the store already fills out: a manager photographs the donor tally sheet and confirms what was read. Donor Scan reads one sheet. Its parser is 984 lines of code written for that one printed form.

In two weeks of calls, three more sheets came up:

- **Salvage bale log.** Weights are written on cardboard with a marker, then copied to a paper sheet. Loading a truck means finding 39 bales by hand.
- **Friday inventory count.** The warehouse counts every container each week with a notepad.
- **Timesheets.** One Goodwill pays about $1,000 a day for people to hand enter them.

Writing a parser per sheet does not scale to the hundreds of forms across 150 Goodwills. Snap It reads any sheet with no code per sheet.

## What it does

1. A manager opens Snap It on a phone or store tablet and taps **Take photo of a sheet**.
2. AI reads the photo. If the team has sent this kind of sheet before, the AI uses the same fields and columns. If not, the AI proposes a name, fields and columns, and Snap It remembers them.
3. The check screen shows the photo above the values. The main button walks the manager through each value that needs a check. Then it becomes the confirm button.
4. Each kind of sheet has a page with charts, the sheets sent, a CSV download and a live CSV link that Power BI or Excel can load.
5. Each sent sheet has a proof page: the photo, the values, and every value a person changed after the AI read it.

The manager never counts or types unless something needs a check.

## Goals

- Photo to confirmed data in under 2 minutes, with no setup and no training.
- Any hand-filled sheet with fields and a table: tallies, logs, counts, checklists.
- Data a dashboard can trust: a person confirms every sheet, the photo is kept as proof, and the server keeps what the AI read next to what the person confirmed.

## Not goals for this version

- Login, roles and one workspace per Goodwill. This version is one open demo workspace.
- Editing a sheet after it is sent. Same rule as Donor Counts. A wrong sheet can be removed and sent again.
- A live camera view with corner guides, offline sending, and pushing to Power BI. The CSV link covers Power BI for now.

## What would make it a failure

- The AI guesses and the manager can't tell. So unreadable values come back empty, never as a made-up number.
- The manager has to set anything up before the first photo.
- Wrong data reaches a dashboard without a person seeing the photo next to it.

## Approaches considered

1. **One on-device parser per sheet (Donor Scan's way).** Free per read and works offline. Each new form takes days of code and a photo test set.
2. **A form builder.** An admin defines each sheet's columns, then AI fills them in. Columns are predictable. The setup step is where store tools die.
3. **AI reads the photo and learns the sheet on first sight. Picked.** No setup and no code per sheet. It costs a few cents per photo, needs a connection, and needs a person to confirm, which Donor Counts already requires.

## What guards the numbers

A person confirming is the main guard. These checks back it up, because a person in a hurry taps through.

- **Two kinds of doubt from the AI.** `sure: false` means "I read 14 but check it". `null` means "I can't read it". Every one must be settled before the confirm button works.
- **The written total.** When the paper has a total, the server compares it with the sum of the rows and the check screen says whether they match.
- **The store on the paper.** When the paper names a different store than the one picked, the manager has to choose.
- **The date.** A date in the future or more than a week old needs a tap.
- **The range.** A number far outside what that store has sent before on the same kind of sheet needs a check, with the reason shown.
- **A second sheet for the same store and day** asks before it counts.
- **Same title, different form.** A photo joins a known sheet only when the AI matches it, or when the name and every label match. Columns are never paired by position.
- **Remove.** A sent sheet can be taken out of the data. The photo and the values are kept and marked removed.
- **Proof.** The server keeps what the AI first read. The proof page shows each value a person changed.

## How well it reads

Measured on Dec 2, 2026 on Donor Scan's own test set: 26 photos of the Donor Count Sheet made to stress a reader, with different pens, mark styles, tilt, shadows, cross-outs and long strokes (`front-end/apps/donortally-ui/tally-variants`, scored by the rules in its `crop.md`).

| | Snap It, `claude-opus-5-5`, low effort | Donor Scan's parser |
| --- | --- | --- |
| Hours exactly right | 303 of 325 on the 25 photos it read (93%) | 189 of 338 (56%) |
| Mean error per hour | 0.15 to 0.20 | 1.3 |
| Photos it would not read | 1, blurred in dim light. It asked for a retake. | 0 |
| Wrong values it flagged for a check | 20 of 22 | does not flag |
| Time per photo | about 12 seconds | instant, on the phone |

Two runs gave 93% both times. The misses are systematic, not random: the same hours were wrong in both runs. So a second read would catch little, and Snap It does not do one. The two wrong values it did not flag were written zeros read as blank. The reading rules were changed after this run to cover the misses it found: counts taken from margin totals, written zeros, "pass" bars, last box numbers and dense tally groups.

The smallest model, `claude-haiku-5-5`, got 70 to 74% on the same photos at the same speed. `claude-sonnet-5-5` refused every request with this prompt, so the default is opus.

On the 9 computer-made sample photos in `samples/` every model scores 99%. That number says little, because those photos are clean.

Not tested yet: real handwriting from real stores.

## How it is built

- **One server file on Bun with no packages** (`src/server.ts`) and one page (`src/client.html`). Storage is one SQLite file and a photos folder on a Railway volume. This follows the zero-package server in `explore` and Thriftly's first SQLite backend.
- **The read** is one call to the Anthropic Messages API with the photo, the list of known sheets, and a tool schema so the answer always has the same shape. For each tally row the AI must list the marks it sees before it gives the number.
- **The look** is the Thriftly design system: forest green as the one accent, the system font, white cards on a light grey page, 8px corners, solid icons, and the Thriftly wordmark in the header.
- **Charts** are plain SVG drawn by the page, in Tufte's style: no gridlines, no legends, labels on the data, small multiples on one scale.
- **Cost ceiling.** 150 AI reads a day, and 40 in 10 minutes from one address. Then the app says to try later.
- **Hosting.** Railway, in the `rally` project, with the volume at `/data`. The AI key is the project's shared `ANTHROPIC_API_KEY`, used by reference.

The API is in [contract.md](contract.md).

## How it was reviewed

- **Expert panel, on the first version.** A Goodwill vice president of donated goods retail, a staff designer of mobile tools for store workers, and a staff engineer for AI document reading each gave their top 5 fixes. All of the checks under "What guards the numbers" except the first came from them. So did the one-line rows on the check screen, zoom in place, "Try again" that keeps the photo, and the test on Donor Scan's photos.
- **Red team, on the revised version.** A skeptical Goodwill CFO, a security engineer who distrusts the design, and a store manager at closing time.

## Left for later, in order

1. Login, stores and roles, by folding Snap It into Thriftly Manager. Until then no sheet with personal details should go in, and timesheets stay out.
2. Its own AI key with a spend limit, instead of the shared one.
3. A test on real photos from real stores, one kind of sheet at a time.
4. Corrections that go to one named person, as Marion Goodwill asked.
