# Snap It design

Written Dec 2, 2026. Andy asked for a generic tool that transcribes what Goodwill runs on clipboards, with no questions asked. He then named its address, snapit.thriftly.com, and asked for the Thriftly design system, more features, and more reviewers. Every other choice below is Claude's call.

## Why

Goodwill stores run on paper. Donor Scan proved that the cheapest reliable data source is the paper the store already fills out. A manager photographs the donor tally sheet and confirms what was read. Donor Scan reads one sheet. Its parser is 984 lines of code written for that one printed form.

In two weeks of calls, three more sheets came up.

- **Salvage bale log.** Weights are written on cardboard with a marker, then copied to a paper sheet. Loading a truck means finding 39 bales by hand.
- **Friday inventory count.** The warehouse counts every container each week with a notepad.
- **Timesheets.** One Goodwill pays about $1,000 a day for people to hand enter them.

Writing a parser per sheet does not scale to the hundreds of forms across 150 Goodwills. Snap It reads any sheet with no code per sheet.

## What it does

1. A manager opens Snap It on a phone or store tablet and taps **Take photo of a sheet**.
2. AI reads the photo. If the team has sent this kind of sheet before, the AI uses the same fields and columns. If not, the AI proposes a name, fields and columns, and Snap It remembers them.
3. The check screen shows the photo above the values. The main button walks the manager through each value that needs a check. Then it becomes the confirm button.
4. Each kind of sheet has a Data page and a Log page. Both offer a CSV download and a live CSV link that Power BI or Excel can load.
5. Each sent sheet has a proof page with the photo, the values, and what the AI first read.

The manager never counts or types unless something needs a check.

## Layout

- **Top bar.** Every page has the same one. Left is back, or the thriftly mark on the home page. The title is in the center, "Snap It" on the home page and the sheet name on other pages. Right holds one small action, the location on the home page and remove on a proof page.
- **Main button.** Every page has one, always in a bar fixed to the bottom of the screen.
  - Home. "Take photo of a sheet".
  - Check screen. "Check next, N left", then "I confirm as NAME, LOCATION".
  - Sheet pages. "Download CSV", with "Copy live link" beside it.
  - Reading error. "Try again" with "Cancel", or "Take the photo again".
- **Home page.** It lists the sheets, each with an icon for its kind (tally, checklist, printed form, log). Below the list, "How it works" shows three numbered picture steps that carry one example sheet through. They are 1. Take a photo, 2. Check the numbers, 3. See the data. A workspace with no sheets shows only the steps.
- **Data page.** It shows the charts (totals each day for each location, a usual day, and sheets sent in the last 14 days) and a table of exact totals by day and location.
- **Log page.** It shows every sheet sent, newest first. Each row shows who sent it and when, and how many values they fixed by hand. Removed sheets are struck through, with who removed them and when. A row opens the proof page. A Data / Log control switches between the two pages.
- **Icons.** Heroicons 20 solid (MIT License, Tailwind Labs), plus one tally icon drawn for Snap It.

## Goals

- Photo to confirmed data in under 2 minutes, with no setup and no training.
- Any hand-filled sheet with fields and a table, such as tallies, logs, counts and checklists.
- Data a dashboard can trust. A person confirms every sheet, the photo is kept as proof, and the server keeps what the AI read next to what the person confirmed.

## Not goals for this version

- Login, roles and one workspace per Goodwill. This version is one open demo workspace.
- Editing a sheet after it is sent, as in Donor Counts. A wrong sheet can be removed and sent again.
- A live camera view with corner guides, offline sending, and pushing to Power BI. The CSV link covers Power BI for now.

## What would make it a failure

- The AI guesses and the manager can't tell. So unreadable values come back empty, never as a made-up number.
- The manager has to set anything up before the first photo.
- Wrong data reaches a dashboard without a person seeing the photo next to it.

## Approaches considered

1. **One on-device parser per sheet (Donor Scan's way).** Free per read and works offline. Each new form takes days of code and a photo test set.
2. **A form builder.** An admin defines each sheet's columns, then AI fills them in. Columns are predictable. The setup step is where store tools die.
3. **AI reads the photo and learns the sheet on first sight. Picked.** No setup and no code per sheet. It needs a connection and a person to confirm, which Donor Counts already requires. Cost per read is not measured yet. The reader logs the tokens for every read, so the cost can be worked out from the logs.

## What guards the numbers

A person confirming is the main guard. These checks back it up, because a person in a hurry taps through.

- **Two kinds of doubt from the AI.** `sure: false` means "I read 14 but check it". `null` means "I can't read it". The person must settle every one before the confirm button works.
- **Plus and minus.** They put the cursor in the box. They do not fill a value the AI could not read, and they do not clear a flag.
- **The written total.** When the paper has a total, the server compares it with the sum of the rows. If they do not match, the person must answer "The rows are right" before sending. The running total handles numbers typed with commas, such as 1,050.
- **The store on the paper.** When the paper names a different store than the one picked, the manager has to choose.
- **The date.** The server refuses a date after tomorrow. A date more than a week old needs a tap.
- **The range.** A number far outside what that store has sent before on the same kind of sheet needs a check, with the reason shown.
- **A second sheet for the same store and day** asks before it counts. The warning goes away when the person changes the date or the location.
- **Rows written in.** Rows written below the printed rows are called out as not in the sheet.
- **Same title, different form.** A photo joins a known sheet only when the AI matches it, or when the name and every label match. Columns are never paired by position.
- **Remove.** A sent sheet can be taken out of the data. The photo and the values are kept, and the log shows the sheet struck through with who removed it and when.
- **Proof.** The server keeps what the AI first read. The proof page shows it next to the confirmed values.

The check screen also protects the person's work.

- "Retake" asks before it throws the sheet away.
- A reload keeps the fixes already made. The phone holds them until the sheet is sent.
- Removing a row offers Undo.
- "Add row" and "Add a page" are buttons.

## How well it reads

**What was tested.** 26 computer-made stress photos of one form, the Donor Scan donor tally sheet. They are not real phone photos from stores. They do not cover other kinds of sheets. Each photo has 13 hourly counts, 338 in all.

**Reading rules that ship now.** Model `claude-opus-5-5` at low effort, one run on Dec 2, 2026.

- 23 of 26 photos read. Two failed because the AI gave no answer. One failed because the AI judged the photo unreadable.
- 285 of 299 hourly counts were right (95.3%). Counting the 3 photos that did not read as all wrong, 285 of 338 were right (84.3%).
- No wrong value was marked sure. 14 values were wrong, and all 14 were flagged for a check.
- 100 right values were also flagged. So the person checks about 4 in 10 values on these photos (114 of 299).
- 17 of 23 sheets were fully right. The date was right on 23 of 23.
- The median read took 13 seconds. The slowest took 20 seconds.

This run was made before the reader was changed to ask the AI up to 3 times. The failure count has not been measured again.

**Earlier reading rules.** Same model, two runs.

| | Run 1 | Run 2 |
| --- | --- | --- |
| Right, on photos read | 289 of 312 (92.6%) | 303 of 325 (93.2%) |
| Right, counting failed photos | 85.5% | 89.6% |
| Wrong values marked sure | 2 | 2 |

Each run marked 2 wrong values as sure. They were written zeros on one photo. 14 sheets were fully right in each run. The reading rules were changed after these runs to cover the misses.

**Other readers on the same photos, with the earlier rules.**

- `claude-haiku` got 70 to 74%.
- `claude-sonnet` refused every request.
- The Donor Scan parser got 189 of 338 (56%).

**Failed calls.** During testing about 1 call in 6 to the AI stopped with no answer (12 of about 74 calls). The reader now asks again, up to 3 tries.

**Not measured.** Accuracy on real store photos and on other kinds of sheets. Cost per read is not measured yet. The reader logs the tokens for every read, so the cost can be worked out from the logs.

## How it is built

- **One server file on Bun with no packages** (`src/server.ts`) and one page (`src/client.html`). Storage is one SQLite file and a photos folder on a Railway volume. This follows the zero-package server in `explore` and Thriftly's first SQLite backend.
- **The read** is one call to the Anthropic Messages API with the photo, the list of known sheets, and a tool schema so the answer always has the same shape. For each tally row the AI must list the marks it sees before it gives the number. If the AI gives no answer, the reader asks again, up to 3 tries. It logs the tokens used by every read.
- **The look** is the Thriftly design system. It uses forest green as the one accent, the system font, white cards on a light grey page, 8px corners, solid icons, and the Thriftly mark in the top bar.
- **Charts** are plain SVG drawn by the page, in Tufte's style. They have no gridlines and no legends, labels sit on the data, and small multiples share one scale.
- **Demo data.** Demo numbers are labeled as made up. The site is a demo, not a trial.
- **Cost ceiling.** The cap is 150 AI reads a day, and 40 in 10 minutes from one address. Then the app says to try later.
- **Hosting.** It is live at https://snapit.thriftly.com (domain verified Dec 2, 2026). It runs as a Railway Function in the `rally` project, as the service `clipboard`, with the volume at `/data`. The AI key is the project's shared `ANTHROPIC_API_KEY`, used by reference. `bun run build` makes `dist/function.ts`, which must stay under 96,000 bytes. It is about 91,400 bytes now. The code is not on GitHub yet.

The API is in [contract.md](contract.md).

## How it was reviewed

- **Expert panel, on the first version.** A Goodwill vice president of donated goods retail, a staff designer of mobile tools for store workers, and a staff engineer for AI document reading each gave their top 5 fixes. Most of the checks under "What guards the numbers" came from them. So did the one-line rows on the check screen, zoom in place, "Try again" that keeps the photo, and the test on Donor Scan's photos.
- **Red team, on the revised version.** A skeptical Goodwill CFO, a security engineer who distrusts the design, and a store manager at closing time.
- **Store manager review.** It led to the check screen changes above. These include plus and minus that do not fill values, the retake question, fixes that survive a reload, Undo, comma handling, written-in rows and the date limit.
- **Finance review.** It led to the required answer when the written total does not match, removed sheets that stay in the log, the token log for every read, and demo numbers labeled as made up.

## Known limits

- No login. Anyone with the link can see and send. It is a demo workspace only.
- It uses the project's shared AI key, with a cap of 150 reads a day.
- No private workspaces for each organization.
- No second person re-keys a sample of sheets to measure accuracy in real use.
- No page to manage the kinds of sheets.
- Accuracy is not measured on real store photos or on other kinds of sheets.

## Left for later, in order

1. Login, stores and roles, by folding Snap It into Thriftly Manager. Until then no sheet with personal details should go in, and timesheets stay out.
2. Its own AI key with a spend limit, instead of the shared one.
3. A test on real photos from real stores, one kind of sheet at a time.
4. A second person who re-keys a sample of sheets, to measure accuracy in real use.
5. Corrections that go to one named person, as Marion Goodwill asked.
