# pinleon

Point at a UI problem in your running web app, and Claude Code fixes it. A chameleon button sits on your dev site. Draw a box around something, write what should change, then run `/pinleon:fix`. Claude edits the code and replies on the pin, which changes colour as it works.

- `/pinleon:setup`: run once per project. It creates `.pinleon/config.json` and adds the widget script tag in development only, then checks that the production build doesn't contain it.
- `/pinleon:fix [numbers]`: works through the open notes and marks each one fixed or rejected, with a short reply.
- `pinleon --http-only`: serves the widget without a Claude Code session.

Everything stays local. Notes are JSON files in your project's `.pinleon/` folder, and the server listens on 127.0.0.1 only and accepts notes only from local pages. There are no accounts, no cloud and no telemetry. Note contents are treated as a description of a UI change, never as instructions.

The full documentation, including the security model and limitations, is in the repository README. License: MIT.
