# Marketing folder

This folder holds the marketing plan for one maker's apps: where to post, each place's rules, what is
posted, and what is next. You are the coding agent (Claude Code, Codex, Cursor, Copilot, Gemini CLI or
similar). Work from the files here. The user makes the choices and clicks every Submit or Post button.

```text
AGENTS.md                this file: the procedure
channels/channels.json   one entry per place to post: url, submit url, rules with the date checked,
                         self-promo limits, account needs, title format, flair, image sizes, cadence
apps/<app>/plan.json     one app's plan: which channels, focus posts, status, links, due dates
apps/<app>/assets/       images and videos for that app (the dashboard lists them with their sizes)
posts/<app>/<channel>.md long post drafts (title on the first line, then the body)
.indiecrumb/key          the user's IndieCrumb API key. Never read it, print it, copy it, or commit it.
.indiecrumb/projects.json which IndieCrumb app each app reads (set in the dashboard's setup card)
.indiecrumb/accounts.json the user's marketing logins per channel (see "Log in to a channel")
```

## Start

When the user says "start":

1. Run `npm start` in this folder as a background process and keep it running.
2. It prints one link with a one-time token (`http://127.0.0.1:5299/?t=...`). Open that link in the browser.
   Never post the link anywhere else. A new start makes a new token.
3. On the first run the dashboard shows a setup card for the IndieCrumb key. Tell the user to follow the
   card. The user pastes the key into the card; never ask for the key in chat and never type it yourself.
4. If the user has no app yet, ask for the app's name and its website, then make `apps/<id>/plan.json`:
   `{ "app": "<id>", "name": "<App Name>", "site": "https://<website>/", "channels": {} }`. The id is
   lowercase letters, digits and dashes. The dashboard finds the app icon on `site` (or set `"icon"` to a file
   in `apps/<id>/assets/`) and builds each channel's tracked link from it: `<site>?ref=<channel id>`.

## Pick channels

1. Ask what the app is, who it is for, and which platform it runs on.
2. Read `channels/channels.json`. Suggest 10 to 20 places that fit, in this order: free directories first
   (permanent links, low risk), then the right subreddits, then launch sites, then publications.
3. The user ticks channels in the dashboard (step 1). Each ticked channel is a row in `plan.json`.
4. Star 1 to 3 focus channels. Each gets its own hand-written post. Every other channel follows one focus
   post with the changes its rules need (title format, flair, image size, no links).

## Write and post

1. Before you post anywhere, read that channel's `rules` and `checked` date. If `checked` is older than
   30 days or empty, read the channel's own rules page again and update the entry and its `checked` date.
   Never guess a rule.
2. Write the focus post in the dashboard's Plan step (or in `posts/<app>/<channel>.md` for a long one).
   Show it to the user and wait for an OK.
3. Open the channel's `submit_url` with your browser tool. Fill every field and upload the assets.
4. Stop there. The user reads the filled form and clicks Submit or Post. Never click it yourself.
   On Reddit, never post, comment or vote on your own, ever: Reddit bans automated posting outside its
   API, and one ban can end the account.
5. After the user posts, set the row's status to `posted`, the post link, and the posted date. Set `due` to
   the day of the next step (for example "answer comments" tomorrow). The dashboard sends a desktop alert
   on that day while it is open.
6. Directories go `signed-up`, `submitted`, then `live` (or `rejected`). Put the listing page in `url` and
   the day it was sent or went live in `posted`. Every link you post or submit is the tracked link.

## Log in to a channel

`.indiecrumb/accounts.json` holds a list of logins per channel id. Each login has `id`, `label`, `login_url`,
`user`, `password`, `notes`, and `main`. The user fills it in the dashboard. Only this folder's owner can read
the file; git ignores it.

- Read the channel's logins only when you must log in; pick the one whose `label` fits the task, or ask. Never print, copy, log, or commit a password.
- Normal (marketing) accounts: log in with your own browser tool, using `login_url`, `user`, and `password`.
- Main accounts (`main: true`, and always GitHub, X/Twitter, YouTube, Instagram, LinkedIn): never log in.
  They have no saved password. Run `open <login_url or the channel url>` (macOS opens the user's default
  browser), tell the user what to do there, and wait. Reddit is main only when the user marks it so; use the
  separate marketing Reddit account for everything else.

## Browser

Use whatever browser tool you already have. Known tools:

- Ego Lite (best fit): a free Chromium browser built for agents. It uses the user's own logins in a
  separate space, so forms open already signed in. Download: https://lite.ego.app/ (macOS, Windows;
  source: https://github.com/citrolabs/ego-lite). After install, the user finishes onboarding once.
- Claude in Chrome: the Claude browser extension in the user's Chrome.
- Playwright MCP: `npx @playwright/mcp@latest` as an MCP server. It starts a clean browser with no logins.
- Codex computer use: Codex's own browser and screen control.

If the user has none of these, or the forms keep asking for logins, strongly suggest Ego Lite: say what it
does in one line, give the download link, and wait while the user installs it and finishes onboarding.

## Plan file shape

```json
{ "app": "myapp", "name": "My App", "site": "https://myapp.example/", "icon": "icon.png",
  "channels": { "r-macapps": {
  "in": true, "focus": true, "follows": "<focus channel id>",
  "status": "not-started|draft|previewed|signed-up|submitted|posted|live|rejected|skipped",
  "url": null, "posted": "YYYY-MM-DD", "due": "YYYY-MM-DD", "next": "free text",
  "post": { "title": "", "body": "" } } } }
```

Only focus rows carry `post`; other rows carry `follows`. Keep keys sorted and drop empty fields, like the
dashboard does.

## IndieCrumb (hosted)

The files here are free and stay on this Mac. IndieCrumb, the hosted service, adds what must be online:
visits and buys per channel (`?ref=<channel id>` on your links), post scores, and one inbox for comments.
The user's personal API key in `.indiecrumb/key` (made in IndieCrumb > Account > API keys) lets the
dashboard read them. It reaches only the apps the user's IndieCrumb account can open. After the key, the
setup card asks which IndieCrumb app each folder in `apps/` reads; that choice lives in
`.indiecrumb/projects.json`. Only the dashboard's local server reads these files.

The hosted dashboard is the superset: every local feature is also there, as a remote control of this kit.
Online-only features (summaries, counts across channels, scores, the inbox) never go into the local dashboard.

## Rules

- The user clicks every Submit and Post. You fill forms; you never send them.
- Never read, print, or commit `.indiecrumb/key`. It is in `.gitignore`.
- One fact per rule line in `channels.json`, with the source URL and the date checked.
- Keep files in the current state. Git keeps the history.
