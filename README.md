# drazen

Set up [Drazen](https://drazen.ai) — Instagram comment-to-DM automation —
inside your AI agent with one command:

```bash
npx -y drazen-ai@latest init
```

It installs the skills, then opens your browser to sign in or create your
account on app.drazen.ai (Google or email). You check the code on the page
matches the one in your terminal and approve. Nothing is typed in the
terminal, and an existing account is linked, never duplicated.

Works with Claude Code, Codex, Cursor, Gemini CLI and any agent that reads
the Agent Skills standard. After setup, just talk: "put a comment-to-DM
automation on my last post" and your agent handles it with Drazen's skills.

## What init installs

It prints every path before writing anything (`--dry-run` stops there):

- Drazen skills into `~/.claude/skills/` and `~/.agents/skills/`
- The CLI itself into `~/.drazen/cli/`
- Your sign-in in `~/.drazen/config.json` (owner-only permissions)

**Optional:** a small local hook that tells your agent your Drazen status at
the start of each chat. It never touches the network and never blocks
anything, but it edits your agent's settings, so it is opt-in: answer yes
when init asks, pass `--hooks`, or run `npx -y drazen-ai hooks on` later.
Settings files are backed up first and merged, never overwritten. Codex
users run `/hooks` once inside Codex to switch it on.

Want a plain `drazen` command? `npm i -g drazen-ai`. Otherwise prefix
commands with `npx -y drazen-ai`.

Sign-ins expire after 90 days without use. `npx -y drazen-ai logout` signs a
machine out, and resetting your password signs every machine out.

## Privacy

On sign-in we send which agent you use, your operating system
and the Drazen version. We never send your prompts, your files or your
keys. Ask us to delete your data any time: https://drazen.ai/privacy

## Pricing

Free for one Instagram account, with no card: one live automation and 30 DMs
a rolling 30 days.

Pro is $59.99 a year (about $5 a month) and covers two Instagram accounts,
with no DM cap. Three accounts $89.99, four $119.99, five $149.99.

There is an iPhone app too: https://apps.apple.com/app/drazen/id6828881919

## Uninstall

```bash
npx -y drazen-ai uninstall
```

Removes everything Drazen added, and only that.
