# Community helper bot: help notes

These notes are everything the Telegram helper bot knows (D249). It answers only from them and from live checks.

- Plain English, short sections. Each `## heading` becomes one searchable piece, so a section must make sense on its own.
- Facts that change (reward amounts, free fees today, wallet state) come from live checks. Numbers written here are the usual defaults and the bot is told that live numbers win.
- A section whose heading ends in `(draft)` is skipped when loading. Use it for steps the owner has not confirmed.
- Never put secrets, private keys, internal wallet details or admin steps here. Everything here can be repeated in a public group.
- After editing, the notes reload on the next deploy (or run `pnpm kb:ingest` on the server).
