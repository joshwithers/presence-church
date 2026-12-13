const maxBytes = 64 * 1024;
const emailAddress = /^[^\s@<>,;:"]+@[^\s@<>,;:"]+\.[^\s@<>,;:"]+$/;
const isEmail = (value) =>
  typeof value === 'string' &&
  value.length <= 254 &&
  !/[\u0000-\u001f\u007f]/u.test(value) &&
  emailAddress.test(value);
const escape = (value) =>
  value.replace(
    /[&<>"']/g,
    (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]
  );

async function bodyText(request) {
  const reader = request.body?.getReader();
  if (!reader) return '';
  let size = 0;
  const chunks = [];
  while (true) {
    const { value, done } = await reader.read();
    if (done) break;
    size += value.byteLength;
    if (size > maxBytes) {
      await reader.cancel();
      throw new RangeError();
    }
    chunks.push(value);
  }
  return new Blob(chunks).text();
}

function validate(fields, body, locationOptions) {
  const answers = [];
  const valuesById = Object.create(null);
  let replyTo;
  let filled = false;
  for (const f of fields) {
    if (f.type === 'section') continue;
    const values = body
      .getAll(f.id)
      .map((value) => value.trim())
      .filter(Boolean);
    const label = f.label || f.options[0];
    const options = f.id === 'location' && locationOptions ? locationOptions : f.options;
    if (f.required && !values.length) return { error: 'Please complete “' + label + '”.' };
    if (f.type !== 'checkbox' && values.length > 1)
      return { error: 'Please enter one answer for “' + label + '”.' };
    for (const value of values) {
      if (
        value.length > (f.type === 'textarea' ? 6000 : 500) ||
        (f.type !== 'textarea' && /[\r\n]/.test(value))
      )
        return { error: 'Please check the entry for “' + label + '”.' };
      if (options && !options.includes(value))
        return { error: 'Please select a listed option for “' + label + '”.' };
      if (f.type === 'email') {
        if (!isEmail(value)) return { error: 'Please enter a valid email address.' };
        replyTo ??= value;
      }
      if (f.type === 'number' && !/^-?\d+$/.test(value))
        return { error: 'Please enter a whole number for “' + label + '”.' };
      if (f.type === 'date') {
        const date = new Date(value + 'T00:00:00Z');
        if (
          !/^\d{4}-\d{2}-\d{2}$/.test(value) ||
          !Number.isFinite(+date) ||
          date.toISOString().slice(0, 10) !== value
        )
          return { error: 'Please enter a valid date for “' + label + '”.' };
      }
    }
    if (values.length) filled = true;
    valuesById[f.id] = [...new Set(values)];
    answers.push([
      label,
      values.length
        ? [...new Set(values)].join(', ')
        : f.type === 'checkbox'
          ? 'Not selected'
          : 'Not supplied',
    ]);
  }
  return filled
    ? { answers, replyTo, valuesById }
    : { error: 'Please enter at least one detail before sending.' };
}

// The DISC assessment has always shared the four totals and the optional name.
// Validate the individual scores before deriving the fields used for storage and mail.
function validateSubmission(form, body, locationOptions) {
  if (!form.scales) return validate(form.fields, body, locationOptions);
  const scored = validate(form.inputFields, body);
  if (scored.error) return scored;
  const totals = new URLSearchParams({ person: scored.valuesById.person[0] || '' });
  for (const scale of form.scales) {
    const total = scale.questions.reduce((sum, q) => sum + Number(scored.valuesById[q.id][0]), 0);
    totals.set(scale.id, String(total));
  }
  return validate(form.fields, totals);
}

function welcomeMessage(welcome, interests, origin) {
  const steps = welcome.steps.filter((step) => !interests.length || interests.includes(step.label));
  const links = steps.map((step) => ({ label: step.label, url: new URL(step.path, origin).href }));
  const intro =
    'Thanks for visiting Presence Church ' +
    welcome.campus +
    '. Here are some next steps you can take in your own time.';
  const signoff = 'If you have a question, reply to this email to reach the church office.';
  return {
    subject: 'Your next steps at Presence Church ' + welcome.campus,
    text: [intro, ...links.map((link) => link.label + '\n' + link.url), signoff].join('\n\n'),
    html:
      '<p>' +
      escape(intro) +
      '</p><ul>' +
      links
        .map((link) => '<li><a href="' + escape(link.url) + '">' + escape(link.label) + '</a></li>')
        .join('') +
      '</ul><p>' +
      signoff +
      '</p>',
  };
}

export { maxBytes, isEmail, escape, bodyText, validateSubmission, welcomeMessage };
