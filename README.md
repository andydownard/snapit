# Clipboard

Take a photo of any paper sheet a store fills out by hand. AI reads it, a person checks it against the photo, and the rows are ready for Power BI.

Live demo: https://clipboard-production-64442acf.up.railway.app

Clipboard is the general version of Donor Scan. Donor Scan reads one printed form with code written for that form. Clipboard reads any form and learns its columns the first time it sees one. Read [docs/design.md](docs/design.md) for the why and the choices.

## How it works

1. The manager taps **Take photo of a sheet**.
2. The server sends the photo to the AI with the list of sheets the team already uses. The AI answers with the sheet it matched, or a new sheet's fields and columns, and every value.
3. **Check the sheet** shows the photo above the values. The main button walks the manager through each value the AI was unsure of, then becomes **I confirm this sheet**.
4. Each kind of sheet has a CSV download and a live CSV link for Power BI or Excel.

The server keeps what the AI read next to what the person confirmed. The difference is the **Fixed** count on each sent sheet.

## Run it

```sh
bun test                                   # 7 tests, no network
ANTHROPIC_API_KEY=... bun src/server.ts    # the app on http://localhost:3000
```

Open `src/client.html?mock=1` in a browser to see every screen with fake data and no server.

## Files

| File | What it is |
| --- | --- |
| `src/server.ts` | The whole server: storage, the AI read, the rules that turn an AI answer into trusted rows, CSV. No packages. |
| `src/client.html` | The whole phone page. Plain HTML, CSS and JavaScript. |
| `docs/contract.md` | The API both files follow. |
| `docs/design.md` | Why Clipboard exists and what was decided. |
| `test/server.test.ts` | Tests for the rules that guard the data. |
| `scripts/build.ts` | Puts the page inside the server file to make `dist/function.ts`. |
| `scripts/make_samples.py`, `samples/` | Test photos of four kinds of sheet, with the right answers in `samples/answers.json`. |
| `scripts/eval.py` | Reads the test photos on a running server and compares with the right answers. It also loads the demo samples. |

## Deploy

**Today.** Clipboard runs as a Railway Function named `clipboard` in the `rally` project, with a volume at `/data`. Run `bun run build` and set the function's source to `dist/function.ts`.

**Once this repo is on GitHub.** Connect the repo as the service's source and set the start command to `bun src/server.ts`. Keep the volume. Nothing else changes.

## Settings

| Variable | What it does | Default |
| --- | --- | --- |
| `ANTHROPIC_API_KEY` | The AI key. On Railway it points at the project's shared key. | none |
| `DATA_DIR` | Where the database and photos live. | `./data` |
| `CLIPBOARD_MODEL` | The AI model. | `claude-sonnet-5-5` |
| `CLIPBOARD_EFFORT` | How hard the AI thinks: low, medium or high. | `low` |
| `CLIPBOARD_EXTRA_RULES` | More reading rules, added to the prompt without a new deploy. | none |
| `DAILY_READS` | The most AI reads in one day. | `150` |
| `CLIPBOARD_TZ` | The stores' time zone, for "today". | `America/New_York` |
| `SEED_OPEN` | Set to `1` only while loading sample photos or testing. | off |

## Not done yet

There is no login. The demo is one open workspace, so do not send a sheet with personal details. The full list is at the end of [docs/design.md](docs/design.md).
