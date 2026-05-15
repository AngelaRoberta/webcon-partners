#!/usr/bin/env node
const fs = require('node:fs/promises');
const path = require('node:path');

const DEFAULT_SITE_URL = 'https://icseng.atlassian.net';
const PROJECT_KEY = 'WEBCON';
const OUTPUT_PATH = path.join(process.cwd(), 'webcon-partners', 'data', 'dashboard.json');

function normalizeSiteUrl(value) {
  return (value || DEFAULT_SITE_URL).replace(/\/+$/, '');
}

function getAuthHeader() {
  const email = process.env.JIRA_EMAIL;
  const token = process.env.JIRA_API_TOKEN;

  if (!email || !token) {
    throw new Error('JIRA_EMAIL and JIRA_API_TOKEN are required.');
  }

  return `Basic ${Buffer.from(`${email}:${token}`).toString('base64')}`;
}

function monthsAgo(date, months) {
  const copy = new Date(date);
  copy.setMonth(copy.getMonth() - months);
  return copy;
}

function isReleasedWithinPastThreeMonths(version, now = new Date()) {
  if (!version || version.released !== true || !version.releaseDate) return false;

  const releaseDate = new Date(`${version.releaseDate}T00:00:00Z`);
  if (Number.isNaN(releaseDate.getTime())) return false;

  return releaseDate >= monthsAgo(now, 3) && releaseDate <= now;
}

function mapIssue(issue, siteUrl = DEFAULT_SITE_URL) {
  const fields = issue.fields || {};
  const status = fields.status || {};
  const statusCategory = status.statusCategory || {};
  const severity = fields.customfield_10050 || fields.severity || fields.Severity;

  return {
    key: issue.key,
    summary: fields.summary || '',
    status: status.name || 'Unknown',
    statusCategory: statusCategory.key || 'unknown',
    severity: typeof severity === 'object' && severity ? severity.value : severity || null,
    url: `${siteUrl}/browse/${issue.key}`
  };
}

function buildReleases(versions, issuesByVersionId, now = new Date(), siteUrl = DEFAULT_SITE_URL) {
  return versions
    .filter((version) => isReleasedWithinPastThreeMonths(version, now))
    .sort((a, b) => String(b.releaseDate).localeCompare(String(a.releaseDate)))
    .map((version) => ({
      id: version.id,
      name: version.name,
      releaseDate: version.releaseDate,
      released: version.released === true,
      issues: (issuesByVersionId.get(String(version.id)) || []).map((issue) => mapIssue(issue, siteUrl))
    }));
}

function uniqByIssueKey(issues) {
  const seen = new Set();
  return issues.filter((issue) => {
    if (!issue.key || seen.has(issue.key)) return false;
    seen.add(issue.key);
    return true;
  });
}

class JiraClient {
  constructor({ siteUrl, authHeader }) {
    this.siteUrl = normalizeSiteUrl(siteUrl);
    this.authHeader = authHeader;
  }

  async request(apiPath, options = {}) {
    const response = await fetch(`${this.siteUrl}${apiPath}`, {
      ...options,
      headers: {
        Accept: 'application/json',
        Authorization: this.authHeader,
        'Content-Type': 'application/json',
        ...(options.headers || {})
      }
    });

    if (!response.ok) {
      const body = await response.text();
      throw new Error(`Jira request failed ${response.status} ${response.statusText}: ${body}`);
    }

    return response.json();
  }

  async getProjectVersions() {
    return this.request(`/rest/api/3/project/${PROJECT_KEY}/versions`);
  }

  async getFields() {
    return this.request('/rest/api/3/field');
  }

  async searchIssues(jql, fields) {
    const issues = [];
    let startAt = 0;
    const maxResults = 100;

    while (true) {
      const page = await this.request('/rest/api/3/search', {
        method: 'POST',
        body: JSON.stringify({
          jql,
          fields,
          startAt,
          maxResults
        })
      });

      issues.push(...(page.issues || []));

      if (startAt + maxResults >= page.total) break;
      startAt += maxResults;
    }

    return issues;
  }
}

function findSeverityField(fields) {
  const candidates = fields.filter((field) => field.name === 'Severity' && field.custom);
  return candidates[0] || fields.find((field) => field.name === 'Severity');
}

function severityJql(field) {
  if (!field) return '"Severity" = "H1 - High"';

  const match = field.id.match(/^customfield_(\d+)$/);
  if (match) return `cf[${match[1]}] = "H1 - High"`;

  return `"${field.name}" = "H1 - High"`;
}

async function generateDashboardData(client, now = new Date()) {
  const [versions, fields] = await Promise.all([
    client.getProjectVersions(),
    client.getFields()
  ]);

  const releasedVersions = versions.filter((version) => isReleasedWithinPastThreeMonths(version, now));
  const releaseFields = ['summary', 'status', 'fixVersions'];
  const issueFields = ['summary', 'status', 'labels'];
  const severityField = findSeverityField(fields);
  const priorityFields = ['summary', 'status', severityField ? severityField.id : 'customfield_10050'];

  const releaseIssuePages = await Promise.all(
    releasedVersions.map((version) => client.searchIssues(
      `project = ${PROJECT_KEY} AND fixVersion = "${version.name.replace(/"/g, '\\"')}" ORDER BY key ASC`,
      releaseFields
    ).then((issues) => [String(version.id), issues]))
  );

  const issuesByVersionId = new Map(releaseIssuePages);
  const [uatIssues, designApprovalIssues, priorityIssues] = await Promise.all([
    client.searchIssues(`project = ${PROJECT_KEY} AND sprint in openSprints() AND labels in ("UAT/Demo_needed") ORDER BY key ASC`, issueFields),
    client.searchIssues(`project = ${PROJECT_KEY} AND sprint in openSprints() AND labels in (DesignApproval) ORDER BY key ASC`, issueFields),
    client.searchIssues(`project = ${PROJECT_KEY} AND sprint in openSprints() AND ${severityJql(severityField)} ORDER BY key ASC`, priorityFields)
  ]);

  return {
    generatedAt: now.toISOString(),
    releases: buildReleases(versions, issuesByVersionId, now, client.siteUrl),
    uat: uniqByIssueKey(uatIssues).map((issue) => mapIssue(issue, client.siteUrl)),
    designApproval: uniqByIssueKey(designApprovalIssues).map((issue) => mapIssue(issue, client.siteUrl)),
    priority: uniqByIssueKey(priorityIssues).map((issue) => mapIssue(issue, client.siteUrl))
  };
}

async function main() {
  const client = new JiraClient({
    siteUrl: process.env.JIRA_SITE_URL,
    authHeader: getAuthHeader()
  });
  const data = await generateDashboardData(client);

  await fs.mkdir(path.dirname(OUTPUT_PATH), { recursive: true });
  await fs.writeFile(OUTPUT_PATH, `${JSON.stringify(data, null, 2)}\n`);
  console.log(`Wrote ${OUTPUT_PATH}`);
}

if (require.main === module) {
  main().catch((error) => {
    console.error(error);
    process.exit(1);
  });
}

module.exports = {
  buildReleases,
  findSeverityField,
  generateDashboardData,
  isReleasedWithinPastThreeMonths,
  mapIssue,
  monthsAgo,
  severityJql,
  uniqByIssueKey
};
