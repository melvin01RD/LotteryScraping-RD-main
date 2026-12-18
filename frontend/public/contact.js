(() => {
  const form = document.querySelector('[data-contact]');
  const status = form.querySelector('[role=status]');
  const button = form.querySelector('button[type=submit]');
  let previous, requestId;
  document.querySelectorAll('[data-plan]').forEach(link => {
    link.addEventListener('click', () => {
      form.elements.plan.value = link.dataset.plan;
      form.elements.nombre.focus({ preventScroll: true });
    });
  });
  form.addEventListener('submit', async event => {
    event.preventDefault();
    if (button.disabled || !form.reportValidity()) return;
    const data = Object.fromEntries(new FormData(form));
    for (const key in data) data[key] = data[key].trim();
    data.origen = form.dataset.contact;
    const snapshot = JSON.stringify(data);
    button.disabled = true;
    status.textContent = 'Enviando…';
    try {
      if (previous !== snapshot) requestId = crypto.randomUUID();
      previous = snapshot;
      const response = await fetch('/api/contact', {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ ...data, requestId }), signal: AbortSignal.timeout(12000)
      });
      if (response.status === 202 && (await response.json()).ok === true) {
        previous = null;
        form.reset();
        status.textContent = 'Gracias. Tu consulta se envió correctamente.';
      } else if (response.status === 429) {
        status.textContent = 'Demasiados intentos. Espera un minuto y vuelve a intentar.';
      } else if (response.status === 400) {
        status.textContent = 'Revisa los campos. El teléfono debe tener 10 u 11 dígitos si lo incluyes.';
      } else throw new Error();
    } catch {
      status.textContent = 'No pudimos confirmar el envío. Conservamos tus datos en el formulario para que vuelvas a intentarlo.';
    } finally {
      button.disabled = false;
    }
  });
})();
