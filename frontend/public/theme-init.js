// Aplica el tema guardado antes de pintar la página.
(function () {
  if (localStorage.getItem('color-mode') === 'light') {
    document.documentElement.classList.add('light-mode-init');
  }
  document.addEventListener('DOMContentLoaded', function () {
    if (localStorage.getItem('color-mode') === 'light') {
      document.body.classList.add('light-mode');
    }
  });
})();
