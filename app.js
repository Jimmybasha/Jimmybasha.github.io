// Renders the project list from projects.json.
// The admin page edits that file; this script only reads it.
// If the fetch fails, a plain list of the repositories is shown instead.

(function () {
  var fallback = [
    { title: 'Mafioso', repo: 'https://github.com/Jimmybasha/Mafioso' },
    { title: 'CRUD Application', repo: 'https://github.com/Jimmybasha/Company-Project' },
    { title: 'LingoNerds', repo: 'https://github.com/Jimmybasha/geminiteacher' },
    { title: 'Online Exam App', repo: 'https://github.com/Jimmybasha/Online_Exam' },
    { title: 'ToDo App', repo: 'https://github.com/Jimmybasha/To-do-App' },
    { title: 'Islamy', repo: 'https://github.com/Jimmybasha/islamiapp' }
  ];

  var groups = { dotnet: document.getElementById('work-dotnet'), flutter: document.getElementById('work-flutter') };

  function el(tag, className, text) {
    var node = document.createElement(tag);
    if (className) node.className = className;
    if (text) node.textContent = text;
    return node;
  }

  function link(label, url, extraClass) {
    var a = el('a', extraClass || 'entry-link');
    a.href = url;
    a.appendChild(document.createTextNode(label));
    var arrow = el('span', 'arrow', '\u2197');
    arrow.setAttribute('aria-hidden', 'true');
    a.appendChild(arrow);
    return a;
  }

  function renderEntry(project, index) {
    var entry = el('article', 'entry');

    var num = el('div', 'entry-index', String(index).padStart(2, '0'));
    num.setAttribute('aria-hidden', 'true');

    var body = el('div', 'entry-body');

    var top = el('div', 'entry-top');
    top.appendChild(el('h4', 'entry-title', project.title));
    if (project.status) top.appendChild(el('span', 'entry-status', project.status));
    body.appendChild(top);

    if (project.stack && project.stack.length) {
      var meta = el('p', 'entry-meta');
      project.stack.forEach(function (item) {
        meta.appendChild(el('span', null, item));
      });
      body.appendChild(meta);
    }

    if (project.summary) body.appendChild(el('p', 'entry-summary', project.summary));

    if (project.points && project.points.length) {
      var points = el('ul', 'entry-points');
      project.points.forEach(function (point) {
        points.appendChild(el('li', null, point));
      });
      body.appendChild(points);
    }

    var links = el('ul', 'entry-links');
    var repoLinks = project.repos && project.repos.length
      ? project.repos
      : (project.repo ? [{ label: 'Repository', url: project.repo }] : []);
    repoLinks.forEach(function (item) {
      var li = el('li');
      li.appendChild(link(item.label, item.url));
      links.appendChild(li);
    });
    if (project.live) {
      var liveLi = el('li');
      liveLi.appendChild(link('Live site', project.live));
      links.appendChild(liveLi);
    }
    if (links.children.length) body.appendChild(links);

    entry.appendChild(num);
    entry.appendChild(body);
    return entry;
  }

  function render(projects) {
    Object.keys(groups).forEach(function (key) {
      if (groups[key]) groups[key].textContent = '';
    });

    var counters = { dotnet: 0, flutter: 0 };

    projects.forEach(function (project) {
      if (project.visible === false) return;
      var target = groups[project.group] || groups.dotnet;
      if (!target) return;
      counters[project.group] = (counters[project.group] || 0) + 1;
      target.appendChild(renderEntry(project, counters[project.group]));
    });
  }

  function renderFallback() {
    render(fallback.map(function (item) {
      return { title: item.title, group: 'dotnet', repo: item.repo, stack: [] };
    }));
  }

  if (!window.fetch) {
    renderFallback();
    return;
  }

  fetch('projects.json', { cache: 'no-cache' })
    .then(function (response) {
      if (!response.ok) throw new Error('bad response');
      return response.json();
    })
    .then(function (data) {
      if (!Array.isArray(data) || !data.length) throw new Error('empty');
      render(data);
    })
    .catch(function () {
      renderFallback();
    });
})();
