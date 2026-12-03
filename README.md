# Snap It

Take a photo of any paper sheet a store fills out by hand. AI reads it, a person checks it against the photo, and the numbers show up as charts, a log and rows for Power BI.

Live demo at https://snapit.thriftly.com. It is a demo workspace with no login. Its sample numbers are labeled as made up.

Snap It is the general version of Donor Scan. Donor Scan reads one printed form with code written for that form. Snap It reads any form and learns its columns the first time it sees one. Read [docs/design.md](docs/design.md) for the why, the choices, and how well it reads.

## How it works

Every page has the same top bar and one main button in a bar fixed to the bottom of the screen.

1. The home page lists the sheets, each with an icon for its kind (tally, checklist, printed form, log). Below the list, "How it works" shows three picture steps. The manager taps **Take photo of a sheet**.
2. The server sends the photo to the AI with the list of sheets the team already uses. The AI answers with the sheet it matched, or a new sheet's fields and columns, and every value.
3. The check screen shows the photo above the values. The main button reads "Check next, N left" and walks the manager through each value that needs a check. Then it becomes "I confirm as NAME, LOCATION".
4. Each kind of sheet has two pages, switched by a Data / Log control. Data shows charts and a table of exact totals by day and location. Log lists every sheet sent, newest first. Both pages have **Download CSV** and **Copy live link** for Power BI or Excel.
5. A log row opens a proof page with the photo, the values, and what the AI first read.

## What guards the numbers

- A person confirms every sheet next to its photo.
- The AI marks values it is unsure of and leaves unreadable values empty. Each one must be settled before sending. The plus and minus buttons never fill an unreadable value.
- When the total written on the sheet does not match the rows, the person must answer "The rows are right" before sending.
- The server checks the store on the paper against the store picked, the date, and numbers far outside what that store has sent before. It refuses a date after tomorrow.
- A second sheet for the same store and day asks before it counts.
- A sent sheet can be removed. Its photo and values are kept, and the log shows it struck through with who removed it and when.
- The reader logs the tokens used by every read.

## Run it

```sh
bun test                                   # 34 tests, no network
ANTHROPIC_API_KEY=... bun src/server.ts    # the app on http://localhost:3000
```

Open `src/client.html?mock=1` in a browser to see every screen with fake data and no server.

## Files

| File | What it is |
| --- | --- |
| `src/server.ts` | The whole server. It holds storage, the AI read, the checks that turn an AI answer into trusted rows, and CSV. No packages. |
| `src/client.html` | The whole phone page. Plain HTML, CSS and JavaScript. |
| `docs/contract.md` | The API both files follow. |
| `docs/design.md` | Why Snap It exists, what was decided, and what was measured. |
| `test/server.test.ts` | Tests for the rules that guard the data. |
| `scripts/build.ts` | Packs the page into the server file to make `dist/function.ts`, one file that runs anywhere Bun does. |
| `Dockerfile` | Builds that one file and runs it. |
| `scripts/eval_donor_scan.py` | Scores the reader on the 26 Donor Scan test photos. |
| `scripts/make_samples.py`, `samples/` | Clean sample photos of four kinds of sheet, with the right answers in `samples/answers.json`. |
| `scripts/eval.py` | Reads the sample photos on a running server. It also loads the demo samples. |

## Deploy

Snap It runs on Railway, in the `rally` project, as the service `clipboard`, with a volume at `/data`. The custom domain snapit.thriftly.com was verified on Dec 2, 2026.

**Today** the service is a Railway Function. Run `bun run build` and set the function's source to `dist/function.ts`. The file must stay under 96,000 bytes. It is about 91,400 bytes now.

**The code is not on GitHub yet.** Once it is, connect the repo as the service's source. Railway builds the `Dockerfile` and deploys on every push to main. Set the start command to `bun dist/function.ts` and the health check to `/health`. Keep the volume.

## Settings

| Variable | What it does | Default |
| --- | --- | --- |
| `ANTHROPIC_API_KEY` | The AI key. On Railway it points at the project's shared key. | none |
| `DATA_DIR` | Where the database and photos live. | `./data` |
| `SNAPIT_MODEL` | The AI model. | `claude-opus-5-5` |
| `SNAPIT_EFFORT` | How hard the AI thinks, low, medium or high. | `low` |
| `SNAPIT_EXTRA_RULES` | More reading rules, added to the prompt without a new deploy. | none |
| `DAILY_READS` | The most AI reads in one day. | `150` |
| `SNAPIT_TZ` | The stores' time zone, for "today". | `America/New_York` |
| `SEED_OPEN` | Set to `1` only while loading sample photos or scoring the reader. | off |

## Not done yet

- There is no login. Anyone with the link can see and send. Do not send a sheet with personal details.
- Snap It uses the project's shared AI key, with a cap of 150 reads a day.
- There are no private workspaces for each organization.
- No second person re-keys a sample of sheets to measure accuracy in real use.
- There is no page to manage the kinds of sheets.
- Accuracy is not measured on real store photos or on other kinds of sheets. See [docs/design.md](docs/design.md).

## Credits

Icons are Heroicons 20 solid (MIT License, Tailwind Labs), plus one tally icon drawn for Snap It.
