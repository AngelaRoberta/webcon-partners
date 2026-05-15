const assert = require('node:assert/strict');
const test = require('node:test');
const {
  buildReleases,
  findSeverityField,
  isReleasedWithinPastThreeMonths,
  mapIssue,
  severityJql,
  uniqByIssueKey
} = require('./generate-webcon-partners-data');

test('filters released versions to the past three months', () => {
  const now = new Date('2026-05-15T12:00:00Z');

  assert.equal(isReleasedWithinPastThreeMonths({ released: true, releaseDate: '2026-05-14' }, now), true);
  assert.equal(isReleasedWithinPastThreeMonths({ released: false, releaseDate: '2026-05-14' }, now), false);
  assert.equal(isReleasedWithinPastThreeMonths({ released: true, releaseDate: '2026-01-01' }, now), false);
  assert.equal(isReleasedWithinPastThreeMonths({ released: true }, now), false);
});

test('builds releases newest first and maps release issues', () => {
  const now = new Date('2026-05-15T12:00:00Z');
  const versions = [
    { id: '1', name: 'Old', released: true, releaseDate: '2026-01-01' },
    { id: '2', name: 'Middle', released: true, releaseDate: '2026-04-22' },
    { id: '3', name: 'Newest', released: true, releaseDate: '2026-05-14' },
    { id: '4', name: 'Unreleased', released: false, releaseDate: '2026-05-15' }
  ];
  const issuesByVersionId = new Map([
    ['3', [{ key: 'WEBCON-1', fields: { summary: 'Fixed it', status: { name: 'Closed', statusCategory: { key: 'done' } } } }]]
  ]);

  const releases = buildReleases(versions, issuesByVersionId, now);

  assert.deepEqual(releases.map((release) => release.name), ['Newest', 'Middle']);
  assert.equal(releases[0].issues[0].url, 'https://icseng.atlassian.net/browse/WEBCON-1');
});

test('maps issue fields for dashboard rows', () => {
  const issue = {
    key: 'WEBCON-12',
    fields: {
      summary: 'Needs review',
      status: { name: 'In Dev', statusCategory: { key: 'indeterminate' } },
      customfield_10050: { value: 'H1 - High' }
    }
  };

  assert.deepEqual(mapIssue(issue), {
    key: 'WEBCON-12',
    summary: 'Needs review',
    status: 'In Dev',
    statusCategory: 'indeterminate',
    severity: 'H1 - High',
    url: 'https://icseng.atlassian.net/browse/WEBCON-12'
  });
});

test('resolves severity custom field JQL', () => {
  const field = findSeverityField([
    { id: 'customfield_10001', name: 'Other', custom: true },
    { id: 'customfield_10050', name: 'Severity', custom: true }
  ]);

  assert.equal(field.id, 'customfield_10050');
  assert.equal(severityJql(field), 'cf[10050] = "H1 - High"');
});

test('deduplicates issues by key', () => {
  assert.deepEqual(
    uniqByIssueKey([{ key: 'A' }, { key: 'A' }, { key: 'B' }]),
    [{ key: 'A' }, { key: 'B' }]
  );
});
