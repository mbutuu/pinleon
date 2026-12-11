---
name: setup
description: Set up pinleon in this web project. Creates .pinleon/config.json and adds the pinleon widget script tag so it loads in development only, never in a production build.
disable-model-invocation: true
argument-hint: "[--port N] [--origin URL]"
---

# Set up pinleon in this project

pinleon puts a chameleon button on the developer's running web app. They draw a box, write a comment, and `/pinleon:fix` works through the notes. Your job here is to connect this project to it. **The script tag must never ship in a production build.**

## 1. Create the config

Run this in the project root with the Bash tool. `pinleon` is on PATH while the plugin is enabled. Pass through anything the user gave as arguments: $ARGUMENTS

```
pinleon init
```

It prints JSON with `projectDir`, `port`, `projectId`, `widgetUrl`, `attribute` and `scriptTag`. Use exactly these values below. Running it again keeps the existing project id, so re-running setup is safe.

- If `portFreeNow` is false, tell the user that something else holds that port right now. Explain that pinleon will report it, and that `pinleon init --port N` changes it. Then update the tag.
- If the app is served from a non-local origin such as `https://myapp.test`, run `pinleon init --origin https://myapp.test`. By default only localhost, 127.0.0.1, [::1] and *.localhost may send notes.

## 2. Find how the app is served

Look at `package.json` (dependencies and scripts), config files (`vite.config.*`, `next.config.*`, `nuxt.config.*`, `svelte.config.*`, `astro.config.*`, `angular.json`), and server frameworks (`manage.py`/`settings.py`, `artisan`, `Gemfile`, `app.py`). Several may apply in a monorepo. Ask the user which app, and set up the one that renders the pages they want to annotate.

## 3. Add the tag in development only

Use the project's own convention for dev-only code. Use the `widgetUrl` and project id from step 1. The table shows the preferred option for each stack:

| Stack | Where | How it stays out of production |
|---|---|---|
| Vite (React, Vue, Preact, Solid, Lit, vanilla) | `vite.config.*`: add a plugin | `apply: 'serve'` means it never runs in `vite build` |
| Next.js (app router) | `app/layout.*`, inside `<head>` or at the end of `<body>` | `{process.env.NODE_ENV === 'development' && <script src=... data-pinleon-project=... async />}` (removed from prod bundles) |
| Next.js (pages router) | `pages/_document.*` | same condition |
| SvelteKit | `src/routes/+layout.svelte` | `import { dev } from '$app/environment'`, then `{#if dev}<svelte:head><script ...></script></svelte:head>{/if}` |
| Nuxt | `app.vue` or a client plugin | `import.meta.dev` |
| Astro | the base layout | `{import.meta.env.DEV && <script is:inline src=... data-pinleon-project=...></script>}` |
| Remix / React Router | `root.tsx` | `process.env.NODE_ENV === 'development'` |
| Angular | `src/main.ts` | `if (isDevMode()) { ... create the script element ... }` |
| Create React App / webpack | the entry file | `if (process.env.NODE_ENV === 'development') { ... create the script element ... }` |
| Django | base template | `{% if debug %}` (needs `django.template.context_processors.debug` and `INTERNAL_IPS = ['127.0.0.1']`), or a context processor exposing `settings.DEBUG` |
| Laravel (Blade) | layout | `@env('local') ... @endenv` |
| Rails (ERB) | `application.html.erb` | `<% if Rails.env.development? %>` |
| Flask / Jinja | base template | `{% if config.DEBUG %}` |
| Plain HTML, no build step | `<head>` | Nothing can remove the tag. Use the localhost-only loader below and tell the user it still ships but does nothing when not served from localhost. |

Vite plugin to add to the `plugins` array (keep the user's other plugins):

```js
{
  name: 'pinleon',
  apply: 'serve',
  transformIndexHtml: () => [
    { tag: 'script', attrs: { src: 'WIDGET_URL', 'data-pinleon-project': 'PROJECT_ID', defer: true }, injectTo: 'body' },
  ],
},
```

When the script is created from JavaScript, set the attribute with `s.setAttribute('data-pinleon-project', 'PROJECT_ID')`. The widget reads it from its own script element.

Localhost-only loader for pages without a build:

```html
<script>
  (function () {
    var h = location.hostname;
    if (h === 'localhost' || h === '127.0.0.1' || h === '[::1]' || /\.localhost$/.test(h)) {
      var s = document.createElement('script');
      s.src = 'WIDGET_URL';
      s.setAttribute('data-pinleon-project', 'PROJECT_ID');
      document.head.appendChild(s);
    }
  })();
</script>
```

If the app has a strict Content-Security-Policy in development, `script-src` and `connect-src` must allow `http://127.0.0.1:PORT`. Point this out; don't loosen a production CSP.

## 4. Prove it is not in production

If the project has a production build that runs in reasonable time (for example `npm run build`), run it. Then search the output folder (`dist`, `build`, `.next`, `out` and so on) for the project id and for `widget.js`. Report the result. If either is found, fix the condition and build again. If you cannot build, say so and explain why the condition you used is dev-only.

## 5. Git

`.pinleon/.gitignore` already keeps `notes/` out of git. `config.json` holds no secrets and can be committed, so the project id in the tag keeps matching on other clones. Suggest that the user add `.pinleon/notes/` to the root `.gitignore` too. Only suggest `.pinleon/` as a whole if they don't want the config committed. Ask before editing `.gitignore`.

## 6. Tell the user how to use it

- Start the dev server as usual. The chameleon appears at the bottom right.
- The widget talks to pinleon while a Claude Code session is open in this project. Without one, run `pinleon --http-only` in the project folder; outside Claude Code, use `node <plugin>/server/index.js --http-only`.
- Click the chameleon, drag a box (or click an element), and write what should change. Then run `/pinleon:fix`.

Keep the change to the tag and the config. Don't reformat files or touch unrelated code.
