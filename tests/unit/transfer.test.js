const fs = require('fs');
const path = require('path');
const { toCsv, toText, parseCsvRecords, parseTextRecords, detectFormat } = require('../../transfer');

const rows = [
  { category_name: 'Banks', title: 'Chase, Inc', url: 'https://chase.com', username: 'me@x.com', password: 'p"a,ss:word', notes: 'line1\n\nline3 after blank' },
  { category_name: 'Banks', title: 'Ally', url: '', username: 'u', password: 'pw2', notes: '' },
  { category_name: 'Emails', title: 'Gmail', url: 'mail.google.com', username: 'a', password: 'b', notes: 'one' },
  { category_name: 'Uncategorized', title: 'Misc', url: '', username: '', password: 'zzz', notes: '' },
];
const expected = rows.map((r) => [r.category_name, r.title, r.url, r.username, r.password, r.notes]);
const flatten = (records) => records.map((r) => [r.category, r.title, r.url, r.username, r.password, r.notes]);

describe('toCsv', () => {
  test('starts with the header row', () => {
    expect(toCsv(rows).split('\r\n')[0]).toBe('Category,Title,URL,Username,Password,Notes');
  });

  test('uses CRLF line endings and ends with one', () => {
    const lines = toCsv(rows).split('\r\n');
    // header + one line per entry + the empty piece after the final CRLF
    expect(lines).toHaveLength(rows.length + 2);
    expect(lines[lines.length - 1]).toBe('');
  });

  test('quotes values that contain commas, quotes or line breaks', () => {
    const csv = toCsv(rows);
    expect(csv).toContain('"Chase, Inc"');
    expect(csv).toContain('"p""a,ss:word"');
    expect(csv).toContain('"line1\n\nline3 after blank"');
  });

  test('leaves plain values unquoted', () => {
    expect(toCsv(rows)).toContain('Banks,Ally,,u,pw2,');
  });

  test('turns null and undefined into empty cells', () => {
    const csv = toCsv([{ category_name: 'A', title: 'T', url: null, username: undefined, password: '', notes: null }]);
    expect(csv.split('\r\n')[1]).toBe('A,T,,,,');
  });

  test('returns only the header for no rows', () => {
    expect(toCsv([])).toBe('Category,Title,URL,Username,Password,Notes\r\n');
  });
});

describe('toText', () => {
  test('writes one heading per category', () => {
    const text = toText(rows);
    expect(text.split('=== Banks ===')).toHaveLength(2);
    expect(text).toContain('=== Emails ===');
    expect(text).toContain('=== Uncategorized ===');
  });

  test('writes labelled fields', () => {
    const text = toText(rows);
    expect(text).toContain('Title: Chase, Inc');
    expect(text).toContain('URL: https://chase.com');
    expect(text).toContain('Username: me@x.com');
    expect(text).toContain('Password: p"a,ss:word');
  });

  test('indents extra lines of notes', () => {
    expect(toText(rows)).toContain('Notes: line1\n  \n  line3 after blank');
  });

  test('keeps single-line fields on one line', () => {
    const text = toText([{ category_name: 'A', title: 'a\nb', url: '', username: '', password: '', notes: '' }]);
    expect(text).toContain('Title: a b');
  });

  test('returns an empty string for no rows', () => {
    expect(toText([])).toBe('');
  });
});

describe('parseCsvRecords', () => {
  test('maps headers in any order, including alternative names', () => {
    const [r] = parseCsvRecords('Name,Pass,Website,Login,Comment\nSite,pw,example.com,bob,hi');
    expect(r).toEqual({ category: '', title: 'Site', url: 'example.com', username: 'bob', password: 'pw', notes: 'hi' });
  });

  test('understands header names written with underscores', () => {
    const [r] = parseCsvRecords('user_name,password\nbob,pw');
    expect(r.username).toBe('bob');
  });

  test('detects semicolon separators', () => {
    const [r] = parseCsvRecords('Site;Login;Pass\nFoo;me;secret\n');
    expect([r.title, r.username, r.password]).toEqual(['Foo', 'me', 'secret']);
  });

  test('detects tab separators', () => {
    const [r] = parseCsvRecords('Title\tUsername\tPassword\nFoo\tme\tsecret\n');
    expect([r.title, r.username, r.password]).toEqual(['Foo', 'me', 'secret']);
  });

  test('handles quoted commas, doubled quotes and line breaks', () => {
    const csv = 'Title,Password,Notes\n"Chase, Inc","p""w","a\nb"\n';
    const [r] = parseCsvRecords(csv);
    expect([r.title, r.password, r.notes]).toEqual(['Chase, Inc', 'p"w', 'a\nb']);
  });

  test('ignores a byte-order mark and handles CRLF', () => {
    const records = parseCsvRecords('﻿Title,Password\r\nA,1\r\nB,2\r\n');
    expect(records.map((r) => r.title)).toEqual(['A', 'B']);
  });

  test('skips blank lines', () => {
    expect(parseCsvRecords('Title,Password\n\nA,1\n\n\nB,2\n')).toHaveLength(2);
  });

  test('trims most fields but keeps spaces inside passwords', () => {
    const [r] = parseCsvRecords('Title,Password\n  Chase  ,  pw  \n');
    expect(r.title).toBe('Chase');
    expect(r.password).toBe('  pw  ');
  });

  test('ignores unknown columns and fills missing cells with empty text', () => {
    const [r] = parseCsvRecords('Title,Favourite colour,Password\nA\n');
    expect(r).toEqual({ category: '', title: 'A', url: '', username: '', password: '', notes: '' });
  });

  test('uses the first non-empty column when two columns mean the same thing', () => {
    expect(parseCsvRecords('Title,Name\nA,B')[0].title).toBe('A');
    expect(parseCsvRecords('Title,Name\n,B')[0].title).toBe('B');
  });

  test('returns no records for a header-only file', () => {
    expect(parseCsvRecords('Title,Password\n')).toEqual([]);
  });

  test('throws a helpful error when there is no recognisable header', () => {
    expect(() => parseCsvRecords('a,b\n1,2')).toThrow(/header row/);
  });
});

describe('parseTextRecords', () => {
  test('reads blocks separated by blank lines', () => {
    const records = parseTextRecords('Title: Netflix\nURL: netflix.com\nUsername: bob\nPassword: abc:123\n\nTitle: Hulu\nPassword: x');
    expect(records).toHaveLength(2);
    expect(records[0]).toEqual({ category: '', title: 'Netflix', url: 'netflix.com', username: 'bob', password: 'abc:123', notes: '' });
    expect(records[1].title).toBe('Hulu');
  });

  test('applies === Category === headings to the entries below them', () => {
    const text = '=== Banks ===\n\nTitle: A\n\nTitle: B\n\n=== Emails ===\n\nTitle: C\n';
    expect(parseTextRecords(text).map((r) => [r.category, r.title])).toEqual([['Banks', 'A'], ['Banks', 'B'], ['Emails', 'C']]);
  });

  test('accepts a Category line inside an entry', () => {
    const [r] = parseTextRecords('Title: A\nCategory: Pets\nPassword: x');
    expect(r.category).toBe('Pets');
  });

  test('accepts alternative label names', () => {
    const [r] = parseTextRecords('Name: Site\nWebsite: example.com\nLogin: bob\nPass: pw\nComments: hello');
    expect(r).toEqual({ category: '', title: 'Site', url: 'example.com', username: 'bob', password: 'pw', notes: 'hello' });
  });

  test('starts a new entry when a second Title appears without a blank line', () => {
    const records = parseTextRecords('Title: A\nPassword: 1\nTitle: B\nPassword: 2');
    expect(records.map((r) => [r.title, r.password])).toEqual([['A', '1'], ['B', '2']]);
  });

  test('reads multi-line notes from indented lines', () => {
    const [r] = parseTextRecords('Title: A\nNotes: first\n  second\n  third\n');
    expect(r.notes).toBe('first\nsecond\nthird');
  });

  test('handles Windows line endings', () => {
    const records = parseTextRecords('Title: A\r\nPassword: 1\r\n\r\nTitle: B\r\nPassword: 2\r\n');
    expect(records).toHaveLength(2);
    expect(records[1].password).toBe('2');
  });

  test('ignores lines it does not understand', () => {
    const records = parseTextRecords('hello world\nFavourite: blue\nTitle: A\nPassword: 1');
    expect(records).toHaveLength(1);
    expect(records[0].title).toBe('A');
  });

  test('returns nothing for empty input or headings without entries', () => {
    expect(parseTextRecords('')).toEqual([]);
    expect(parseTextRecords('=== Banks ===\n\n=== Emails ===\n')).toEqual([]);
  });
});

describe('detectFormat', () => {
  test('recognises === Category === headings as text', () => {
    expect(detectFormat('=== Banks ===\n\nTitle: A')).toBe('txt');
  });

  test('recognises a leading Label: value line as text', () => {
    expect(detectFormat('\n\nTitle: A\nPassword: 1')).toBe('txt');
  });

  test('treats a header row of column names as CSV', () => {
    expect(detectFormat('Category,Title,URL,Username,Password,Notes\nBanks,A,,,,')).toBe('csv');
  });

  test('falls back to CSV for anything else', () => {
    expect(detectFormat('hello world')).toBe('csv');
  });
});

describe('round trips', () => {
  test('CSV export can be imported again without losing anything', () => {
    expect(flatten(parseCsvRecords('﻿' + toCsv(rows)))).toEqual(expected);
  });

  test('text export can be imported again without losing anything', () => {
    expect(flatten(parseTextRecords(toText(rows)))).toEqual(expected);
  });
});

describe('sample import files', () => {
  const read = (name) => fs.readFileSync(path.join(__dirname, '..', 'fixtures', name), 'utf8');
  const csv = read('sample-import.csv');
  const txt = read('sample-import.txt');

  test('are detected as the right format', () => {
    expect(detectFormat(csv)).toBe('csv');
    expect(detectFormat(txt)).toBe('txt');
  });

  test('both contain the same 15 entries', () => {
    const fromCsv = flatten(parseCsvRecords(csv));
    const fromTxt = flatten(parseTextRecords(txt));
    expect(fromCsv).toHaveLength(15);
    expect(fromTxt).toEqual(fromCsv);
  });

  test('cover seven categories', () => {
    const categories = new Set(parseCsvRecords(csv).map((r) => r.category));
    expect(categories.size).toBe(7);
  });
});
