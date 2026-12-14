// Renders the project cards from projects.json.
// The admin page edits that file; this script only reads it.
// Live projects get a lazy iframe of the real site inside the card.

(function () {
  var fallback = [
    { title: 'Mafioso', repo: 'https://github.com/Jimmybasha/Mafioso' },
    { title: 'CRUD Application', repo: 'https://github.com/Jimmybasha/Company-Project' },
    { title: 'LingoNerds', repo: 'https://github.com/Jimmybasha/geminiteacher' },
    { title: 'Online Exam App', repo: 'https://github.com/Jimmybasha/Online_Exam' },
    { title: 'ToDo App', repo: 'https://github.com/Jimmybasha/To-do-App' },
    { title: 'Islamy', repo: 'https://github.com/Jimmybasha/islamiapp' }
  ];

  var groups = {
    dotnet: document.getElementById('cards-dotnet'),
    flutter: document.getElementById('cards-flutter')
  };

  function el(tag, className, text) {
    var node = document.createElement(tag);
    if (className) node.className = className;
    if (text) node.textContent = text;
    return node;
  }

  function link(label, url) {
    var a = el('a', 'card-link');
    a.href = url;
    a.appendChild(document.createTextNode(label));
    var arrow = el('span', 'arrow', '\u2197');
    arrow.setAttribute('aria-hidden', 'true');
    a.appendChild(arrow);
    return a;
  }

  function preview(project) {
    var wrap = el('div', 'preview');

    var label = el('span', 'preview-label');
    label.appendChild(el('span', 'preview-dot'));
    label.appendChild(document.createTextNode('Live'));
    wrap.appendChild(label);

    var frame = document.createElement('iframe');
    frame.src = project.live;
    frame.loading = 'lazy';
    frame.title = 'Live preview of ' + project.title;
    frame.setAttribute('scrolling', 'no');
    frame.setAttribute('tabindex', '-1');
    frame.setAttribute('referrerpolicy', 'no-referrer');
    frame.setAttribute('sandbox', 'allow-scripts allow-same-origin allow-forms');
    wrap.appendChild(frame);

    var open = el('a', 'preview-open', 'Open live site \u2197');
    open.href = project.live;
    open.setAttribute('aria-label', 'Open the live site for ' + project.title);
    wrap.appendChild(open);

    return wrap;
  }

  function card(project) {
    var node = el('article', 'card');

    if (project.live) node.appendChild(preview(project));

    var body = el('div', 'card-body');

    var top = el('div', 'card-top');
    top.appendChild(el('h4', 'card-title', project.title));
    if (project.status) top.appendChild(el('span', 'chip', project.status));
    body.appendChild(top);

    if (project.stack && project.stack.length) {
      var meta = el('p', 'card-meta');
      project.stack.forEach(function (item) {
        meta.appendChild(el('span', null, item));
      });
      body.appendChild(meta);
    }

    if (project.summary) body.appendChild(el('p', 'card-summary', project.summary));

    if (project.points && project.points.length) {
      var points = el('ul', 'card-points');
      project.points.forEach(function (point) {
        points.appendChild(el('li', null, point));
      });
      body.appendChild(points);
    }

    var links = el('ul', 'card-links');
    var repos = project.repos && project.repos.length
      ? project.repos
      : (project.repo ? [{ label: 'Repository', url: project.repo }] : []);
    repos.forEach(function (item) {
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

    node.appendChild(body);
    return node;
  }

  function render(projects) {
    Object.keys(groups).forEach(function (key) {
      if (groups[key]) groups[key].textContent = '';
    });

    projects.forEach(function (project) {
      if (project.visible === false) return;
      var target = groups[project.group] || groups.dotnet;
      if (target) target.appendChild(card(project));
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
