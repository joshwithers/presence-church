import { escape } from '../worker/form-fields.mjs';

export function embed(form, env) {
  const action = env.CRM_ORIGIN + '/f/' + form.id;
  const safe = (value) => escape(String(value ?? ''));
  const lines = ['<form method="post" action="' + safe(action) + '">'];
  for (const field of form.inputFields || form.fields) {
    const label = safe(field.label || field.options?.[0]);
    const name = safe(field.id);
    const req = field.required ? ' required' : '';
    if (field.type === 'hidden') {
      lines.push('  <input type="hidden" name="' + name + '" value="' + safe(field.options[0]) + '">');
    } else if (field.type === 'radio') {
      lines.push('  <fieldset><legend>' + label + '</legend>');
      for (const option of field.options)
        lines.push(
          '    <label><input type="radio" name="' +
            name +
            '" value="' +
            safe(option) +
            '"' +
            req +
            '> ' +
            safe(option) +
            '</label>'
        );
      lines.push('  </fieldset>');
    } else if (field.type === 'section') {
      lines.push('  <p><strong>' + label + '</strong></p>');
    } else if (field.type === 'checkbox') {
      lines.push('  <fieldset><legend>' + label + (req ? ' (required)' : '') + '</legend>');
      for (const option of field.options)
        lines.push(
          '    <label><input type="checkbox" name="' +
            name +
            '" value="' +
            safe(option) +
            '"' +
            (field.options.length === 1 ? req : '') +
            '> ' +
            safe(option) +
            '</label>'
        );
      lines.push('  </fieldset>');
    } else {
      let control;
      if (field.type === 'textarea')
        control = '<textarea name="' + name + '"' + req + ' maxlength="6000"></textarea>';
      else if (field.type === 'select')
        control =
          '<select name="' +
          name +
          '"' +
          req +
          '><option value="">Select an option</option>' +
          field.options.map((o) => '<option>' + safe(o) + '</option>').join('') +
          '</select>';
      else control = '<input type="' + safe(field.type) + '" name="' + name + '"' + req + '>';
      lines.push('  <label>' + label + (req ? ' (required)' : '') + ' ' + control + '</label>');
    }
    if (field.help) lines.push('  <small>' + safe(field.help) + '</small>');
  }
  lines.push(
    '  <label hidden>Leave empty <input name="_website" autocomplete="off" tabindex="-1"></label>',
    '  <div class="cf-turnstile" data-sitekey="' +
      safe(env.TURNSTILE_SITE_KEY) +
      '" data-action="church_form" data-cdata="' +
      safe(form.id) +
      '"></div>',
    '  <button type="submit">' + (form.handoff?.provider === 'Mailchimp' ? 'Subscribe' : 'Submit') + '</button>',
    '</form>',
    '<script src="https://challenges.cloudflare.com/turnstile/v0/api.js" async defer></script>'
  );
  return { endpoint: action, html: lines.join('\n') };
}
