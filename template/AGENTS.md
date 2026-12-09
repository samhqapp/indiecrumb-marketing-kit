# Marketing folder

This folder holds the marketing plan for one maker's apps: where to post, each place's rules, what is
posted, and what is next. You are the coding agent (Claude Code, Codex, Cursor, Copilot, Gemini CLI or
similar). Work from the files here. The user makes the choices and clicks every Submit or Post button.

```text
AGENTS.md                this file: the procedure
channels/channels.json   one entry per place to post: url, submit url, rules with the date checked,
                         self-promo limits, account needs, title format, flair, image sizes, cadence
apps/<app>/plan.json     one app's plan: which channels, focus posts, status, links, due dates
apps/<app>/match.json    the AI match: a verdict per channel for this app (see "Match channels to the app")
apps/<app>/assets/       images and videos for that app (the dashboard lists them with their sizes)
apps/<app>/channels/<channel>/ the channel agent's folder: post.md (the final post, title on the first line,
                         then the body) and preview.png; the Plan step shows both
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
3. The user ticks channels in the dashboard (step 1), by hand or with "Pick for me" after a match (see
   "Match channels to the app"). Each ticked channel is a row in `plan.json`.
4. Star 1 to 3 focus channels. Each gets its own hand-written post. Every other channel follows one focus
   post with the changes its rules need (title format, flair, image size, no links).

## Match channels to the app

The dashboard's "Ask AI to match" button copies a prompt that sends you here. You write
`apps/<app>/match.json`; the dashboard reads it within a few seconds and its "Pick for me" menu ticks from it.
Never change `plan.json` in this step: the user picks.

1. Learn the app. Read `plan.json` (`name`, `site`), open the `site` and read the whole page, and read any
   README or LOG in `apps/<app>/`. Write down what it does, who it is for, the platform, and the price
   (free, one-time, subscription). Ask the user only when the site does not say.
2. For every channel in `channels/channels.json`, read its `content`, `type`, `members`, `self_promo`,
   `self_promo_note`, `rules`, `links_allowed`, `account_needs`, `cost`, and `checked`. Use the rules as
   written; never guess one. If `checked` is empty, say so in `why` and give at most `long-shot`.
3. Judge two things: does this place's audience want this kind of app, and do its rules let the maker post
   it as it is? Pick one verdict:
   - `great` (score 80-100): the audience wants exactly this app and the rules allow the maker to post it.
   - `good` (60-79): a fair fit, or a great fit with small changes (flair, title format, a link in a comment).
   - `long-shot` (30-59): it could work, but the fit is loose, the rules are strict or unclear, or it needs
     a paid step, karma, or an older account.
   - `skip` (0-29): self-promotion is banned, it is paid only with no clear payoff, the topic is wrong (a
     Windows sub for a Mac app), or the rules exclude the app (open source only, free apps only).
4. `why` is one plain line a 5-year-old gets: "Mac users who want a better Activity Monitor hang out here."
   `changes` lists what the user must change to post there, in plain lines ("Use the flair Developer
   Promotion"); leave it empty when nothing changes.
5. Write the file, keys sorted, one entry for every channel:

```json
{ "made": "YYYY-MM-DD",
  "app_summary": "2-3 plain lines: what the app does, who it is for, the price.",
  "channels": { "r-macapps": { "score": 90, "verdict": "great",
    "why": "One plain line.", "changes": ["One plain line per change."] } } }
```

Run it again when the app, its site, or `channels.json` changes.

## Write and post

0. Before any work on a channel, check whether we already posted there: the row's `status` and `url` in
   `plan.json`, and the live channel or profile itself (for example the app's own YouTube channel). Never
   post twice. A sibling channel is its own row: a YouTube video does not count as a YouTube Shorts post.
1. Before you post anywhere, read that channel's `rules` and `checked` date. If `checked` is older than
   30 days or empty, read the channel's own rules page again and update the entry and its `checked` date.
   Never guess a rule.
2. Write the post and save it as `apps/<app>/channels/<channel>/post.md` (title on the first line, then the
   body), with any preview image as `preview.png` beside it. The Plan step shows them; the user never types the post.
   Show it to the user and wait for an OK.
3. Open the channel's `submit_url` with your browser tool. Fill every field and upload the assets.
4. Stop there. The user reads the filled form and clicks Submit or Post. Never click it yourself, except
   for a scheduled post the owner approved.
   On Reddit, never post, comment or vote on your own: Reddit bans automated posting outside its API, and
   one ban can end the account. The one exception is a scheduled post (see "Channel agents"): the owner
   approved that exact text in the dashboard, so post it once, by hand-paced browser steps, and nothing else.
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
- Optional KeePassXC (`create-indiecrumb-marketing keepass` makes the vault): the vault is `INDIECRUMB_VAULT`
  or `.indiecrumb/vault.kdbx`. The kit keeps passwords there under the group `IndieCrumb Marketing/<channel>/<login id>`
  and touches no other group; `accounts.json` then holds no password, only `kdbx: true`. Read a secret with
  `keepassxc-cli show -s -a Password <vault> "<entry>"` (master password on stdin) only when you log in; never
  write it to a file. Passkeys stay in KeePassXC and its browser extension; a login only records `passkey: true`.
  Without `keepassxc-cli` or the vault, passwords stay in `accounts.json`.

## Channel agents

The Plan step's "Do it for me" button gives each channel its own agent in its own terminal tab (an Orca tab
when the dashboard runs inside Orca, else a new Terminal window). The kit writes
`apps/<app>/channels/<channel>/PROMPT.md` and the agent starts from it. "Copy prompt" copies the same
start line for any other agent. The agent saves its final post as `post.md` (and `preview.png`) in that
folder, so the Plan card shows it. When the channel's work is done (or a step changes), the agent reports back:

```sh
node <kit>/bin/kit.js report <app> <channel> <status> [url] [next]
```

That calls the running dashboard (address and a report token for that one channel in `apps/<app>/channels/<channel>/.report.json`), which writes `plan.json`
and the dashboard shows it within a second.

Scheduled posts: on a card with a draft, "Approve post" saves the sha256 of the draft text in the row
(`approved`), and "Post at best time" makes one Orca automation (`schedule`) at the channel's best time, in UTC,
with the window length as its missed-run grace. Orca waits for free. Its precheck `node <kit>/bin/kit.js due <app> <channel>` skips the run unless the text is
unchanged since approval and the row is not done, and the agent runs it again first. A `posted` report
removes the automation. Approve only after the owner said OK to that exact text; never on your own. If the
text changes after approval, the card says so, the job skips, and the Mac shows an alert.

A `submitted` row with a listing `url` is checked every 6 hours: when the page shows, it moves to `live` by itself. If the report command fails, edit the row in `plan.json` yourself (`status`, `url`, `posted`, `next`) and tell the owner you did.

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

- Before any work on a channel, check whether we already posted there (`plan.json` status and url, and
  the live channel or profile). Never post twice.
- The user clicks every Submit and Post. You fill forms; you never send them.
- Never read, print, or commit `.indiecrumb/key`. It is in `.gitignore`.
- One fact per rule line in `channels.json`, with the source URL and the date checked.
- Keep files in the current state. Git keeps the history.
