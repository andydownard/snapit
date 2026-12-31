# Snap It

Take a photo of a paper sheet, let AI read it, and have a person check it against the photo. [README.md](README.md) explains how it works. [docs/design.md](docs/design.md) gives the reasons, and [docs/contract.md](docs/contract.md) is the API that both files follow.

## Commands
test: `bun test` · build: `bun run build` · run: `bun src/server.ts` (http://localhost:3000)

Before you call a change done, follow `.claude/skills/verify/SKILL.md`.

## Rules
- A person confirms every sheet next to its photo. Never add a path that saves numbers without that step.
- Leave unreadable values empty. Never fill in a guess.
- Never delete a sent sheet's photo or values. Removing a sheet only marks it as removed.
- The server uses no packages. Keep it that way.

## Deploys
Railway deploys every push to `main` to https://snapit.thriftly.com (project `rally`, service `clipboard`). The volume at `/data` holds the database and the photos. Never remove it.
