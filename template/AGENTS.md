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
   written; never guess one. Judge two things: does this place's audience want this kind of app, and do its
   rules let the maker post it as it is?

```javascript
function matchVerdict(app, channel) {
  if (!channel.checked) return capAt("long-shot", { noteInWhy: "checked is empty" });
  if (selfPromoBanned(channel) || paidOnlyNoClearPayoff(channel) || wrongTopic(app, channel) || rulesExcludeApp(app, channel)) {
    return { verdict: "skip", score: "0-29" }; // e.g. Windows sub for a Mac app, open source only, free apps only
  }
  if (audienceWantsExactApp(app, channel) && rulesAllowAsIs(app, channel)) {
    return { verdict: "great", score: "80-100" };
  }
  if (fairFitOrGreatWithSmallChanges(app, channel)) {
    return { verdict: "good", score: "60-79" }; // small changes: flair, title format, a link in a comment
  }
  return { verdict: "long-shot", score: "30-59" }; // loose fit, strict or unclear rules, paid step, karma, or older account
}
```

**Notes & References**
- Use channel rules as written; never guess a rule.
- When `checked` is empty, always state that in `why` and give at most `long-shot`.

3. `why` is one plain line a 5-year-old gets: "Mac users who want a better Activity Monitor hang out here."
   `changes` lists what the user must change to post there, in plain lines ("Use the flair Developer
   Promotion"); leave it empty when nothing changes.
4. Write the file, keys sorted, one entry for every channel:

```json
{ "made": "YYYY-MM-DD",
  "app_summary": "2-3 plain lines: what the app does, who it is for, the price.",
  "channels": { "r-macapps": { "score": 90, "verdict": "great",
    "why": "One plain line.", "changes": ["One plain line per change."] } } }
```

Run it again when the app, its site, or `channels.json` changes.

## Write and post

```javascript
function writeAndPost(app, channel, plan, mode) {
  if (alreadyPosted(plan.row, channel.liveProfile)) return stop(); // never post twice; sibling channel (e.g. YouTube video vs Shorts) is its own row
  if (!channel.checked || olderThanDays(channel.checked, 30)) {
    rereadRulesPageAndUpdate(channel); // never guess a rule
  }

  saveDraft(`apps/${app}/channels/${channel.id}/post.md`, "preview.png"); // title on first line, then body; Plan step shows both
  waitForUserOk();
  openAndFillForm(channel.submit_url, { assets: true, links: trackedLink(app, channel) });

  if (mode === "ownerApprovedScheduledPost") {
    if (channel.isReddit) return postOnceByHandPacedBrowserSteps(); // ONLY Reddit exception; never comment, vote, or post unapproved
    return submitApprovedScheduledPost();
  }
  // default: stop at the filled form; user reads it and clicks Submit or Post (never click it yourself)
  waitForUserToSubmit();

  if (channel.isDirectory) {
    return trackDirectoryRow({ states: ["signed-up", "submitted", "live", "rejected"], url: listingPage, posted: sentOrLiveDate });
  }
  return updateRow({ status: "posted", url: postLink, posted: today, due: nextStepDay }); // dashboard sends desktop alert on `due` while open
}
```

**Notes & References**
- Check both `plan.json` (`status` and `url`) and the live channel or profile itself (for example the app's own YouTube channel) before starting work.
- The user never types the post: saving `post.md` and `preview.png` puts both in the Plan step.
- Reddit bans automated posting outside its API, and one ban can end the account. Never post, comment, or vote on Reddit on your own; the sole exception is a scheduled post whose exact text the owner approved in the dashboard (see "Channel agents").
- Every link you post or submit is the tracked link (`<site>?ref=<channel id>`). Set `due` to the day of the next step (for example "answer comments" tomorrow).

## Log in to a channel

`.indiecrumb/accounts.json` holds a list of logins per channel id. Each login has `id`, `label`, `login_url`,
`user`, `password`, `notes`, and `main`. The user fills it in the dashboard. Only this folder's owner can read
the file; git ignores it.

```javascript
const ALWAYS_MAIN_CHANNELS = ["GitHub", "X/Twitter", "YouTube", "Instagram", "LinkedIn"];

function logInToChannel(channel, login, env) {
  // read the channel's logins only when you must log in; pick matching `label`, or ask; never print, copy, log, or commit a password
  const isMain = login.main || ALWAYS_MAIN_CHANNELS.includes(channel.name); // Reddit is main only when user marks it so
  if (isMain) { // main accounts have no saved password
    run(`open ${login.login_url || channel.url}`); // macOS opens the user's default browser
    tellUserWhatToDo();
    return wait();
  }
  if (login.passkey) return useKeePassXCBrowserExtensionPasskey(login);
  const password = login.kdbx && hasKeePassXCAndVault(env)
    ? run(`keepassxc-cli show -s -a Password ${vaultPath(env)} "IndieCrumb Marketing/${channel.id}/${login.id}"`, { masterPasswordOnStdin: true, neverWriteToFile: true })
    : login.password; // without keepassxc-cli or vault, passwords stay in accounts.json
  return browserLogIn(login.login_url, login.user, password);
}
```

**Notes & References**
- For Reddit, use the separate marketing Reddit account for everything not marked `main: true`.
- Optional KeePassXC (`create-indiecrumb-marketing keepass` makes the vault): vault path is `INDIECRUMB_VAULT` or `.indiecrumb/vault.kdbx`. The kit keeps passwords under `IndieCrumb Marketing/<channel>/<login id>` and touches no other group; `accounts.json` then holds no password, only `kdbx: true` (or `passkey: true` when passkeys stay in KeePassXC and its browser extension).

## Channel agents

The Plan step's "Do it for me" button gives each channel its own agent in its own terminal tab. The kit writes
`apps/<app>/channels/<channel>/PROMPT.md` and the agent starts from it. "Copy prompt" copies the same
start line for any other agent. The agent saves its final post as `post.md` (and `preview.png`) in that
folder, so the Plan card shows it. When the channel's work is done (or a step changes), the agent reports back:

```sh
node <kit>/bin/kit.js report <app> <channel> <status> [url] [next]
```

That calls the running dashboard (address and a report token for that one channel in `apps/<app>/channels/<channel>/.report.json`), which writes `plan.json`
and the dashboard shows it within a second.

```javascript
function launchChannelAgentTerminal(dashboard) {
  return dashboard.runningInsideOrca ? openOrcaTab() : openNewTerminalWindow();
}

function runScheduledPost(app, channel, row) {
  // approve only after the owner said OK to that exact text; never on your own
  const dueOk = run(`node <kit>/bin/kit.js due ${app} ${channel}`); // Orca precheck, and agent runs it again first
  if (row.textChangedAfterApproval) {
    showTextChangedOnCard();
    showMacAlert();
    return skipRun();
  }
  if (!dueOk || row.isDone) return skipRun();
  postApprovedText(app, channel);
  const ok = run(`node <kit>/bin/kit.js report ${app} ${channel} posted [url] [next]`); // removes the Orca automation
  if (!ok) {
    editPlanJsonRowDirectly(row, ["status", "url", "posted", "next"]);
    tellOwnerEditedDirectly();
  }
}

function pollSubmittedDirectory(row) { // every 6 hours for a `submitted` row with a listing `url`
  if (listingPageShows(row.url)) moveRowTo("live");
}
```

**Notes & References**
- "Approve post" saves the sha256 of the draft text in the row (`approved`).
- "Post at best time" makes one Orca automation (`schedule`) at the channel's best time, in UTC, with the window length as its missed-run grace. Orca waits for free.
- If `kit.js report` fails for any channel update, edit the row in `plan.json` yourself (`status`, `url`, `posted`, `next`) and tell the owner you did.

## Browser

```javascript
function chooseBrowserTool(user) {
  if (!user.hasBrowserTool || formsKeepAskingForLogins()) {
    suggestEgoLite({ oneLineSummary: true, url: "https://lite.ego.app/" });
    return waitForInstallAndOnboarding();
  }
  return useExistingBrowserTool(user); // Ego Lite (best fit), Claude in Chrome, Playwright MCP, or Codex computer use
}
```

**Notes & References**
- **Ego Lite (best fit)**: a free Chromium browser built for agents. It uses the user's own logins in a separate space, so forms open already signed in. Download: https://lite.ego.app/ (macOS, Windows; source: https://github.com/citrolabs/ego-lite). After install, the user finishes onboarding once.
- **Claude in Chrome**: the Claude browser extension in the user's Chrome.
- **Playwright MCP**: `npx @playwright/mcp@latest` as an MCP server. It starts a clean browser with no logins.
- **Codex computer use**: Codex's own browser and screen control.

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
