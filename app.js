const form = document.querySelector('#download-form');
const urlInput = document.querySelector('#url');
const submitButton = document.querySelector('#submit-button');
const errorBox = document.querySelector('#form-error');
const jobsEl = document.querySelector('#jobs');
const queueCount = document.querySelector('#queue-count');
const statusChip = document.querySelector('#status-chip');
const statusText = document.querySelector('#status-text');
let jobs = [];

async function api(url, options = {}) {
  const response = await fetch(url, { ...options, headers: { 'Content-Type': 'application/json', ...(options.headers || {}) } });
  const data = await response.json();
  if (!response.ok) throw new Error(data.error || 'Request failed');
  return data;
}
function escapeHtml(value) {
  return String(value).replace(/[&<>"']/g, char => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[char]);
}
function renderJobs() {
  queueCount.textContent = `${jobs.length} ${jobs.length === 1 ? 'ITEM' : 'ITEMS'}`;
  if (!jobs.length) {
    jobsEl.innerHTML = '<div class="empty-state"><div class="empty-icon">↓</div><div><strong>Nothing in your queue yet</strong><p>Your downloads will show up here.</p></div></div>';
    return;
  }
  jobsEl.innerHTML = jobs.map(job => {
    const active = ['queued', 'downloading'].includes(job.status);
    const progress = Math.round(job.progress || 0);
    const label = job.name === 'twitch-download' ? 'Twitch video' : (job.name || 'Twitch video');
    const details = `${job.ext.toUpperCase()} · ${job.height === 'best' ? 'Best available' : `Up to ${job.height}p`}`;
    return `<article class="job ${escapeHtml(job.status)}"><div class="job-icon">${escapeHtml(job.ext)}</div><div class="job-main"><div class="job-name" title="${escapeHtml(label)}">${escapeHtml(label)}</div><div class="job-meta">${escapeHtml(details)}</div><div class="job-message">${escapeHtml(job.message || job.status)}</div>${active ? `<div class="progress-track"><div class="progress-fill" style="width:${progress}%"></div></div>` : ''}</div>${active ? `<button class="job-action" data-cancel="${escapeHtml(job.id)}">CANCEL</button>` : ''}</article>`;
  }).join('');
  jobsEl.querySelectorAll('[data-cancel]').forEach(button => button.addEventListener('click', async () => {
    button.disabled = true;
    try { await api(`/api/jobs/${encodeURIComponent(button.dataset.cancel)}`, { method: 'DELETE' }); await refreshJobs(); }
    catch (error) { showError(error.message); }
  }));
}
function showError(message) { errorBox.textContent = message; errorBox.hidden = false; }
async function refreshJobs() {
  try { jobs = await api('/api/jobs'); renderJobs(); } catch { /* Keep the last known queue if the local service restarts. */ }
}
async function checkStatus() {
  try {
    const status = await api('/api/status');
    statusChip.classList.toggle('error', !status.ready);
    statusChip.classList.toggle('checking', false);
    statusText.textContent = status.ready ? 'DOWNLOADER READY' : 'SETUP NEEDED';
  } catch {
    statusChip.classList.add('error'); statusText.textContent = 'SERVER UNAVAILABLE';
  }
}
document.querySelector('#paste-button').addEventListener('click', async () => {
  try { urlInput.value = await navigator.clipboard.readText(); urlInput.focus(); }
  catch { urlInput.focus(); showError('Clipboard access is unavailable. Paste your Twitch link into the field.'); }
});
document.querySelector('#ext').addEventListener('change', event => {
  const audioOnly = event.target.value === 'mp3';
  document.querySelector('#height').disabled = audioOnly;
  document.querySelector('#height').title = audioOnly ? 'Resolution does not apply to MP3 audio.' : '';
});
form.addEventListener('submit', async event => {
  event.preventDefault(); errorBox.hidden = true; submitButton.disabled = true;
  const data = Object.fromEntries(new FormData(form));
  try {
    const job = await api('/api/download', { method: 'POST', body: JSON.stringify(data) });
    jobs.unshift(job); renderJobs(); form.reset(); document.querySelector('#height').disabled = false;
    await checkStatus();
  } catch (error) { showError(error.message); }
  finally { submitButton.disabled = false; }
});
checkStatus(); refreshJobs(); setInterval(refreshJobs, 1100);
