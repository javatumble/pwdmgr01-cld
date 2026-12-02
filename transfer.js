// Import/export helpers: CSV and plain-text formats. No dependencies.

const FIELDS = ['category', 'title', 'url', 'username', 'password', 'notes'];

// Accepted column / label names (case-insensitive) for each field.
const ALIASES = {
  category: ['category', 'group', 'folder', 'type'],
  title: ['title', 'name', 'site', 'site name', 'account', 'service'],
  url: ['url', 'website', 'web site', 'link', 'site url', 'login url', 'uri'],
  username: ['username', 'user name', 'user', 'login', 'login name', 'login username', 'email', 'e-mail'],
  password: ['password', 'pass', 'pwd', 'login password'],
  notes: ['notes', 'note', 'comments', 'comment', 'description'],
};

function fieldFor(key) {
  const k = String(key).trim().toLowerCase().replace(/[_]+/g, ' ');
  for (const [field, names] of Object.entries(ALIASES)) {
    if (names.includes(k)) return field;
  }
  return null;
}

const blankRecord = () => ({ category: '', title: '', url: '', username: '', password: '', notes: '' });

// ---------- Export ----------
function csvEscape(v) {
  const s = v == null ? '' : String(v);
  return /[",\r\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
}

// rows: entries with category_name, already sorted by category then title.
function toCsv(rows) {
  const lines = [['Category', 'Title', 'URL', 'Username', 'Password', 'Notes'].join(',')];
  for (const r of rows) {
    lines.push([r.category_name, r.title, r.url, r.username, r.password, r.notes].map(csvEscape).join(','));
  }
  return lines.join('\r\n') + '\r\n';
}

function toText(rows) {
  const oneLine = (v) => String(v == null ? '' : v).replace(/\r?\n/g, ' ');
  const out = [];
  let current = null;
  for (const r of rows) {
    if (r.category_name !== current) {
      current = r.category_name;
      out.push(`=== ${oneLine(current)} ===`, '');
    }
    const notes = String(r.notes || '').split(/\r?\n/);
    out.push(
      `Title: ${oneLine(r.title)}`,
      `URL: ${oneLine(r.url)}`,
      `Username: ${oneLine(r.username)}`,
      `Password: ${oneLine(r.password)}`,
      `Notes: ${notes[0]}`,
      ...notes.slice(1).map((l) => '  ' + l), // continuation lines are indented
      ''
    );
  }
  return out.join('\n') + (out.length ? '' : '');
}

// ---------- Import: CSV ----------
function parseCsvRows(text) {
  text = text.replace(/^﻿/, '');
  const firstLine = text.split(/\r?\n/, 1)[0];
  const delim = [',', ';', '\t']
    .map((d) => [d, firstLine.split(d).length])
    .sort((a, b) => b[1] - a[1])[0][0];

  const rows = [];
  let row = [];
  let field = '';
  let inQuotes = false;
  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (inQuotes) {
      if (ch === '"') {
        if (text[i + 1] === '"') { field += '"'; i++; } else inQuotes = false;
      } else field += ch;
    } else if (ch === '"' && field === '') {
      inQuotes = true;
    } else if (ch === delim) {
      row.push(field); field = '';
    } else if (ch === '\n' || ch === '\r') {
      if (ch === '\r' && text[i + 1] === '\n') i++;
      row.push(field); field = '';
      rows.push(row); row = [];
    } else field += ch;
  }
  if (field !== '' || row.length) { row.push(field); rows.push(row); }
  return rows.filter((r) => r.some((c) => c.trim() !== ''));
}

function parseCsvRecords(text) {
  const rows = parseCsvRows(text);
  if (!rows.length) return [];
  const map = rows[0].map(fieldFor);
  if (!map.some((f) => ['title', 'url', 'username', 'password'].includes(f))) {
    throw new Error('The CSV needs a header row with column names such as Category, Title, URL, Username, Password, Notes.');
  }
  return rows.slice(1).map((cells) => {
    const rec = blankRecord();
    cells.forEach((cell, i) => {
      const f = map[i];
      if (f && !rec[f]) rec[f] = (f === 'password' || f === 'notes') ? cell : cell.trim();
    });
    return rec;
  });
}

// ---------- Import: plain text ----------
function parseTextRecords(text) {
  const records = [];
  let category = '';
  let cur = null;
  let lastKey = null;

  const flush = () => {
    if (cur && (cur.title || cur.url || cur.username || cur.password)) records.push(cur);
    cur = null;
    lastKey = null;
  };

  for (const line of text.replace(/^﻿/, '').split(/\r?\n/)) {
    const header = line.match(/^\s*={2,}\s*(.+?)\s*={2,}\s*$/);
    if (header) { flush(); category = header[1]; continue; }

    // A truly empty line ends an entry. A whitespace-only line is a blank line inside Notes.
    if (line === '' || (!line.trim())) {
      if (line !== '' && cur && lastKey === 'notes') { cur.notes += '\n'; continue; }
      flush();
      continue;
    }

    // Indented line after Notes: continuation of the notes.
    if (/^\s/.test(line) && cur && lastKey === 'notes') {
      cur.notes += '\n' + line.replace(/^ {1,2}/, '');
      continue;
    }

    const m = line.match(/^\s*([A-Za-z][A-Za-z \-_]*?)\s*:[ \t]?(.*)$/);
    const field = m ? fieldFor(m[1]) : null;
    if (!field) {
      if (cur && lastKey === 'notes') cur.notes += '\n' + line.trim();
      continue;
    }
    // A second "Title" means a new entry started without a blank line in between.
    if (field === 'title' && cur && cur.title) flush();
    if (!cur) cur = { ...blankRecord(), category };
    const value = m[2].trim();
    if (field === 'category') { cur.category = value; lastKey = field; continue; }
    cur[field] = field === 'notes' ? m[2] : value;
    lastKey = field;
  }
  flush();
  records.forEach((r) => { r.notes = r.notes.replace(/\s+$/, ''); });
  return records;
}

function detectFormat(text) {
  if (/^\s*={2,}\s*.+?\s*={2,}\s*$/m.test(text)) return 'txt';
  const first = text.replace(/^﻿/, '').split(/\r?\n/).find((l) => l.trim()) || '';
  const m = first.match(/^\s*([A-Za-z][A-Za-z \-_]*?)\s*:/);
  return m && fieldFor(m[1]) ? 'txt' : 'csv';
}

module.exports = { FIELDS, toCsv, toText, parseCsvRecords, parseTextRecords, detectFormat };
