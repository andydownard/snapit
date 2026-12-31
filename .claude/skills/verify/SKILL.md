---
name: verify
description: Prove that a change to this repo works, before you say it is done or open a pull request. Works from a fresh clone, such as a Claude Code cloud session.
---

# Verify a change

## 1. Run the checks

```bash
bun test
bun run build
```

## Run it and look

```bash
bun src/server.ts   # http://localhost:3000, health check at /health
```

Reading a photo needs `ANTHROPIC_API_KEY`. Without it, open `src/client.html?mock=1` to see every screen with fake data.

## Rules

- Never use production keys, databases or phone numbers here. If a check needs one, say that you skipped it.
- If a check fails, find out whether it also fails on `main`, and say so.
- Report which commands you ran and what they printed. A push to `main` goes live on Railway, so open a pull request instead.
