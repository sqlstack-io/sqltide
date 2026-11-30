const themeButton = document.querySelector('.theme-toggle');

function updateThemeButton() {
  const dark = document.documentElement.dataset.theme === 'dark';
  themeButton.setAttribute('aria-label', `Switch to ${dark ? 'light' : 'dark'} theme`);
  themeButton.setAttribute('aria-pressed', String(dark));
}

updateThemeButton();
themeButton.hidden = false;
themeButton.addEventListener('click', () => {
  const theme = document.documentElement.dataset.theme === 'dark' ? 'light' : 'dark';
  document.documentElement.dataset.theme = theme;
  updateThemeButton();
  try { localStorage.setItem('starlight-theme', theme); } catch {}
});

for (const button of document.querySelectorAll('[data-copy]')) {
  button.hidden = false;
  button.addEventListener('click', async () => {
    const status = document.querySelector('#copy-status');
    try {
      await navigator.clipboard.writeText(button.dataset.copy);
      button.textContent = 'Copied';
      status.textContent = `Copied: ${button.dataset.copy}`;
      setTimeout(() => { button.textContent = 'Copy'; }, 1800);
    } catch {
      status.textContent = 'Copy unavailable. Select and copy the command text.';
    }
  });
}

// On wide screens the walkthrough shows one step at a time, picked from a list of all five.
const steps = document.querySelector('.steps');
if (steps) {
  const stepper = document.createElement('div');
  stepper.className = 'stepper';
  const nav = document.createElement('nav');
  nav.className = 'step-nav';
  nav.setAttribute('aria-label', 'Walkthrough steps');
  const pairs = [];
  const show = (step) => {
    for (const [button, el] of pairs) {
      const on = el === step;
      el.classList.toggle('is-active', on);
      if (on) button.setAttribute('aria-current', 'step');
      else button.removeAttribute('aria-current');
      button.setAttribute('aria-expanded', String(on));
    }
  };
  for (const el of steps.querySelectorAll('.step')) {
    const [n, label] = el.querySelector('.step-number').textContent.split('·').map((part) => part.trim());
    const button = document.createElement('button');
    button.type = 'button';
    const number = document.createElement('span');
    number.className = 'n';
    number.textContent = n;
    const title = document.createElement('span');
    title.textContent = label;
    button.append(number, title);
    el.id ||= `step-${n}`;
    el.tabIndex = -1;
    button.setAttribute('aria-controls', el.id);
    button.addEventListener('click', () => {
      show(el);
      // Screen readers follow focus to the step that just appeared.
      el.focus({ preventScroll: true });
    });
    nav.append(button);
    pairs.push([button, el]);
  }
  steps.before(stepper);
  stepper.append(nav, steps);
  show(pairs[0][1]);
}
