# IndieCrumb Marketing Kit

A marketing folder for indie apps that your coding agent runs. It holds a list of 118 places to post
(directories, subreddits, launch sites, forums), a plan per app, and a small local dashboard to tick
channels, write one focus post, and track what is posted and what is due.

Your agent (Claude Code, Codex, Cursor) reads `AGENTS.md` in the folder and does the work: it picks
channels, writes drafts, and fills submit forms. You click every Submit and Post yourself.

## Start

```sh
npx create-indiecrumb-marketing my-marketing
cd my-marketing
```

Open the folder with your agent and say "start". Or run `npm start` and open the link it prints.

## What is in the folder

```text
AGENTS.md               what the agent does, step by step
channels/channels.json  the places to post, with their rules
apps/<app>/plan.json    your plan per app (ticked channels, posts, status, due dates)
apps/<app>/assets/      screenshots and videos for that app
posts/                  long drafts
.indiecrumb/key         your IndieCrumb key (0600, never committed)
```

## The dashboard

- Runs on `127.0.0.1` only. Each run prints a new link with a one-time token; other tabs and sites
  cannot read it.
- Turn on desktop alerts to get a notification when a post is due, while the dashboard is open.
- Files only, no account needed.

## IndieCrumb (optional, hosted)

[IndieCrumb](https://indiecrumb.samhq.app) adds what must run online: visits and buys per channel
(`?ref=<channel id>` links), post scores, and one inbox for comments. Make a personal API key in
IndieCrumb > Account > API keys, paste it into the dashboard's setup card, then pick the IndieCrumb app
for each app in this folder. The key reads only the apps your IndieCrumb account can open.

The hosted IndieCrumb dashboard is the superset: every local feature is also there, as a remote control of
this kit. Online-only features (summaries, counts across channels, scores, the inbox) never appear in the
local dashboard.

## Develop

```sh
npm install
npm run build   # dashboard into dist/
npm test        # key file and local guard tests
node bin/kit.js /path/to/new-folder
```

MIT License.
