# Snap It

Take a photo of any paper sheet a store fills out by hand. AI reads it, a person checks it against the photo, and the numbers show up as charts and as rows for Power BI.

Live: https://clipboard-production-64442acf.up.railway.app, and https://snapit.thriftly.com once its two DNS records are in Cloudflare.

Snap It is the general version of Donor Scan. Donor Scan reads one printed form with code written for that form. Snap It reads any form and learns its columns the first time it sees one. Read [docs/design.md](docs/design.md) for the why, the choices, and how well it reads.

## How it works

1. The manager taps **Take photo of a sheet**.
2. The server sends the photo to the AI with the list of sheets the team already uses. The AI answers with the sheet it matched, or a new sheet's fields and columns, and every value.
3. The check screen shows the photo above the values. The main button walks the manager through each value that needs a check, then becomes the confirm button.
4. Each kind of sheet has a page with charts, the sheets sent, a CSV download and a live CSV link for Power BI or Excel.
5. Each sent sheet has a proof page with the photo, the values, and every value a person changed.

## What guards the numbers

- A person confirms every sheet next to its photo.
- The AI marks values it is unsure of and leaves unreadable values empty. Each one must be settled before sending.
- The server checks the total written on the paper against the rows, the store on the paper against the store picked, the date, and numbers far outside what that store has sent before.
- A second sheet for the same store and day asks before it counts.
- A sent sheet can be removed. Its photo and values are kept and marked removed.

## Run it

```sh
bun test                                   # 32 tests, no network
ANTHROPIC_API_KEY=... bun src/server.ts    # the app on http://localhost:3000
```

Open `src/client.html?mock=1` in a browser to see every screen with fake data and no server.

## Files

| File | What it is |
| --- | --- |
| `src/server.ts` | The whole server: storage, the AI read, the checks that turn an AI answer into trusted rows, CSV. No packages. |
| `src/client.html` | The whole phone page. Plain HTML, CSS and JavaScript. |
| `docs/contract.md` | The API both files follow. |
| `docs/design.md` | Why Snap It exists, what was decided, and what was measured. |
| `test/server.test.ts` | Tests for the rules that guard the data. |
| `scripts/build.ts` | Packs the page into the server file to make `dist/function.ts`, one file that runs anywhere Bun does. |
| `Dockerfile` | Builds that one file and runs it. |
| `scripts/eval_donor_scan.py` | Scores the reader on Donor Scan's 26 test photos. This is the number to quote. |
| `scripts/make_samples.py`, `samples/` | Clean sample photos of four kinds of sheet, with the right answers in `samples/answers.json`. |
| `scripts/eval.py` | Reads the sample photos on a running server. It also loads the demo samples. |

## Deploy

Snap It runs on Railway, in the `rally` project, as the service `clipboard`, with a volume at `/data`.

**Today** the service is a Railway Function. Run `bun run build` and set the function's source to `dist/function.ts`.

**Once this repo is on GitHub**, connect it as the service's source. Railway builds the `Dockerfile` and deploys on every push to main. Set the start command to `bun dist/function.ts` and the health check to `/health`. Keep the volume.

## Settings

| Variable | What it does | Default |
| --- | --- | --- |
| `ANTHROPIC_API_KEY` | The AI key. On Railway it points at the project's shared key. | none |
| `DATA_DIR` | Where the database and photos live. | `./data` |
| `SNAPIT_MODEL` | The AI model. | `claude-opus-5-5` |
| `SNAPIT_EFFORT` | How hard the AI thinks: low, medium or high. | `low` |
| `SNAPIT_EXTRA_RULES` | More reading rules, added to the prompt without a new deploy. | none |
| `DAILY_READS` | The most AI reads in one day. | `150` |
| `SNAPIT_TZ` | The stores' time zone, for "today". | `America/New_York` |
| `SEED_OPEN` | Set to `1` only while loading sample photos or scoring the reader. | off |

## Not done yet

There is no login. The demo is one open workspace, so anyone with the address can see, send and remove sheets. Do not send a sheet with personal details. The full list is at the end of [docs/design.md](docs/design.md).
