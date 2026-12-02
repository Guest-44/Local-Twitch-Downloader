const form = document.querySelector('#download-form');
const urlInput = document.querySelector('#url');
const submitButton = document.querySelector('#submit-button');
const errorBox = document.querySelector('#form-error');
const jobsEl = document.querySelector('#jobs');
const queueCount = document.querySelector('#queue-count');
const statusChip = document.querySelector('#status-chip');
const statusText = document.querySelector('#status-text');
const folderInput = document.querySelector('#folder');
const folderPath = document.querySelector('#folder-preview-path');
const folderSummary = document.querySelector('#folder-summary-text');
const folderItems = document.querySelector('#folder-items');
const folderError = document.querySelector('#folder-error');
const refreshFolderButton = document.querySelector('#refresh-folder');
const folderPreviewInput = document.querySelector('#folder-preview-input');
let jobs = [];
let folderTimer;
let folderRequestId = 0;

async function api(url, options = {}) {
  const response = await fetch(url, { ...options, headers: { 'Content-Type': 'application/json', ...(options.headers || {}) } });
  const raw = await response.text();
  let data;
  try { data = JSON.parse(raw); }
  catch {
    const hint = url.startsWith('/api/') ? ' The local server may still be running an older version; stop it with Ctrl+C and run npm start again.' : '';
    throw new Error(`Local server returned an unexpected response (${response.status}).${hint}`);
  }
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
  try {
    const updated = await api('/api/jobs');
    const completed = updated.some(job => job.status === 'complete' && !jobs.some(previous => previous.id === job.id && previous.status === 'complete'));
    jobs = updated; renderJobs();
    if (completed) refreshFolder();
  } catch { /* Keep the last known queue if the local service restarts. */ }
}
function formatSize(bytes) {
  if (bytes == null) return 'Folder';
  if (bytes < 1024) return `${bytes} B`;
  const units = ['KB', 'MB', 'GB', 'TB']; let size = bytes / 1024; let unit = 0;
  while (size >= 1024 && unit < units.length - 1) { size /= 1024; unit++; }
  return `${size.toFixed(size < 10 ? 1 : 0)} ${units[unit]}`;
}
function fileIcon(item) {
  if (item.type === 'folder') return '▰';
  const ext = item.name.split('.').pop().toLowerCase();
  if (['mp4', 'mkv', 'webm', 'mov', 'avi'].includes(ext)) return '▶';
  if (['mp3', 'wav', 'm4a', 'aac', 'flac', 'opus'].includes(ext)) return '♫';
  return '·';
}
async function refreshFolder() {
  const requestId = ++folderRequestId;
  refreshFolderButton.disabled = true;
  folderError.hidden = true;
  folderSummary.textContent = 'Reading folder…';
  const query = new URLSearchParams({ folder: folderInput.value.trim() });
  try {
    const data = await api(`/api/files?${query}`);
    if (requestId !== folderRequestId) return;
    folderPath.textContent = data.folder || 'Enter an absolute folder path';
    if (data.error) {
      folderError.textContent = data.error; folderError.hidden = false;
    }
    if (!data.exists) {
      folderSummary.textContent = 'Folder not found';
      folderItems.innerHTML = '<div class="folder-empty">This folder does not exist yet.<br>It will appear here after the first download is started.</div>';
      return;
    }
    const entries = data.items || [];
    folderSummary.textContent = `${data.total} ${data.total === 1 ? 'ITEM' : 'ITEMS'}${data.total > entries.length ? ` · SHOWING ${entries.length}` : ''}`;
    if (!entries.length) {
      folderItems.innerHTML = '<div class="folder-empty">This folder is empty.<br>Your download will appear here when it finishes.</div>';
      return;
    }
    folderItems.innerHTML = entries.map(item => {
      const date = new Date(item.modified).toLocaleDateString(undefined, { month: 'short', day: 'numeric', year: 'numeric' });
      return `<div class="folder-item ${item.type === 'folder' ? 'folder' : ''}"><div class="folder-item-icon">${fileIcon(item)}</div><div class="folder-item-info"><div class="folder-item-name" title="${escapeHtml(item.name)}">${escapeHtml(item.name)}</div><div class="folder-item-meta">${item.type === 'folder' ? 'FOLDER' : escapeHtml(formatSize(item.size))} · ${escapeHtml(date)}</div></div></div>`;
    }).join('');
  } catch (error) {
    if (requestId !== folderRequestId) return;
    folderSummary.textContent = 'Could not read folder'; folderError.textContent = error.message; folderError.hidden = false;
    folderItems.innerHTML = '<div class="folder-empty">Check the folder path and try again.</div>';
  } finally {
    if (requestId === folderRequestId) refreshFolderButton.disabled = false;
  }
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
folderInput.addEventListener('input', () => {
  folderPreviewInput.value = folderInput.value;
  clearTimeout(folderTimer); folderTimer = setTimeout(refreshFolder, 450);
});
folderInput.addEventListener('change', refreshFolder);
folderInput.addEventListener('keydown', event => {
  if (event.key === 'Enter') { event.preventDefault(); clearTimeout(folderTimer); refreshFolder(); }
});
folderPreviewInput.addEventListener('input', () => {
  folderInput.value = folderPreviewInput.value;
  clearTimeout(folderTimer); folderTimer = setTimeout(refreshFolder, 450);
});
folderPreviewInput.addEventListener('change', refreshFolder);
folderPreviewInput.addEventListener('keydown', event => {
  if (event.key === 'Enter') { event.preventDefault(); clearTimeout(folderTimer); refreshFolder(); }
});
refreshFolderButton.addEventListener('click', refreshFolder);
form.addEventListener('submit', async event => {
  event.preventDefault(); errorBox.hidden = true; submitButton.disabled = true;
  const data = Object.fromEntries(new FormData(form));
  try {
    const job = await api('/api/download', { method: 'POST', body: JSON.stringify(data) });
    jobs.unshift(job); renderJobs(); form.reset(); folderInput.value = data.folder || ''; folderPreviewInput.value = folderInput.value; document.querySelector('#height').disabled = false;
    await Promise.all([checkStatus(), refreshFolder()]);
  } catch (error) { showError(error.message); }
  finally { submitButton.disabled = false; }
});
checkStatus(); refreshJobs(); refreshFolder(); setInterval(refreshJobs, 1100);
