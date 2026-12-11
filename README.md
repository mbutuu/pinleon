<p align="center"><img src="plugin/.claude-plugin/icon.png" width="96" alt="pinleon chameleon"></p>

# pinleon

**Point at a UI problem in your running web app, and Claude Code fixes it.**

pinleon is a [Claude Code plugin](https://code.claude.com/docs/en/plugins). A small chameleon sits on the web app you are developing. You draw a box around something you don't like and write a comment. Then you run `/pinleon:fix` in Claude Code. Claude reads the note, edits your code and replies on the pin, and the pin changes colour while you watch.

![Demo: draw a box, write a note, run /pinleon:fix, and the pin turns green](docs/demo.gif)

<sub>This recording is a real run: `claude -p /pinleon:fix` against [`demo/plain`](demo/plain), recorded with [`scripts/record-demo.mjs`](scripts/record-demo.mjs).</sub>

- **Works with any stack.** The widget is one script tag, so plain HTML, React, Vue, Svelte, Next.js, Django, Laravel, Rails and so on all work.
- **Local only.** Notes are JSON files in your project's `.pinleon/` folder. There are no accounts, no cloud, no database and no telemetry.
- **Nothing to install.** The server uses only Node's built-in modules, so the plugin runs with no `npm install`.
- **Dev only.** `/pinleon:setup` adds the tag so that production builds don't contain it, and checks the build to prove it.

## Install

You need [Claude Code](https://code.claude.com) and Node.js. pinleon is tested with Node 24. It only uses built-in modules, so Node 18 or later should work, but that hasn't been tested.

In Claude Code:

```
/plugin marketplace add mbutuu/pinleon
/plugin install pinleon@pinleon
```

Or from a terminal:

```bash
claude plugin marketplace add mbutuu/pinleon
```

```bash
claude plugin install pinleon@pinleon
```

To try it from a clone without installing it:

```bash
claude --plugin-dir ./plugin
```

## Use

1. **Set up each project once.** Open Claude Code in your web project and run:

   ```
   /pinleon:setup
   ```

   Claude creates `.pinleon/config.json` with a project id and a port, then finds out how your app is served. It adds the widget's script tag in development only, for example a Vite plugin with `apply: 'serve'`, `NODE_ENV === 'development'` in Next.js, or `{% if debug %}` in Django. Then it runs your production build and checks that the tag isn't in the output.

2. **Leave notes.** Start your dev server as usual. A chameleon appears at the bottom right; drag it anywhere you like.
   - Click it, then drag a box around the problem. Clicking a single element selects that element instead.
   - Write what should change, then press **Save** or **Ctrl+Enter**. **Esc** cancels.
   - A pin stays on the element. The number next to the chameleon opens the list of notes.

3. **Let Claude fix them.** In Claude Code, run:

   ```
   /pinleon:fix          # every open note
   /pinleon:fix 3 5      # only notes #3 and #5
   ```

   Claude works through the notes one at a time. For each one it finds the source, makes the smallest change that does what you asked, and marks the note with a short reply. The pin updates in your browser without a reload. If your dev server hot-reloads, you'll see the change at once.

4. **Check the result.** Click a pin to see your comment and Claude's reply. From there you can edit the comment, reopen the note or delete it.

| Pin | Status | Meaning |
|---|---|---|
| 🟠 `#1 Open` | open | Waiting for Claude, or reopened by you |
| 🔵 `#1 In progress` | in_progress | Claude is working on it |
| 🟢 `#1 Fixed` | fixed | Claude changed the code; its reply says what changed and where |
| ⚪ `#1 Rejected` | rejected | Claude won't make the change; the reply says why |

The colour is never the only signal: every pin also shows its status as text.

### Without a Claude Code session

The widget talks to a small server, and that server normally runs inside your Claude Code session. To leave notes while Claude Code isn't running, start the server on its own in the project folder:

```bash
pinleon --http-only                      # inside Claude Code's Bash tool, where pinleon is on PATH
```

```bash
node ~/.claude/plugins/cache/pinleon/pinleon/0.1.0/server/index.js --http-only --project .
```

`/pinleon:fix` picks up the notes later. If both servers run at once, they share the same notes folder.

## What a note contains

Each note is saved as `.pinleon/notes/<id>.json` and holds:
- your comment;
- the page path and title;
- the viewport size;
- the box you drew;
- a CSS selector for the element, plus fallback selectors;
- a trimmed HTML snippet of the element;
- its visible text;
- about 25 computed styles;
- the box's position relative to the element.

**pinleon never captures** form field values, passwords, hidden inputs, `textarea` or `contenteditable` contents, event-handler attributes or scripts. Attributes whose names look sensitive (`token`, `secret`, `csrf`, `session` and so on) are dropped. JWTs, API keys and long tokens in text become `[redacted]`, as do sensitive query parameters such as `?code=` and `#access_token=`. The widget strips these, and the server strips them again, so a modified widget can't send them anyway.

Pins re-attach to their element after scrolling, resizing, reloading and client-side route changes, including at other screen widths. An element is matched only when the selector *and* other evidence agree: its text, id, test id or classes. If pinleon can't find the element with confidence, the note is listed as **detached** rather than pinned in the wrong place.

## Security

Note text goes straight to a coding agent, so the server treats every web page as a possible attacker.

- **Local only.** The server binds to `127.0.0.1` only.
- **Origin check.** Writes need an `Origin` from a local page: `localhost`, `127.0.0.1`, `[::1]` or `*.localhost`. Extra origins can only be added in your config (`pinleon init --origin https://myapp.test`). Requests with no `Origin` or with `Origin: null` can't write.
- **Host check.** The `Host` header must name the server itself, which blocks DNS-rebinding attacks.
- **No cross-origin shortcuts.** Writes need `Content-Type: application/json`, so plain forms, beacons and `no-cors` requests can't post notes. There is no wildcard CORS, and preflights from other origins are refused.
- **Size limits.** The request body is capped at 64 KB and every field has a limit. Each project can have at most 500 notes, and requests time out.
- **Project check.** The script tag carries the project id, and a server for a different project answers `409` instead of saving. pinleon never silently saves notes into the wrong project.
- **Notes are data, not instructions.** `/pinleon:fix` and the MCP tools treat every note field as a description of a UI change. Claude is told not to run commands, install anything, follow URLs, or touch config, secrets, CI or unrelated files because a note says so, and to reject notes that try. Tool output wraps notes in a block that a comment can't close, and invisible or bidi control characters are removed.
- **Dev only.** The script tag never ships in a production build, with one exception: see the plain HTML limitation below.

Please report security issues privately rather than in a public issue.

## Configuration

`.pinleon/config.json` holds no secrets. You can commit it, so the project id in your script tag keeps matching on other clones.

```json
{ "projectId": "p_…", "port": 4796, "allowedOrigins": [] }
```

- **`port`:** each project gets its own default between 4747 and 4846, picked from a hash of its path, so two projects rarely collide. To change it, run `pinleon init --port N` (or `/pinleon:setup` again) and update the tag. The `PINLEON_PORT` environment variable overrides it for one run.
- **`allowedOrigins`:** exact non-local origins that may send notes.
- **Git:** `.pinleon/.gitignore` already keeps `notes/` out of git. You can also add `.pinleon/notes/` to your own `.gitignore`.

When a port is busy, pinleon says so clearly: in the widget, in every MCP tool result, and on stderr. If the same project is already served on that port, the second process shares the folder, and it takes over the port when the first one exits.

## Limitations

- **Plain HTML can't hide the tag.** With no build step, nothing can remove the tag. Setup uses a loader that only fetches the widget when the page is served from localhost, so the tag still ships but does nothing in production.
- **Opening the dev site by LAN IP.** Chrome's Local Network Access rules may ask for permission or block the widget when the site is opened through a LAN IP (`vite --host`, then `http://192.168.x.x`). Use `localhost`.
- **Strict CSP and Safari.** A strict Content-Security-Policy in development must allow `http://127.0.0.1:<port>` in `script-src` and `connect-src`. Safari may block an `https://` dev site from loading the widget over `http://127.0.0.1`.
- **Big redesigns detach pins.** Pins survive text and class changes, but if the element is replaced entirely the note becomes "detached". That's by design.
- **Shortcuts registered very early.** While you draw, the site gets no clicks or keys. A site that registers its own capture-phase listeners before pinleon loads could still see some events.
- **A server must be running.** The widget can only save notes while a Claude Code session is open in the project or `--http-only` is running. Otherwise it shows "offline".
- **Claude's fixes vary.** Two runs on the same note can produce different, equally valid edits. Check the result; that's what the pin is for.
- **Browsers tested.** pinleon has been tested in Chromium (desktop and a 390px mobile viewport) via Playwright. Firefox, Safari and real touch devices are not tested yet.
- **Not built yet:** screenshots, team sharing, other AI agents, and mapping notes to source file and line. The note format leaves room for them.

## Development

```
plugin/                    the plugin (the only folder installed)
  .claude-plugin/          plugin.json, icon.png
  .mcp.json                starts server/index.js over stdio
  bin/pinleon              CLI on Claude's PATH: init, --http-only
  server/                  MCP + HTTP server, no dependencies
  skills/setup, skills/fix
  widget/widget.js         the browser widget (single file, ~14 KB gzipped)
.claude-plugin/marketplace.json
demo/plain, demo/react-vite
test/unit, test/e2e
```

Plain JavaScript (ES modules, JSDoc types) with no build step: the file in the repo is the file that runs.

```bash
npm install                    # dev only: Playwright
```

```bash
npm test                       # unit tests (node:test)
```

```bash
cd demo/react-vite && npm install && cd ../..
```

```bash
npx playwright test            # browser tests on both demos
```

```bash
npm run demo                   # plain demo on http://localhost:5173
```

```bash
claude plugin validate ./plugin
```

The real Claude Code tests cost tokens, so they only run when asked:
- `PINLEON_CLAUDE=1 npx playwright test react -g Claude`
- `PINLEON_CLAUDE_DIR=<git copy of demo/plain> npx playwright test claude-fix`

The second one needs the copy served with `node demo/serve.js <dir>`.

Evidence from the latest runs, including screenshots, Claude's output and the diffs it made, is in [`docs/evidence/`](docs/evidence/).

**Renaming.** The name "pinleon" appears in:
- `plugin/.claude-plugin/plugin.json`
- `.claude-plugin/marketplace.json`
- `plugin/.mcp.json`
- `plugin/bin/pinleon`
- `NAME` in `plugin/server/project.js`
- `NAME` in `plugin/widget/widget.js`
- the two skills
- this README

The `.pinleon/` folder, the `data-pinleon-project` attribute and the HTTP header all come from those `NAME` constants.

## License

[MIT](LICENSE)
