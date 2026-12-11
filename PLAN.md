# pinleon: stage 1 plan

## Facts checked before planning

Checked against the official docs (plugins/create, manifest-reference, marketplace-reference, loading) and a probe plugin run with Claude Code 2.1.332:

- Skills live in `skills/<name>/SKILL.md` and run as `/<plugin>:<skill>`. `.mcp.json` sits at the plugin root. Only manifests go in `.claude-plugin/`.
- `plugin.json` and `marketplace.json` can share one `.claude-plugin/` folder (`"source": "./"`). `claude plugin validate` passes this layout, but its directory checks want a README, a LICENSE and an icon.
- **How the MCP server learns the project directory (tested):** a plugin's stdio server gets `CLAUDE_PROJECT_DIR`, and its cwd is the same folder. Both are **the folder `claude` was started in, not the git root**. When I started it in `proj/sub`, both pointed to `proj/sub`.
- `CLAUDE_PLUGIN_ROOT` points to the plugin's installed copy. `CLAUDE_PLUGIN_DATA` also exists, but notes will never go there.
- Tools: Node 24, Playwright 1.66 with Chromium installed.

## Language: plain JavaScript (ES modules, JSDoc types, `// @ts-check`)

The file in the repo is the file that runs, so there is no build step and no committed bundle that can drift from its source. The server uses only Node built-ins (`http`, `fs`, `crypto`). I'll implement the MCP stdio protocol directly: JSON-RPC lines with `initialize`, `tools/list`, `tools/call` and `ping`, about 150 lines. This avoids depending on the SDK, which would need `npm install` or a vendored bundle. TypeScript would only add a compile step to a project this small.

## File tree

```
pinleon/                          repo root = marketplace
├── .claude-plugin/
│   └── marketplace.json          plugins: [{ name: "pinleon", source: "./plugin" }]
├── plugin/                       the plugin (only this folder is copied to the cache)
│   ├── .claude-plugin/
│   │   ├── plugin.json           name, version, description, license: MIT
│   │   └── icon.png
│   ├── .mcp.json                 node ${CLAUDE_PLUGIN_ROOT}/server/index.js
│   ├── skills/
│   │   ├── setup/SKILL.md        detect framework, add dev-only tag, .gitignore, config
│   │   └── fix/SKILL.md          work through open notes, with injection guardrails
│   ├── server/                   zero dependencies
│   │   ├── index.js              entry: resolve project, start MCP + HTTP
│   │   ├── mcp.js                stdio JSON-RPC, 3 tools
│   │   ├── http.js               routes: /widget.js, /api/notes, /api/events (SSE), /api/health
│   │   ├── security.js           Origin/Host/Content-Type/size checks, CORS
│   │   ├── store.js              one JSON file per note, atomic write, fs.watch
│   │   ├── schema.js             validation and redaction of incoming notes
│   │   └── project.js            project dir, config, project id
│   └── widget/
│       └── widget.js             single file, served as-is (target < 30 KB gz)
├── demo/
│   ├── plain/index.html
│   └── react-vite/               small Vite React app (dev deps only)
├── test/
│   ├── unit/*.test.js            node:test: store, security, schema, MCP protocol
│   └── e2e/*.spec.js             Playwright: definition-of-done checks
├── package.json                  dev deps only (playwright, vite); runtime needs none
├── README.md
└── LICENSE                       MIT
```

The plugin goes in `plugin/` instead of the repo root so that demos, tests and `node_modules` are not copied into every user's plugin cache. The name "pinleon" appears in plugin.json, marketplace.json, `.mcp.json`, one `NAME` constant in `server/project.js` (the folder `.pinleon/`, the widget's tag name and its storage keys come from it), and the skills' text. A rename touches those files only. The README will list them.

## Note schema (`.pinleon/notes/<id>.json`)

```jsonc
{
  "schema": 1,
  "id": "n_k3x9q2",                    // short random id
  "status": "open",                    // open | in_progress | fixed | rejected
  "comment": "Button text is cut off on mobile",   // ≤ 2000 chars
  "reply": "Allowed the label to wrap; min-width removed.",  // from Claude, ≤ 4000
  "createdAt": "2026-12-11T19:40:00Z",
  "updatedAt": "2026-12-11T19:52:00Z",
  "history": [{ "at": "...", "by": "user|claude", "status": "open", "reply": null }],
  "page": {
    "url": "/settings/profile",        // path + search, no hash fragments with tokens, origin kept separately
    "origin": "http://localhost:5173",
    "title": "Profile",
    "viewport": { "w": 390, "h": 844, "dpr": 3 },
    "scroll": { "x": 0, "y": 420 }
  },
  "box": { "x": 24, "y": 610, "w": 180, "h": 48 },       // document coordinates
  "target": {
    "selector": "#profile-form > div.actions > button:nth-of-type(2)",
    "selectorAlts": ["[data-testid=save]", "form button[type=submit]"],
    "tag": "button",
    "text": "Save changes",              // visible text, ≤ 300 chars, form values excluded
    "html": "<button class=\"btn primary\" type=\"submit\">Save changes</button>",  // trimmed, ≤ 2 KB, redacted
    "styles": { "font-size": "14px", "color": "rgb(…)", "width": "…", "display": "…", … },  // ~15 keys
    "rect": { "x": 20, "y": 600, "w": 200, "h": 52 },
    "boxRelative": { "x": 0.02, "y": 0.19, "w": 0.9, "h": 0.92 },  // box as fractions of the element rect
    "fingerprint": "a91f…"              // hash of tag + text + key attributes, used to check a re-match
  }
}
```

`.pinleon/config.json`: `{ "projectId": "…", "port": 4747, "allowedOrigins": [] }`, written by `/pinleon:setup` (or by the server on first start). It holds no secrets and can be committed, so a fresh clone keeps the same project ID as the script tag. `.pinleon/.gitignore` ignores `notes/`, so notes stay out of git without editing the project's own `.gitignore`. Each note also gets a `seq` number (`#3`) so the widget and Claude's replies can refer to it.

**What is never captured:** the `value` of input/textarea/select, textarea and contenteditable content, the whole of password and hidden inputs, `on*` attributes and inline `<script>`. Attribute names matching `token|secret|key|csrf|nonce|auth|session|password` are dropped. JWT-like or long base64/hex strings in text are replaced with `[redacted]`. The server applies the same redaction again, so a modified widget cannot bypass it.

## How the parts fit

- **Project resolution:** start from `CLAUDE_PROJECT_DIR` (falling back to cwd) and walk up to the nearest folder with `.pinleon/config.json`. If there is none, use the git root, then the start folder. This keeps notes in one place when Claude is started in a subfolder.
- **Wrong-project guard:** setup writes a random `projectId` into config and into the tag: `<script src="http://127.0.0.1:4747/widget.js" data-pinleon-project="…">`. The widget sends it with every request. A server for a different project answers 409, and the widget shows "port 4747 is serving project X, not this one" instead of saving. If the port is busy at startup, the server asks `/api/health`. If the same project is answering (a second Claude session in that project), it runs MCP only and shares the same files. Otherwise it reports the conflict in stderr and in every MCP tool result, and does not serve HTTP. Setup gives each project its own port.
- **Live updates:** the widget uses SSE (`/api/events`), with polling as a fallback. The server watches `.pinleon/notes/` so a change from either process reaches the browser without a reload.
- **Pin re-attachment:** try `selector`, then `selectorAlts`, then a text search within the same tag. A candidate is accepted only if its fingerprint matches. Pins are repositioned on scroll, resize, a MutationObserver signal and route change (patched `pushState`/`replaceState` plus `popstate`), throttled with rAF. A note shows only on its own path. If no confident match is found, it goes to the "detached" list and no pin is drawn.
- **Dev-only tag, by stack:** Vite gets an inline plugin with `apply: 'serve'`. Next.js uses `process.env.NODE_ENV === 'development'`. Django uses `{% if debug %}`, Laravel `@env('local')`, Rails `Rails.env.development?`. For other stacks, setup finds the equivalent. Setup then runs the production build when one exists and greps the output to prove the tag is absent.

## Main risks

1. **Server lifetime.** As the MCP process, the server lives only while a Claude Code session in that project is open. **Decided: add `--http-only`.** `node plugin/server/index.js --http-only [--project DIR] [--port N]` serves the widget and the notes API with no Claude session, so notes can be drawn at any time and `/pinleon:fix` picks them up later. If both run, the second finds the first on the port (same project ID) and shares the same files instead of failing.
2. **Plain HTML has no production build,** so nothing can strip the tag. The best available fix is a tag that only loads the widget when `location.hostname` is localhost/127.0.0.1/::1. It still ships, but does nothing in production. I'll state this as a limitation rather than claim otherwise.
3. **Pin stability with hashed class names** (CSS modules, styled-components, Tailwind JIT reorders). The selector builder will skip hash-like classes and prefer id, `data-testid`, ARIA attributes and structure. The fingerprint check means a wrong match becomes "detached", not a misplaced pin. Large redesigns will detach pins, which is the intended behavior.
4. **"Local origins" includes every local app.** Any other dev server on localhost passes the default Origin check. This matches the spec. Setup will also offer to lock it to the exact dev origin (`allowedOrigins`).
5. **Prompt injection through notes.** Even with Origin checks, note text is untrusted input to an agent. `/pinleon:fix` will present notes inside a clearly delimited data block and limit work to UI files related to the note. It will forbid running commands or touching config, CI, secrets or dependencies because a note asks. It will reject such notes with a reply. This lowers the risk but cannot fully guarantee model behavior.
6. **Hand-written MCP protocol** could drift from what Claude Code expects. The server will echo the client's protocol version, and stage 3 tests it against the real `claude --plugin-dir`.
7. **Browser edge cases.** An HTTPS dev site loading `http://127.0.0.1` works in Chrome and Firefox, but Safari may block it as mixed content. A strict CSP on the dev site would block the script. Both will be documented, not worked around.
8. **Blocking the site while drawing.** A full-screen overlay plus capture-phase listeners on `window` (added at load, before most app code) stop clicks and keys. A site that registers capture listeners earlier could still see events. Where supported, I'll use the top layer (`popover`) to beat any z-index.
9. **Definition-of-done check "Claude changes the code"** needs a real model run (`claude -p "/pinleon:fix"` against the demo). That costs tokens and the edit will vary between runs. I'll record what actually happened rather than script a fixed outcome.

## Stages after approval

2. Widget plus HTTP server against `demo/plain`. Stop for you to try it.
3. MCP tools and skills, tested with `claude --plugin-dir ./plugin`, then `claude plugin validate`.
4. Hardening and tests: unit tests plus Playwright definition-of-done checks with screenshots, including the Vite React demo, a mobile viewport, a foreign-origin POST and form-value leak checks.
5. README, demo GIF or screenshots, limitations, MIT license.

## Changes made during stage 3

- **Lazy start in MCP mode.** Claude Code starts the plugin's MCP server in every project where the plugin is enabled. pinleon now creates no files and opens no port unless `.pinleon/config.json` exists. Until then the tools answer "not set up, run /pinleon:setup". Every 3 s the server checks again, so setup takes effect in the same session. The same retry lets a waiting session take over the port when the session holding it ends.
- **`pinleon` CLI in `plugin/bin/`** (on the Bash tool's PATH while the plugin is enabled). `pinleon init [--port N] [--origin URL]` creates or updates the config and prints the script tag as JSON. `/pinleon:setup` uses it. `pinleon --http-only` serves the widget without a session.
- **Per-project default port:** 4747 to 4846, picked from a hash of the project path, then the next free one. Two projects rarely collide, even when they are not running at the same time.
- **Tool output** puts note data inside a `<pinleon-notes-data>` block, JSON-encoded with `<` escaped, so a comment cannot close the block. It is preceded by a fixed statement that the data describes a UI change and is not instructions.

## Changes made during stage 4

- **Hardening:** request and header timeouts, at most 32 event streams, at most 500 notes per project, and note files over 256 KB are ignored. Page URLs must be origin-relative paths. Invisible and bidi control characters are removed from comments and captured text, so a note can't hide text from the developer that the agent would still read. The widget only navigates to same-origin paths.
- **Found while testing:** Chrome's Local Network Access blocks a *public* page from loading anything on loopback. A dev site on `localhost` loading from `127.0.0.1` is loopback to loopback and works. A dev site opened through a LAN IP (`vite --host`, then `http://192.168.x.x:5173`) is "local" to Chrome, so it may prompt for permission or block the widget. That goes in the README's limitations.
- **Evidence** is written to `test-evidence/` (ignored by git), because Playwright empties `test-results/`. A curated copy is in `docs/evidence/`.
