// Tiny client-side router so the demo exercises pushState route changes.
const app = document.getElementById('app');
const routes = { '/': 'page-home', '/settings': 'page-settings' };

function render() {
  const path = location.pathname.replace(/\/+$/, '') || '/';
  const tpl = document.getElementById(routes[path] || 'page-home');
  app.replaceChildren(tpl.content.cloneNode(true));
}

document.addEventListener('click', (e) => {
  const a = e.target.closest('a[data-link]');
  if (!a || a.origin !== location.origin) return;
  e.preventDefault();
  if (routes[a.pathname] === undefined) return alert('Not built in this demo');
  history.pushState(null, '', a.pathname);
  render();
});
// a site-level shortcut, to check the widget keeps keys away from the page while drawing
document.addEventListener('keydown', (e) => {
  if (e.key === 'g') document.body.dataset.shortcut = String(Number(document.body.dataset.shortcut || 0) + 1);
});
window.addEventListener('popstate', render);
render();
