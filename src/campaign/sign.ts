const find = <T extends HTMLElement = HTMLElement>(selector: string) => document.querySelector<T>(selector)!;

async function count(refresh = false) {
  const display = document.querySelector<HTMLElement>('[data-count]');
  try {
    const response = await fetch('/api/petition/count', { cache: refresh ? 'no-store' : 'default' });
    if (!response.ok) throw new Error();
    const { verified } = await response.json();
    if (verified === null) {
      if (display) display.textContent = 'Signing hasn’t opened yet. Only confirmed signatures will count.';
      return false;
    }
    if (!Number.isSafeInteger(verified) || verified < 0) throw new Error();
    if (!display) return true;
    const total = document.createElement('strong');
    total.textContent = verified.toLocaleString('en-US');
    display.replaceChildren(total, verified === 1 ? ' verified signature' : ' verified signatures');
    return true;
  } catch {
    if (display) display.textContent = 'The verified count is temporarily unavailable. Please try again later.';
    return false;
  }
}

function sharing(message: HTMLElement) {
  const url = location.origin + '/petition';
  const text = 'Help us get Sweetwater Road, Temple Street, US 78 and the railroad crossing studied together.';
  const body = encodeURIComponent(text + ' ' + url);
  find<HTMLAnchorElement>('#sms').href = 'sms:?body=' + body;
  find<HTMLAnchorElement>('#email').href = 'mailto:?subject=Let%E2%80%99s%20fix%20Sweetwater&body=' + body;
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(url);
      message.textContent = 'Link copied.';
    } catch {
      message.textContent = 'Copy this link to share it — ' + url;
    }
  };
  find('#copy').onclick = copy;
  find('#share').onclick = async () => {
    if (!navigator.share) return copy();
    try {
      await navigator.share({ title: 'Let’s fix Sweetwater', text, url });
    } catch (error) {
      if (!(error instanceof DOMException && error.name === 'AbortError')) await copy();
    }
  };
}

function valid(form: HTMLFormElement) {
  const errors: Record<string, string> = {
    firstName: 'Enter your first name.',
    lastName: 'Enter your last name.',
    email: 'Enter a valid email address.',
    zip: 'Enter a five-digit ZIP code.',
    consent: 'Check this box to sign.',
  };
  let first: HTMLInputElement | undefined;
  for (const input of form.querySelectorAll<HTMLInputElement>('input[required]')) {
    const clear = () => {
      input.removeAttribute('aria-invalid');
      input.removeAttribute('aria-describedby');
      input.parentElement!.querySelector('.invalid')?.remove();
    };
    clear();
    if (input.validity.valid && input.value.trim() && (input.type !== 'email' || /@.+\.[^.]+$/.test(input.value)))
      continue;
    const error = document.createElement('span');
    error.className = 'invalid';
    error.id = input.name + '-error';
    error.textContent = errors[input.name];
    input.setAttribute('aria-invalid', 'true');
    input.setAttribute('aria-describedby', error.id);
    input.parentElement!.append(error);
    input.oninput = clear;
    first ??= input;
  }
  first?.focus();
  return !first;
}

export async function startPetition(standalone: boolean) {
  if (!standalone) {
    if (await count()) {
      for (const link of document.querySelectorAll('a[href="/petition"]')) link.textContent = 'Sign the petition';
    }
    return;
  }
  window.addEventListener('hashchange', () => {
    if (location.hash.startsWith('#confirm=')) location.reload();
  });
  // Fragments stay out of HTTP requests. A scanner visiting this URL cannot sign.
  const token = new URLSearchParams(location.hash.slice(1)).get('confirm');
  if (token !== null) history.replaceState(null, '', location.pathname);
  const available = await count();
  for (const link of document.querySelectorAll<HTMLAnchorElement>('.mast a[href="/petition"]')) {
    link.href = available ? '#signing' : '/#proposal';
    link.textContent = available ? 'Go to signing' : 'Read the proposal';
  }
  if (!available) return;

  const form = find<HTMLFormElement>('.signing form');
  const message = document.createElement('p');
  const again = find<HTMLButtonElement>('#again');
  const confirm = find<HTMLButtonElement>('#confirm');
  const submit = find<HTMLButtonElement>('.signing [type=submit]');
  const edit = find<HTMLButtonElement>('#edit');
  const steps = document.querySelectorAll<HTMLElement>('[data-step]');
  function show(n: number, focus = true) {
    message.textContent = '';
    message.setAttribute('role', n === 3 ? 'status' : 'alert');
    for (const step of steps) {
      const i = Number(step.dataset.step);
      if (i === n) step.setAttribute('aria-current', 'step');
      else step.removeAttribute('aria-current');
      step.toggleAttribute('data-done', i < n);
      step.querySelector<HTMLElement>('.summary')!.hidden = i === n;
      const details = step.querySelector<HTMLElement>('.details')!;
      details.hidden = i !== n;
      const title = step.querySelector('h2')!;
      title.querySelector('span')!.textContent = i === n ? 'YOU ARE HERE' : i < n ? 'DONE' : '';
      if (i === n) {
        details.append(message);
        if (focus) title.focus();
      }
    }
  }
  let timer: number | undefined;
  function cooldown(seconds: number) {
    window.clearInterval(timer);
    const until = Date.now() + seconds * 1000;
    const tick = () => {
      const left = Math.ceil((until - Date.now()) / 1000);
      again.disabled = left > 0;
      again.textContent = left > 0 ? 'Send it again in ' + left + 's' : 'Send it again';
      if (left <= 0) window.clearInterval(timer);
    };
    tick();
    timer = window.setInterval(tick, 1000);
  }
  let busy = false;
  async function post(action: 'sign' | 'confirm') {
    if (busy) return;
    busy = true;
    message.textContent = '';
    const values = new FormData(form);
    const payload =
      action === 'confirm'
        ? { token }
        : {
            ...Object.fromEntries(values),
            consent: values.has('consent'),
            updates: values.has('updates'),
          };
    const button = action === 'confirm' ? confirm : form.closest('[aria-current]') ? submit : again;
    const label = button.textContent;
    let retryIn = 0;
    button.textContent = action === 'confirm' ? 'Confirming…' : 'Sending…';
    button.disabled = edit.disabled = true;
    try {
      const response = await fetch('/api/petition/' + action, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      });
      const result = await response.json();
      if (!response.ok) {
        if (response.status === 429) {
          const seconds = Number(response.headers.get('retry-after')) || 60;
          message.textContent =
            'Please try again in ' + (seconds > 60 ? Math.ceil(seconds / 60) + ' minutes.' : seconds + ' seconds.');
          if (button === again) retryIn = seconds;
        } else {
          message.textContent = result.error.message;
          if (response.status === 410) confirm.hidden = true;
        }
        return;
      }
      if (action === 'sign' && result.status === 'pending') {
        find('#address').textContent = String(values.get('email'));
        show(2);
        retryIn = 60;
      } else if (action === 'confirm' && result.status === 'verified') {
        find('#number').textContent = '#' + result.signatureNumber;
        show(3);
        sharing(message);
        await count(true);
      } else throw new Error();
    } catch {
      message.textContent = 'We couldn’t reach the petition service. Please try again.';
    } finally {
      busy = edit.disabled = false;
      button.disabled = false;
      button.textContent = label;
      if (retryIn) cooldown(retryIn);
    }
  }
  form.onsubmit = (event) => {
    event.preventDefault();
    if (valid(form)) void post('sign');
  };
  edit.onclick = () => {
    show(1);
    find('input[name=email]').focus();
  };
  again.onclick = () => post('sign');
  confirm.onclick = () => post('confirm');
  find('#verify').hidden = token === null;
  find('#inbox').hidden = token !== null;
  show(token === null ? 1 : 2, token !== null);
}
