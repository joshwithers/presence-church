import definitions from './forms.json' with { type: 'json' };

const forms = { ...definitions };
for (const [id, form] of Object.entries(definitions)) {
  if (!form.welcome) continue;
  const interests = { id: 'interests', type: 'checkbox', label: 'Which next steps interest you? (optional)',
    options: form.welcome.steps.map(step => step.label), help: 'Leave these unchecked to receive all the links.' };
  forms[id] = { ...form, fields: form.fields.flatMap(field => field.id === 'message' ? [interests, field] : [field]),
    confirmation: 'Thank you for visiting. We’ve emailed your next steps and copied the church office.' };
}

const location = { id: 'location', type: 'select', label: 'Which location do you attend?', required: true,
  options: ['Gold Coast', 'Toowoomba', 'Philippines', 'Online or visiting from elsewhere'] };
const combined = definitions['prayer-requestpraise-report'];
for (const id of ['prayer-requestpraise-report', 'prayerapp']) {
  forms[id] = { ...definitions[id], fields: [location, ...definitions[id].fields] };
}
for (const [id, label, question] of [
  ['prayer-requests', 'Send a prayer request', 'What would you like prayer for?'],
  ['praise-reports', 'Share a praise report', 'What would you like to give thanks for?'],
]) {
  forms[id] = { ...combined, label, fields: [location, ...combined.fields
    .filter(field => field.id !== 'select-option')
    .map(field => field.type === 'textarea' ? { ...field, label: question } : field)] };
}

export default forms;
