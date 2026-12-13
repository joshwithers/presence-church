const $ = (id) => document.getElementById(id);
const panels = ['login', 'library', 'inbox', 'entry', 'editor'];
let current,
  currentEntry,
  nextPage,
  csvUrl,
  revision = 0;
const status = (message) => {
  $('status').textContent = message;
};
function show(panel, title) {
  for (const name of panels) $(name).hidden = name !== panel;
  $('title').textContent = title;
  document.title = title + ' | Presence Church';
}
function link(label, href) {
  const anchor = document.createElement('a');
  anchor.href = href;
  anchor.textContent = label;
  return anchor;
}
function row(list, child) {
  const li = document.createElement('li');
  li.append(child);
  list.append(li);
}
const formPath = (id) => '/api/forms/' + encodeURIComponent(id);
const formLink = (id) => '#form/' + encodeURIComponent(id);
const closureLabels = {
  expired: 'Closed · Event has ended',
  'owner-unavailable': 'Closed · Owner access removed',
  paused: 'Paused',
};
const date = (seconds) =>
  new Date(seconds * 1000).toLocaleString('en-AU', { dateStyle: 'medium', timeStyle: 'short' });
async function api(path, method = 'GET', data) {
  const options = { method, cache: 'no-store', credentials: 'same-origin' };
  if (data !== undefined)
    Object.assign(options, { headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(data) });
  const response = await fetch(path, options);
  const result = await response.json();
  if (!response.ok) {
    const error = new Error(result.message || 'The request could not be completed.');
    error.status = response.status;
    throw error;
  }
  return result;
}
function signIn() {
  clearCsv();
  current = currentEntry = null;
  $('identity').textContent = '';
  $('logout').hidden = true;
  $('back').replaceChildren();
  for (const id of ['forms-list', 'entries-list', 'answers', 'deliveries', 'fields', 'rules', 'connections'])
    $(id).replaceChildren();
  $('editor').reset();
  $('endpoint').value = $('snippet').value = '';
  $('login-form').hidden = false;
  $('code-form').hidden = true;
  $('code-form').reset();
  show('login', 'Sign in');
}
function clearCsv() {
  if (csvUrl) URL.revokeObjectURL(csvUrl);
  csvUrl = undefined;
}
async function downloadCsv(path, filename, generation) {
  status('Preparing CSV download…');
  const chunks = [];
  let next = path + '?part=first';
  do {
    const response = await fetch(next, { credentials: 'same-origin', cache: 'no-store', redirect: 'error' });
    if (!response.ok) {
      const error = new Error((await response.json()).message || 'Download interrupted. Please try again.');
      error.status = response.status;
      throw error;
    }
    if (!response.headers.get('Content-Type')?.startsWith('text/csv'))
      throw new Error('The CSV download was interrupted.');
    chunks.push(await response.blob());
    if (generation !== revision) return;
    next = response.headers.get('X-CSV-Next');
    if (next && !next.startsWith(path + '?part=')) throw new Error('The CSV download was interrupted.');
  } while (next);
  csvUrl = URL.createObjectURL(new Blob(chunks, { type: 'text/csv;charset=utf-8' }));
  const save = link('Save CSV', csvUrl);
  save.download = filename;
  status('Your CSV is ready. ');
  $('status').append(save);
  save.click();
}
function handle(id, event, fn) {
  $(id).addEventListener(event, async (e) => {
    e.preventDefault();
    const control = e.submitter || (e.currentTarget.tagName === 'BUTTON' && e.currentTarget);
    if (control) control.disabled = true;
    try {
      await fn(e);
    } catch (error) {
      if (error.status === 401 && !['code-form', 'login-form'].includes(id)) signIn();
      status(error.message || 'Check your connection and try again.');
      $('status').focus();
    } finally {
      if (control) control.disabled = false;
    }
  });
}
handle('login-form', 'submit', async (e) => {
  const result = await api('/api/login', 'POST', { email: e.target.elements.email.value });
  status(result.message);
  $('login-form').hidden = true;
  $('code-form').hidden = false;
  $('code-form').elements.code.focus();
});
handle('code-form', 'submit', async (e) => {
  await api('/api/login/verify', 'POST', { code: e.target.elements.code.value });
  e.target.reset();
  await navigate();
});
handle('again', 'click', () => {
  signIn();
  status('');
  $('login-form').elements.email.focus();
});
handle('logout', 'click', async () => {
  await api('/api/logout', 'POST', {});
  revision++;
  signIn();
  history.replaceState(null, '', location.pathname);
  status('Signed out.');
});
function drawEntries(page, append = false) {
  const list = $('entries-list');
  if (!append) list.replaceChildren();
  for (const item of page.items)
    row(
      list,
      link(
        date(item.received) + ' · ' + (item.reviewed ? 'Reviewed' : 'New') + ' · ' + item.id.slice(0, 8),
        formLink(current.id) + '/entry/' + item.id
      )
    );
  if (!list.childElementCount) row(list, 'No entries yet.');
  nextPage = page.next;
  $('more').hidden = !nextPage;
}
handle('more', 'click', async () => {
  const generation = revision;
  const page = await api(formPath(current.id) + '/entries?before=' + nextPage);
  if (generation === revision) drawEntries(page, true);
});
function entryView(entry) {
  currentEntry = entry;
  $('entry-time').textContent = date(entry.received) + ' · ' + entry.id;
  $('review').textContent = entry.reviewed ? 'Mark as new' : 'Mark as reviewed';
  const answers = $('answers');
  answers.replaceChildren();
  for (const answer of entry.answers) {
    const group = document.createElement('div'),
      dt = document.createElement('dt'),
      dd = document.createElement('dd');
    dt.textContent = answer.label;
    dd.textContent = answer.display;
    group.append(dt, dd);
    answers.append(group);
  }
  const list = $('deliveries');
  list.replaceChildren();
  if (entry.handoff) row(list, entry.handoff + (entry.testing ? ' · Simulated' : ' · Handoff offered'));
  for (const job of entry.deliveries) {
    const fragment = document.createDocumentFragment();
    const states = {
      sent: job.channel === 'email' ? 'Accepted by mail service' : 'Accepted by provider',
      pending: 'Queued',
      preparing: 'Preparing',
      skipped: 'Skipped',
      simulated: 'Simulated',
      sending: 'Sending',
      suppressed: 'Recipient hourly limit reached',
      limited: 'Daily service limit reached',
      failed: 'Failed',
      unconfirmed: 'Acceptance unconfirmed',
    };
    const details = document.createElement('details'),
      summary = document.createElement('summary'),
      body = document.createElement('p');
    summary.textContent = job.kind + ' · ' + states[job.state];
    body.className = 'message-body';
    body.textContent = job.body;
    const recipients = [job.recipient, ...(job.copies || [])].filter(Boolean).join(', ');
    details.append(summary);
    if (job.channel === 'email')
      details.append((recipients || 'Church inbox pending configuration') + ' · ' + job.subject);
    else if (recipients) details.append(recipients);
    if (job.accepted) details.append(' · ' + date(job.accepted));
    if (job.provider_id && job.channel !== 'email') details.append(' · Receipt ' + job.provider_id);
    if (job.composition_note) details.append(' · ' + job.composition_note);
    if (job.detail) details.append(' · ' + job.detail);
    if (job.body) details.append(body);
    fragment.append(details);
    if (['failed', 'unconfirmed', 'limited'].includes(job.state)) {
      const button = document.createElement('button');
      button.type = 'button';
      button.textContent =
        job.state === 'unconfirmed' ? 'Retry after checking provider activity' : 'Retry delivery';
      button.addEventListener('click', async () => {
        button.disabled = true;
        try {
          await api(formPath(current.id) + '/entries/' + entry.id + '/retry/' + job.id, 'POST', {});
          await navigate();
        } catch (error) {
          status(error.message);
          button.disabled = false;
        }
      });
      fragment.append(' ', button);
    }
    row(list, fragment);
  }
}
handle('review', 'click', async () => {
  await api(formPath(current.id) + '/entries/' + currentEntry.id, 'PATCH', {
    reviewed: !currentEntry.reviewed,
  });
  await navigate();
});
handle('copy', 'click', async () => {
  try {
    await navigator.clipboard.writeText($('snippet').value);
    status('HTML copied.');
  } catch {
    $('snippet').focus();
    $('snippet').select();
    status('Select Copy to copy the highlighted HTML.');
  }
});

function editorRow(kind, values = {}) {
  const el = $(kind + '-row').content.firstElementChild.cloneNode(true);
  const get = (key) => el.querySelector('[data-key="' + key + '"]');
  for (const [key, value] of Object.entries(values)) {
    const input = get(key);
    if (!input) continue;
    if (input.type === 'checkbox') input.checked = value;
    else input.value = Array.isArray(value) ? value.join('\n') : value;
  }
  function sync() {
    if (kind === 'field') {
      const choices = ['checkbox', 'select'].includes(get('type').value);
      el.querySelector('[data-choices]').hidden = !choices;
      get('options').required = choices;
    } else {
      const ai = get('mode').value === 'ai',
        fixed = get('toType').value === 'fixed';
      el.querySelector('[data-body]').textContent = ai ? 'AI prompt' : 'Message';
      el.querySelector('[data-fallback]').hidden = !ai;
      get('fallback').required = ai;
      el.querySelector('[data-destination]').textContent = fixed
        ? 'Recipient email address'
        : 'Recipient field key';
      get('to').type = fixed ? 'email' : 'text';
    }
  }
  el.addEventListener('change', sync);
  el.querySelector('[data-remove]').addEventListener('click', () => el.remove());
  $(kind + 's').append(el);
  sync();
  return el;
}
function openEditor(form) {
  const editor = $('editor');
  editor.reset();
  editor.elements.title.value = form?.title || '';
  editor.elements.active.disabled = ['expired', 'owner-unavailable'].includes(form?.intakeStatus);
  editor.elements.active.checked = !editor.elements.active.disabled && (form?.active ?? true);
  $('editor-intake').textContent = editor.elements.active.disabled ? closureLabels[form.intakeStatus] : '';
  $('fields').replaceChildren();
  $('rules').replaceChildren();
  $('add-field').hidden = Boolean(form?.native);
  $('field-help').textContent = form?.native
    ? 'The church website supplies these fields. Use their keys in email rules.'
    : 'Field keys connect your HTML inputs to their answers.';
  for (const field of form?.fields || [
    { id: 'name', label: 'Name', type: 'text', required: true },
    { id: 'email', label: 'Email address', type: 'email', required: true },
  ]) {
    if (form?.native) {
      if (field.type !== 'section') {
        const p = document.createElement('p');
        p.textContent = (field.label || field.options?.[0]) + ' · ' + field.id;
        $('fields').append(p);
      }
    } else editorRow('field', field);
  }
  $('default-mail').textContent = form?.handoff
    ? 'Add an email rule to notify someone about this request.'
    : form?.native
      ? 'Every entry goes to the church inbox assigned to this form.' +
        (form.welcome ? ' Visitors also receive their campus next steps.' : '')
      : 'Every entry goes to the form owner at ' + (form?.owner || $('identity').textContent) + '.';
  const choices = $('connections');
  choices.replaceChildren();
  for (const option of form?.connectionOptions || []) {
    const label = document.createElement('label');
    label.className = 'check';
    const input = document.createElement('input');
    input.type = 'checkbox';
    input.value = option.id;
    input.dataset.version = option.version || '';
    input.checked = option.selected;
    input.disabled = Boolean(option.unavailable);
    label.append(input, [option.label, option.provider, option.description].filter(Boolean).join(' · '));
    if (form.connections.includes(option.id) && !option.selected)
      label.append(' · Settings changed. Saving with this box clear disconnects the service.');
    choices.append(label);
  }
  $('connection-settings').hidden = !choices.childElementCount;
  for (const rule of form?.rules || []) editorRow('rule', rule);
}
function editorRows(name) {
  return Array.from($(name).children, (el) =>
    Object.fromEntries(
      Array.from(el.querySelectorAll('[data-key]'), (input) => {
        let value = input.type === 'checkbox' ? input.checked : input.value;
        if (input.dataset.key === 'options')
          value = value
            .split('\n')
            .map((v) => v.trim())
            .filter(Boolean);
        return [input.dataset.key, value];
      })
    )
  );
}
handle('add-field', 'click', () => editorRow('field').querySelector('input').focus());
handle('add-rule', 'click', () => editorRow('rule').querySelector('select').focus());
handle('editor', 'submit', async (e) => {
  const form = current;
  const selected = Array.from($('connections').querySelectorAll('input:checked'));
  const data = {
    title: e.target.elements.title.value,
    active: e.target.elements.active.disabled ? form.active : e.target.elements.active.checked,
    rules: editorRows('rules'),
    connections: selected.map((input) => input.value),
    connectionVersions: Object.fromEntries(selected.map((input) => [input.value, input.dataset.version])),
    version: form?.version,
  };
  if (!form?.native) data.fields = editorRows('fields');
  const saved = await api(form ? formPath(form.id) : '/api/forms', form ? 'PUT' : 'POST', data);
  location.hash = formLink(saved.id);
});
async function navigate() {
  const generation = ++revision;
  clearCsv();
  current = currentEntry = null;
  show(null, 'Forms');
  status('Opening forms…');
  $('back').replaceChildren();
  const parts = location.hash.slice(1).split('/');
  try {
    const library = await api('/api/forms');
    if (generation !== revision) return;
    $('identity').textContent = library.email;
    $('logout').hidden = false;
    if (parts[0] === 'new') {
      openEditor(null);
      show('editor', 'Create form');
      $('back').append(link('All forms', '#'));
    } else if (parts[0] === 'form' && parts[1]) {
      const path = formPath(parts[1]);
      const { form, endpoint, html } = await api(path);
      if (generation !== revision) return;
      current = form;
      $('back').append(link('All forms', '#'));
      if (parts[2]) $('back').append(link(form.title, formLink(form.id)));
      if (parts[2] === 'edit') {
        openEditor(form);
        show('editor', 'Form settings');
      } else if (parts[2] === 'entry' && parts[3]) {
        const entry = await api(path + '/entries/' + encodeURIComponent(parts[3]));
        if (generation !== revision) return;
        entryView(entry);
        show('entry', 'Entry');
      } else {
        const page = await api(path + '/entries');
        if (generation !== revision) return;
        $('endpoint').value = endpoint;
        $('inbox-intake').textContent = closureLabels[form.intakeStatus] || '';
        $('snippet').value = html;
        $('edit').href = formLink(form.id) + '/edit';
        $('export').href = path + '/entries.csv';
        drawEntries(page);
        show('inbox', form.title);
      }
    } else {
      const list = $('forms-list');
      list.replaceChildren();
      for (const form of library.forms)
        row(
          list,
          link(
            [form.title, form.native && form.id, closureLabels[form.intakeStatus]]
              .filter(Boolean)
              .join(' · '),
            formLink(form.id)
          )
        );
      if (!library.forms.length) row(list, 'No forms yet.');
      show('library', 'Forms');
    }
    $('main').focus();
    status('');
    if (parts[0] === 'download' || (current && parts[2] === 'download')) {
      const path = current ? formPath(current.id) + '/entries.csv' : '/api/entries.csv';
      history.replaceState(null, '', current ? formLink(current.id) : location.pathname);
      await downloadCsv(path, 'presence-' + (current?.id || 'all-entries') + '.csv', generation);
    }
  } catch (error) {
    if (generation !== revision) return;
    if (error.status === 401) {
      signIn();
      status('');
    } else {
      $('back').replaceChildren(link('All forms', '#'));
      status(error.message);
    }
  }
}
window.addEventListener('hashchange', navigate);
window.addEventListener('pageshow', (event) => {
  if (event.persisted) navigate();
});
navigate();
