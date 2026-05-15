(async function initDashboard() {
  const DATA_URL = './data/dashboard.json';
  const JIRA_BASE_URL = 'https://icseng.atlassian.net/browse/';

  const generatedAt = document.querySelector('#generated-at');
  const releaseSelect = document.querySelector('#release-select');
  const releaseContent = document.querySelector('#release-content');

  try {
    const response = await fetch(DATA_URL, { cache: 'no-store' });
    if (!response.ok) {
      throw new Error(`Unable to load dashboard data (${response.status})`);
    }

    const data = await response.json();
    generatedAt.textContent = formatGeneratedAt(data.generatedAt);

    renderReleases(data.releases || []);
    renderIssueList(document.querySelector('#uat-list'), data.uat || []);
    renderIssueList(document.querySelector('#design-list'), data.designApproval || []);
    renderIssueList(document.querySelector('#priority-list'), data.priority || []);
  } catch (error) {
    generatedAt.textContent = 'Data unavailable';
    const message = `Dashboard data could not be loaded. ${error.message}`;
    [releaseContent, document.querySelector('#uat-list'), document.querySelector('#design-list'), document.querySelector('#priority-list')]
      .forEach((target) => renderMessage(target, message, 'error-state'));
  }

  function renderReleases(releases) {
    releaseSelect.innerHTML = '';

    if (!releases.length) {
      releaseSelect.disabled = true;
      const option = document.createElement('option');
      option.textContent = 'No released versions found';
      releaseSelect.append(option);
      renderMessage(releaseContent, 'No released versions found.');
      return;
    }

    releases.forEach((release, index) => {
      const option = document.createElement('option');
      option.value = String(index);
      option.textContent = `${release.name} (${release.releaseDate || 'No date'})`;
      releaseSelect.append(option);
    });

    releaseSelect.addEventListener('change', () => {
      renderIssueList(releaseContent, releases[Number(releaseSelect.value)].issues || []);
    });

    renderIssueList(releaseContent, releases[0].issues || []);
  }

  function renderIssueList(target, issues) {
    target.innerHTML = '';

    if (!issues.length) {
      renderMessage(target, 'No cards found.');
      return;
    }

    const fragment = document.createDocumentFragment();
    issues.forEach((issue) => fragment.append(createIssueRow(issue)));
    target.append(fragment);
  }

  function createIssueRow(issue) {
    const row = document.createElement('div');
    row.className = 'issue-row';

    const key = document.createElement('a');
    key.className = 'issue-key';
    key.href = issue.url || `${JIRA_BASE_URL}${issue.key}`;
    key.target = '_blank';
    key.rel = 'noreferrer';
    key.textContent = issue.key || 'Issue';

    const summary = document.createElement('div');
    summary.className = 'issue-summary';
    summary.textContent = issue.summary || 'No summary';

    const status = document.createElement('span');
    status.className = `status-pill ${statusClass(issue.statusCategory)}`;
    status.textContent = issue.status || 'Unknown';

    row.append(key, summary, status);
    return row;
  }

  function renderMessage(target, message, className = 'empty-state') {
    target.innerHTML = '';
    const element = document.createElement('div');
    element.className = className;
    element.textContent = message;
    target.append(element);
  }

  function formatGeneratedAt(value) {
    if (!value) return 'Data generated: unknown';

    const date = new Date(value);
    if (Number.isNaN(date.getTime())) return 'Data generated: unknown';

    return `Data generated ${date.toLocaleString([], {
      dateStyle: 'medium',
      timeStyle: 'short'
    })}`;
  }

  function statusClass(category) {
    if (category === 'done') return '';
    if (category === 'indeterminate') return 'progress';
    return 'todo';
  }
}());
