import { digest, requireThat } from './security.mjs';

export async function entryList(db, formId, cursor) {
  requireThat(!cursor || /^[a-f0-9-]{36}$/.test(cursor), 400, 'Invalid page.');
  const { results } = await db
    .prepare(
      `SELECT id,received,reviewed FROM entries
    WHERE form_id=? AND rowid < COALESCE((SELECT rowid FROM entries WHERE form_id=? AND id=?),?)
    ORDER BY rowid DESC LIMIT 51`
    )
    .bind(formId, formId, cursor || '', cursor ? 0 : Number.MAX_SAFE_INTEGER)
    .all();
  return { items: results.slice(0, 50), next: results.length > 50 ? results[49].id : null };
}
export async function entryDetail(db, formId, id) {
  const row = await db
    .prepare(
      `SELECT id,received,reviewed,answers,json_extract(receipt,'$.handoff.provider') AS handoff,
      json_extract(receipt,'$.testing') AS testing FROM entries WHERE form_id=? AND id=?`
    )
    .bind(formId, id)
    .first();
  requireThat(row, 404, 'Entry not found.');
  const { results } = await db
    .prepare(
      `WITH jobs AS (SELECT rowid AS sequence,*,CASE WHEN json_valid(payload) THEN payload ELSE '{}' END AS data
      FROM deliveries WHERE entry_id=?)
     SELECT id,kind,channel,state,detail,attempts,composition_note,accepted,provider_id,
    json_extract(data,'$.to') AS recipient,json_extract(data,'$.cc') AS copies,json_extract(data,'$.subject') AS subject,
    COALESCE(prepared_body,json_extract(data,'$.text')) AS body FROM jobs ORDER BY sequence`
    )
    .bind(id)
    .all();
  return {
    ...row,
    answers: JSON.parse(row.answers),
    deliveries: results.map((delivery) => ({ ...delivery, copies: JSON.parse(delivery.copies || '[]') })),
  };
}
// Quote every cell, retain embedded newlines, neutralise spreadsheet formula prefixes.
function csvRow(values) {
  return (
    values
      .map((value) => {
        let text = String(value ?? '');
        if (/^[\s\uFEFF]*[=+@＝＋－＠-]|^[\t\r\n]/u.test(text)) text = "'" + text;
        return '"' + text.replaceAll('"', '""') + '"';
      })
      .join(',') + '\r\n'
  );
}
// Bound each HTTP response to 500 entries. The browser joins larger exports into one file.
async function exportWindow(db, ids, scope, url, downloadHash) {
  const part = url.searchParams.get('part');
  let after = 0,
    cutoff;
  const version = await digest(JSON.stringify(scope));
  if (part === null || part === 'first') {
    const row = await db
      .prepare(
        'SELECT COALESCE(MAX(rowid),0) AS cutoff FROM entries WHERE form_id IN (SELECT value FROM json_each(?))'
      )
      .bind(ids)
      .first();
    cutoff = row.cutoff;
  } else {
    const match = /^(\d{1,16})\.(\d{1,16})\.([a-f0-9]{64})$/.exec(part);
    requireThat(match, 400, 'Invalid export page.');
    after = Number(match[1]);
    cutoff = Number(match[2]);
    requireThat(Number.isSafeInteger(cutoff) && after > 0 && after < cutoff, 400, 'Invalid export range.');
    requireThat(match[3] === version, 409, 'Form access or settings changed. Start the download again.');
  }
  const { last } = await db
    .prepare(
      `SELECT MAX(seq) AS last FROM (SELECT rowid AS seq FROM entries
     WHERE form_id IN (SELECT value FROM json_each(?)) AND rowid>? AND rowid<=? ORDER BY rowid LIMIT 500)`
    )
    .bind(ids, after, cutoff)
    .first();
  const next = last && last < cutoff ? url.pathname + '?part=' + [last, cutoff, version].join('.') : null;
  if (next && part === null) {
    return {
      redirect: new Response(null, {
        status: 303,
        headers: {
          Location: '/#' + downloadHash,
          Link: '<' + url.pathname + '?part=first>; rel="first"',
        },
      }),
    };
  }
  return { after, cutoff, last: last ?? after, next };
}
export async function exportCsv(db, form, url) {
  const ids = JSON.stringify([form.id]);
  const page = await exportWindow(
    db,
    ids,
    [form.id, form.version, form.fields],
    url,
    'form/' + form.id + '/download'
  );
  if (page.redirect) return page.redirect;
  // Discover historical keys as well as today's schema. A field can have been removed or renamed.
  const { results } = await db
    .prepare(
      `SELECT json_extract(j.value,'$.id') AS id,MIN(json_extract(j.value,'$.label')) AS label
    FROM entries e,json_each(e.answers) j WHERE e.form_id=? AND e.rowid<=? GROUP BY 1 ORDER BY 1`
    )
    .bind(form.id, page.cutoff)
    .all();
  const columns = new Map(
    form.fields.filter((f) => f.type !== 'section').map((f) => [f.id, f.label || f.options?.[0] || f.id])
  );
  for (const { id, label } of results) if (!columns.has(id)) columns.set(id, label);
  return csvDownload(
    db,
    ids,
    page,
    'presence-' + form.id,
    [
      'Entry ID',
      'Received (UTC)',
      'Reviewed',
      ...Array.from(columns, ([id, label]) => label + ' [' + id + ']'),
    ],
    (row, answers) => {
      const values = new Map(answers.map((a) => [a.id, a.values.join('\n')]));
      return [
        [
          row.id,
          new Date(row.received * 1000).toISOString(),
          row.reviewed ? 'Yes' : 'No',
          ...Array.from(columns.keys(), (k) => values.get(k)),
        ],
      ];
    }
  );
}
export async function exportAllCsv(db, forms, url) {
  const names = new Map(forms.map((f) => [f.id, f.title]));
  const ids = JSON.stringify([...names.keys()]);
  const page = await exportWindow(
    db,
    ids,
    [...names].sort(([a], [b]) => a.localeCompare(b)),
    url,
    'download'
  );
  if (page.redirect) return page.redirect;
  return csvDownload(
    db,
    ids,
    page,
    'presence-all-entries',
    ['Form ID', 'Form name', 'Entry ID', 'Received (UTC)', 'Reviewed', 'Field key', 'Field label', 'Answer'],
    (row, answers) =>
      answers.map((answer) => [
        row.form_id,
        names.get(row.form_id),
        row.id,
        new Date(row.received * 1000).toISOString(),
        row.reviewed ? 'Yes' : 'No',
        answer.id,
        answer.label,
        answer.values.join('\n'),
      ])
  );
}
function csvDownload(db, ids, page, filename, headers, toRows) {
  let after = page.after;
  const encoder = new TextEncoder();
  const stream = new ReadableStream({
    start(c) {
      if (!after) c.enqueue(encoder.encode('\uFEFF' + csvRow(headers)));
    },
    async pull(c) {
      const { results } = await db
        .prepare(
          `SELECT rowid AS seq,form_id,id,received,reviewed,answers FROM entries
        WHERE form_id IN (SELECT value FROM json_each(?)) AND rowid>? AND rowid<=? ORDER BY rowid LIMIT 25`
        )
        .bind(ids, after, page.last)
        .all();
      for (const row of results) {
        c.enqueue(encoder.encode(toRows(row, JSON.parse(row.answers)).map(csvRow).join('')));
        after = row.seq;
      }
      if (results.length < 25 || after === page.last) c.close();
    },
  });
  return new Response(stream, {
    headers: {
      'Content-Type': 'text/csv; charset=utf-8',
      'Content-Disposition': 'attachment; filename="' + filename + '.csv"',
      ...(page.next && { 'X-CSV-Next': page.next }),
    },
  });
}
