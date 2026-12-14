# Portfolio admin

A small service that lets Ahmed edit the project list on his portfolio without
touching code. Saving writes `projects.json` into the site repository through the
GitHub API, and GitHub Pages republishes the site.

- One user, one password. The password and the GitHub token live in environment
  variables on the host. Nothing secret is ever sent to the browser.
- Sessions are an HMAC-signed cookie, 8 hours, HttpOnly, SameSite=Lax.
- Login attempts are limited to five per fifteen minutes per address, and every
  write must come from the same origin.
- No dependencies: it runs on Node 20 with the standard library only.

## Environment

| Variable | What it is |
| --- | --- |
| `ADMIN_PASSWORD` | The password for the admin page |
| `SESSION_SECRET` | Random string used to sign the session cookie |
| `GITHUB_TOKEN` | Fine-grained token with Contents: read and write on the site repo |
| `GITHUB_REPO` | `Jimmybasha/Jimmybasha.github.io` |
| `CONTENT_PATH` | `projects.json` |

## Run locally

```sh
ADMIN_PASSWORD=test SESSION_SECRET=test GITHUB_TOKEN=... node server.js
```

Then open http://localhost:10000.
