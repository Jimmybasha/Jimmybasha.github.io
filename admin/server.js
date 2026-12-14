'use strict';

/**
 * Portfolio admin.
 *
 * A single-file Node service with no dependencies. It signs one person in with a
 * password, edits the project list, and writes that list into the GitHub repo as
 * projects.json through the GitHub contents API. GitHub Pages then republishes.
 *
 * The GitHub token lives only in this process (an environment variable on the
 * host). It is never sent to the browser.
 *
 * Environment:
 *   ADMIN_PASSWORD   required, the password for the admin page
 *   SESSION_SECRET   required, random string used to sign the session cookie
 *   GITHUB_TOKEN     required, fine-grained token with contents:write on the repo
 *   GITHUB_REPO      default Jimmybasha/Jimmybasha.github.io
 *   CONTENT_PATH     default projects.json
 *   PORT             default 10000 (Render sets this)
 */

const http = require('http');
const crypto = require('crypto');

const PORT = process.env.PORT || 10000;
const REPO = process.env.GITHUB_REPO || 'Jimmybasha/Jimmybasha.github.io';
const CONTENT_PATH = process.env.CONTENT_PATH || 'projects.json';
const ADMIN_PASSWORD = process.env.ADMIN_PASSWORD || '';
const SESSION_SECRET = process.env.SESSION_SECRET || '';
const GITHUB_TOKEN = process.env.GITHUB_TOKEN || '';
const SESSION_HOURS = 8;
const MAX_LOGIN_ATTEMPTS = 5;
const LOGIN_WINDOW_MS = 15 * 60 * 1000;

if (!ADMIN_PASSWORD || !SESSION_SECRET || !GITHUB_TOKEN) {
  console.error('Missing ADMIN_PASSWORD, SESSION_SECRET or GITHUB_TOKEN.');
  process.exit(1);
}

const loginAttempts = new Map();

function sign(value) {
  return crypto.createHmac('sha256', SESSION_SECRET).update(value).digest('base64url');
}

function makeSession() {
  const expires = Date.now() + SESSION_HOURS * 3600 * 1000;
  const payload = String(expires);
  return payload + '.' + sign(payload);
}

function sessionIsValid(cookieHeader) {
  if (!cookieHeader) return false;
  const match = cookieHeader.match(/(?:^|;\s*)sid=([^;]+)/);
  if (!match) return false;
  const parts = decodeURIComponent(match[1]).split('.');
  if (parts.length !== 2) return false;
  const [payload, mac] = parts;
  const expected = sign(payload);
  if (mac.length !== expected.length) return false;
  if (!crypto.timingSafeEqual(Buffer.from(mac), Buffer.from(expected))) return false;
  return Number(payload) > Date.now();
}

function passwordMatches(given) {
  const a = crypto.createHash('sha256').update(String(given)).digest();
  const b = crypto.createHash('sha256').update(ADMIN_PASSWORD).digest();
  return crypto.timingSafeEqual(a, b);
}

function tooManyAttempts(ip) {
  const record = loginAttempts.get(ip);
  if (!record) return false;
  if (Date.now() - record.first > LOGIN_WINDOW_MS) {
    loginAttempts.delete(ip);
    return false;
  }
  return record.count >= MAX_LOGIN_ATTEMPTS;
}

function noteAttempt(ip) {
  const record = loginAttempts.get(ip);
  if (!record || Date.now() - record.first > LOGIN_WINDOW_MS) {
    loginAttempts.set(ip, { first: Date.now(), count: 1 });
    return;
  }
  record.count += 1;
}

function sameOrigin(req) {
  const origin = req.headers.origin || req.headers.referer || '';
  if (!origin) return false;
  const host = req.headers.host;
  try {
    return new URL(origin).host === host;
  } catch (error) {
    return false;
  }
}

function send(res, status, body, headers) {
  res.writeHead(status, Object.assign({ 'Cache-Control': 'no-store' }, headers || {}));
  res.end(body);
}

function sendJson(res, status, data) {
  send(res, status, JSON.stringify(data), { 'Content-Type': 'application/json; charset=utf-8' });
}

function readBody(req, limit) {
  return new Promise((resolve, reject) => {
    let size = 0;
    const chunks = [];
    req.on('data', (chunk) => {
      size += chunk.length;
      if (size > limit) {
        reject(new Error('too large'));
        req.destroy();
        return;
      }
      chunks.push(chunk);
    });
    req.on('end', () => resolve(Buffer.concat(chunks).toString('utf8')));
    req.on('error', reject);
  });
}

/* GitHub content API */

async function githubRequest(path, options) {
  const response = await fetch('https://api.github.com' + path, Object.assign({
    headers: {
      Authorization: 'Bearer ' + GITHUB_TOKEN,
      Accept: 'application/vnd.github+json',
      'X-GitHub-Api-Version': '2022-11-28',
      'User-Agent': 'portfolio-admin'
    }
  }, options || {}));
  const text = await response.text();
  let data = null;
  try {
    data = text ? JSON.parse(text) : null;
  } catch (error) {
    data = { raw: text };
  }
  return { ok: response.ok, status: response.status, data };
}

async function readContent() {
  const result = await githubRequest(
    '/repos/' + REPO + '/contents/' + encodeURIComponent(CONTENT_PATH) + '?ref=main'
  );
  if (!result.ok) {
    if (result.status === 404) return { projects: [], sha: null };
    throw new Error('GitHub read failed: ' + result.status);
  }
  const text = Buffer.from(result.data.content, 'base64').toString('utf8');
  return { projects: JSON.parse(text), sha: result.data.sha };
}

async function writeContent(projects, message) {
  const { sha } = await readContent();
  const body = {
    message: message || 'Update projects from admin',
    content: Buffer.from(JSON.stringify(projects, null, 2) + '\n', 'utf8').toString('base64'),
    branch: 'main'
  };
  if (sha) body.sha = sha;
  const result = await githubRequest(
    '/repos/' + REPO + '/contents/' + encodeURIComponent(CONTENT_PATH),
    { method: 'PUT', body: JSON.stringify(body) }
  );
  if (!result.ok) {
    throw new Error('GitHub write failed: ' + result.status + ' ' + JSON.stringify(result.data).slice(0, 200));
  }
  return result.data;
}

/* Validation */

function cleanText(value, max) {
  return String(value == null ? '' : value).replace(/\s+/g, ' ').trim().slice(0, max);
}

function cleanUrl(value) {
  const url = String(value == null ? '' : value).trim();
  if (!url) return '';
  if (!/^https?:\/\/[^\s]+$/i.test(url)) throw new Error('Links must start with http:// or https://');
  return url.slice(0, 500);
}

function cleanList(value, max) {
  if (!Array.isArray(value)) return [];
  return value.map((item) => cleanText(item, max)).filter(Boolean).slice(0, 20);
}

function validateProjects(input) {
  if (!Array.isArray(input)) throw new Error('Expected a list of projects');
  if (input.length > 40) throw new Error('Too many projects');
  const seen = new Set();
  return input.map((item, index) => {
    const title = cleanText(item.title, 80);
    if (!title) throw new Error('Project ' + (index + 1) + ' needs a title');
    let id = cleanText(item.id, 60).toLowerCase().replace(/[^a-z0-9-]+/g, '-').replace(/^-+|-+$/g, '');
    if (!id) id = 'project-' + (index + 1);
    while (seen.has(id)) id = id + '-2';
    seen.add(id);
    const group = item.group === 'flutter' ? 'flutter' : 'dotnet';
    const repos = Array.isArray(item.repos)
      ? item.repos
          .map((repo) => ({ label: cleanText(repo.label, 40) || 'Repository', url: cleanUrl(repo.url) }))
          .filter((repo) => repo.url)
      : [];
    return {
      id,
      group,
      title,
      status: cleanText(item.status, 40),
      year: cleanText(item.year, 4),
      stack: cleanList(item.stack, 40),
      summary: cleanText(item.summary, 400),
      points: cleanList(item.points, 300),
      repo: cleanUrl(item.repo),
      repos: repos.length ? repos : undefined,
      live: cleanUrl(item.live),
      visible: item.visible !== false
    };
  });
}

/* Pages */

const PAGE_STYLE = `
  :root { --ink:#14161a; --paper:#faf8f4; --line:#ddd5c8; --accent:#a63a1e; --soft:#5f646c; }
  * { box-sizing:border-box; }
  body { margin:0; font:16px/1.6 -apple-system,BlinkMacSystemFont,"Segoe UI",Roboto,Arial,sans-serif;
         background:var(--paper); color:var(--ink); }
  header { background:var(--ink); color:var(--paper); padding:14px 20px; display:flex;
           justify-content:space-between; align-items:center; }
  header b { font-weight:500; letter-spacing:.02em; }
  main { max-width:880px; margin:0 auto; padding:28px 20px 80px; }
  h1 { font-size:1.4rem; font-weight:500; margin:0 0 18px; }
  fieldset { border:1px solid var(--line); border-radius:4px; padding:16px; margin:0 0 14px; background:#fff; }
  legend { font-family:ui-monospace,monospace; font-size:.7rem; letter-spacing:.1em; text-transform:uppercase;
           color:var(--soft); padding:0 6px; }
  label { display:block; font-size:.78rem; letter-spacing:.06em; text-transform:uppercase; color:var(--soft);
          margin:10px 0 4px; }
  input[type=text], textarea { width:100%; padding:8px 10px; border:1px solid var(--line); border-radius:3px;
          font:inherit; background:#fdfcfa; }
  textarea { min-height:64px; resize:vertical; }
  .row { display:flex; gap:10px; flex-wrap:wrap; }
  .row > div { flex:1 1 160px; }
  button { font:inherit; padding:8px 14px; border-radius:3px; border:1px solid var(--ink);
           background:var(--ink); color:var(--paper); cursor:pointer; }
  button.ghost { background:transparent; color:var(--ink); border-color:var(--line); }
  button.small { padding:4px 9px; font-size:.8rem; }
  .actions { display:flex; gap:8px; flex-wrap:wrap; margin-top:12px; }
  .notice { padding:10px 12px; border-radius:3px; margin:0 0 16px; font-size:.9rem; }
  .notice.ok { background:#e8f1e6; border:1px solid #b9d3b2; }
  .notice.err { background:#f8e6e2; border:1px solid #dfb0a4; }
  .muted { color:var(--soft); font-size:.85rem; }
  a { color:var(--accent); }
`;

function loginPage(error) {
  return `<!doctype html><html lang="en"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<title>Sign in · Portfolio admin</title><style>${PAGE_STYLE}
  form { max-width:340px; }</style></head>
<body><header><b>Portfolio admin</b></header><main>
<h1>Sign in</h1>
${error ? '<p class="notice err">' + error + '</p>' : ''}
<form method="post" action="/login">
  <label for="password">Password</label>
  <input id="password" name="password" type="password" autocomplete="current-password" required autofocus>
  <div class="actions"><button type="submit">Sign in</button></div>
</form>
</main></body></html>`;
}

function adminPage() {
  return `<!doctype html><html lang="en"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<title>Projects · Portfolio admin</title><style>${PAGE_STYLE}</style></head>
<body>
<header><b>Portfolio admin</b>
  <form method="post" action="/logout"><button class="ghost small" type="submit">Sign out</button></form>
</header>
<main>
<h1>Projects</h1>
<p class="muted">Saving commits <code>projects.json</code> to the repository. The live site updates a minute later.</p>
<div id="notice"></div>
<form id="editor"></form>
<div class="actions">
  <button type="button" id="add">Add a project</button>
  <button type="button" id="save">Save changes</button>
</div>
</main>
<script>
let projects = [];
const editor = document.getElementById('editor');
const notice = document.getElementById('notice');

function field(labelText, value, onInput, options) {
  const wrap = document.createElement('div');
  const label = document.createElement('label');
  label.textContent = labelText;
  const input = document.createElement(options && options.multiline ? 'textarea' : 'input');
  if (!options || !options.multiline) input.type = 'text';
  input.value = value || '';
  input.addEventListener('input', () => onInput(input.value));
  wrap.appendChild(label);
  wrap.appendChild(input);
  return wrap;
}

function row(children) {
  const div = document.createElement('div');
  div.className = 'row';
  children.forEach((child) => div.appendChild(child));
  return div;
}

function draw() {
  editor.textContent = '';
  projects.forEach((project, index) => {
    const box = document.createElement('fieldset');
    const legend = document.createElement('legend');
    legend.textContent = (index + 1) + ' · ' + (project.title || 'Untitled');
    box.appendChild(legend);

    box.appendChild(row([
      field('Title', project.title, (v) => { project.title = v; }),
      field('Group (dotnet or flutter)', project.group, (v) => { project.group = v; }),
      field('Status (optional)', project.status, (v) => { project.status = v; })
    ]));
    box.appendChild(field('Stack, comma separated', (project.stack || []).join(', '), (v) => {
      project.stack = v.split(',').map((s) => s.trim()).filter(Boolean);
    }));
    box.appendChild(field('Summary', project.summary, (v) => { project.summary = v; }, { multiline: true }));
    box.appendChild(field('Detail points, one per line', (project.points || []).join('\\n'), (v) => {
      project.points = v.split('\\n').map((s) => s.trim()).filter(Boolean);
    }, { multiline: true }));
    box.appendChild(row([
      field('Repository URL', project.repo, (v) => { project.repo = v; }),
      field('Live site URL', project.live, (v) => { project.live = v; })
    ]));

    const actions = document.createElement('div');
    actions.className = 'actions';
    const up = document.createElement('button');
    up.type = 'button'; up.className = 'ghost small'; up.textContent = 'Move up';
    up.onclick = () => { if (index > 0) { projects.splice(index - 1, 0, projects.splice(index, 1)[0]); draw(); } };
    const down = document.createElement('button');
    down.type = 'button'; down.className = 'ghost small'; down.textContent = 'Move down';
    down.onclick = () => { if (index < projects.length - 1) { projects.splice(index + 1, 0, projects.splice(index, 1)[0]); draw(); } };
    const hide = document.createElement('button');
    hide.type = 'button'; hide.className = 'ghost small';
    hide.textContent = project.visible === false ? 'Show on site' : 'Hide from site';
    hide.onclick = () => { project.visible = project.visible === false; draw(); };
    const remove = document.createElement('button');
    remove.type = 'button'; remove.className = 'ghost small'; remove.textContent = 'Delete';
    remove.onclick = () => { if (confirm('Delete this project?')) { projects.splice(index, 1); draw(); } };
    actions.append(up, down, hide, remove);
    box.appendChild(actions);

    editor.appendChild(box);
  });
}

function say(text, ok) {
  notice.textContent = text;
  notice.className = 'notice ' + (ok ? 'ok' : 'err');
}

async function load() {
  try {
    const response = await fetch('/api/projects', { cache: 'no-store' });
    if (response.status === 401) { location.href = '/'; return; }
    const data = await response.json();
    projects = Array.isArray(data.projects) ? data.projects : [];
    draw();
  } catch (error) { say('Could not load the project list.', false); }
}

document.getElementById('add').onclick = () => {
  projects.push({ title: 'New project', group: 'dotnet', stack: [], points: [], summary: '', repo: '', live: '' });
  draw();
};

document.getElementById('save').onclick = async () => {
  const button = document.getElementById('save');
  button.disabled = true;
  try {
    const response = await fetch('/api/projects', {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(projects)
    });
    const data = await response.json();
    if (!response.ok) { say(data.error || 'Save failed.', false); return; }
    projects = data.projects;
    draw();
    say('Saved. The site republishes in about a minute.', true);
  } catch (error) {
    say('Save failed.', false);
  } finally {
    button.disabled = false;
  }
};

load();
</script>
</body></html>`;
}

/* Server */

const server = http.createServer(async (req, res) => {
  const url = new URL(req.url, 'http://' + (req.headers.host || 'localhost'));
  const ip = (req.headers['x-forwarded-for'] || req.socket.remoteAddress || '').split(',')[0].trim();

  try {
    if (req.method === 'GET' && url.pathname === '/') {
      if (sessionIsValid(req.headers.cookie)) return send(res, 200, adminPage(), { 'Content-Type': 'text/html; charset=utf-8' });
      return send(res, 200, loginPage(''), { 'Content-Type': 'text/html; charset=utf-8' });
    }

    if (req.method === 'GET' && url.pathname === '/healthz') {
      return sendJson(res, 200, { ok: true });
    }

    if (req.method === 'POST' && url.pathname === '/login') {
      if (!sameOrigin(req)) return send(res, 403, 'Bad origin', { 'Content-Type': 'text/plain' });
      if (tooManyAttempts(ip)) {
        return send(res, 429, loginPage('Too many attempts. Try again in a few minutes.'), { 'Content-Type': 'text/html; charset=utf-8' });
      }
      const body = new URLSearchParams(await readBody(req, 4096));
      if (!passwordMatches(body.get('password') || '')) {
        noteAttempt(ip);
        return send(res, 401, loginPage('That password did not match.'), { 'Content-Type': 'text/html; charset=utf-8' });
      }
      loginAttempts.delete(ip);
      res.writeHead(302, {
        'Set-Cookie': 'sid=' + encodeURIComponent(makeSession()) + '; HttpOnly; Secure; SameSite=Lax; Path=/; Max-Age=' + SESSION_HOURS * 3600,
        Location: '/'
      });
      return res.end();
    }

    if (req.method === 'POST' && url.pathname === '/logout') {
      res.writeHead(302, { 'Set-Cookie': 'sid=; HttpOnly; Secure; SameSite=Lax; Path=/; Max-Age=0', Location: '/' });
      return res.end();
    }

    if (url.pathname === '/api/projects') {
      if (!sessionIsValid(req.headers.cookie)) return sendJson(res, 401, { error: 'Not signed in' });

      if (req.method === 'GET') {
        const { projects } = await readContent();
        return sendJson(res, 200, { projects });
      }

      if (req.method === 'PUT') {
        if (!sameOrigin(req)) return sendJson(res, 403, { error: 'Bad origin' });
        const raw = await readBody(req, 200000);
        let parsed;
        try {
          parsed = JSON.parse(raw);
        } catch (error) {
          return sendJson(res, 400, { error: 'That was not valid JSON.' });
        }
        let projects;
        try {
          projects = validateProjects(parsed);
        } catch (error) {
          return sendJson(res, 400, { error: error.message });
        }
        await writeContent(projects, 'Update projects from admin');
        return sendJson(res, 200, { ok: true, projects });
      }
    }

    send(res, 404, 'Not found', { 'Content-Type': 'text/plain' });
  } catch (error) {
    console.error(error);
    sendJson(res, 500, { error: 'Something went wrong on the server.' });
  }
});

server.listen(PORT, () => {
  console.log('Portfolio admin listening on ' + PORT);
});
