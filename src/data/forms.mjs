import definitions from './forms.json' with { type: 'json' };
import lists from './mailing-lists.json' with { type: 'json' };
import questions from './disc.json' with { type: 'json' };

/** @typedef {{id?:string, label:string, type:string, options?:string[], required?:boolean}} SiteField */
/** @type {Record<string, {label:string, inbox:string, fields:SiteField[], inputFields?:SiteField[], scales?:object[], welcome?:object, confirmation?:string, handoff?:{provider:string, action:string, fields:string[], trap?:string}}>} */
const forms = { ...definitions };
for (const [id, form] of Object.entries(definitions)) {
  if (!form.welcome) continue;
  const interests = { id: 'interests', type: 'checkbox', label: 'Which next steps interest you? (optional)',
    options: form.welcome.steps.map(step => step.label), help: 'Leave these unchecked to receive all the links.' };
  forms[id] = { ...form, fields: form.fields.flatMap(field => field.id === 'message' ? [interests, field] : [field]),
    confirmation: 'Thank you for visiting. We’ve emailed your next steps and copied the church office.' };
}

const location = { id: 'location', type: 'select', label: 'Which location do you attend?', required: true,
  options: ['Online or visiting from elsewhere'] };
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

for (const [name,list] of Object.entries(lists)) {
  forms['newsletter-' + name] = {
    label:list.label, inbox:list.inbox,
    fields: list.fields.map(f => ({id:f.name,label:f.label,required:f.required,type:f.name === 'EMAIL' ? 'email' : 'text'})),
    handoff: {provider:'Mailchimp', action:list.action, fields:['EMAIL','FNAME','LNAME'].filter(key => list.fields.some(field => field.name === key)), trap:list.trap},
  };
}
const person = {id:'person', label:'Your name (optional)', type:'text'};
const scales = Object.entries(questions).map(([group,items]) => ({
  id:'total-' + group.toLowerCase(), label:group + ' total',
  questions:items.map((label,i) => ({id:group+i,label,type:'radio',options:['1','2','3','4','5'],required:true})),
}));
forms['disc-assessment'] = {
  label:'DISC leadership assessment', inbox:'office', scales,
  inputFields:[...scales.flatMap(scale => scale.questions),person],
  fields:[person,...scales.map(({id,label}) => ({id,label,type:'number',required:true}))],
};
forms['toowoomba-paypal'] = {
  label:'Toowoomba online giving', inbox:'toowoomba',
  fields:[{id:'hosted_button_id',label:'PayPal donation button',type:'hidden',options:['HWK5YUJ2XQNV2'],required:true}],
  handoff:{provider:'PayPal',action:'https://www.paypal.com/donate',fields:['hosted_button_id']},
};

export default forms;
