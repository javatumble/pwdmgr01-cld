(async () => {
  const $ = (id) => document.getElementById(id);
  const MIN_PASSWORD = 8;
  let setupMode = false;

  function showError(msg) {
    $('authError').textContent = msg;
    $('authError').hidden = false;
  }

  try {
    const res = await fetch('/api/auth/status');
    const status = await res.json();
    if (status.authenticated) { location.replace('/'); return; }
    setupMode = !status.configured;
  } catch {
    $('authSubtitle').textContent = 'Could not reach the server.';
    return;
  }

  if (setupMode) {
    $('authSubtitle').textContent = `Welcome! Create the username and password you'll use to open your vault (at least ${MIN_PASSWORD} characters).`;
    $('confirmRow').hidden = false;
    $('aPass2').required = true;
    $('aPass').autocomplete = 'new-password';
    $('authSubmit').textContent = 'Create account';
  } else {
    $('authSubtitle').textContent = 'Log in to open your vault.';
  }
  $('authForm').hidden = false;
  $('aUser').focus();

  $('authForm').addEventListener('submit', async (ev) => {
    ev.preventDefault();
    $('authError').hidden = true;
    const username = $('aUser').value;
    const password = $('aPass').value;

    if (setupMode) {
      if (password.length < MIN_PASSWORD) return showError(`Password must be at least ${MIN_PASSWORD} characters.`);
      if (password !== $('aPass2').value) return showError('The passwords do not match.');
    }

    const btn = $('authSubmit');
    btn.disabled = true;
    try {
      const res = await fetch(setupMode ? '/api/auth/setup' : '/api/auth/login', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ username, password }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.error || 'Something went wrong.');
      location.replace('/');
    } catch (err) {
      showError(err.message);
      btn.disabled = false;
      $('aPass').select();
    }
  });
})();
