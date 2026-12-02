const http = require('node:http');
const fs = require('node:fs');
const path = require('node:path');
const os = require('node:os');
const { spawn, execFile } = require('node:child_process');
const { promisify } = require('node:util');

const execFileAsync = promisify(execFile);
const PORT = Number(process.env.PORT || 4173);
const ROOT = __dirname;
const jobs = new Map();
const ytDlp = process.env.YT_DLP_PATH || (process.platform === 'win32' ? 'yt-dlp.exe' : 'yt-dlp');

function send(res, status, data, type = 'application/json; charset=utf-8') {
  res.writeHead(status, { 'Content-Type': type, 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff' });
  res.end(type.startsWith('application/json') ? JSON.stringify(data) : data);
}
function readBody(req) {
  return new Promise((resolve, reject) => {
    let body = ''; req.setEncoding('utf8');
    req.on('data', chunk => { body += chunk; if (body.length > 20000) reject(new Error('Request too large')); });
    req.on('end', () => { try { resolve(JSON.parse(body || '{}')); } catch { reject(new Error('Invalid JSON')); } });
    req.on('error', reject);
  });
}
function validTwitchUrl(value) {
  try {
    const u = new URL(value);
    return ['twitch.tv', 'www.twitch.tv', 'm.twitch.tv', 'clips.twitch.tv', 'www.clips.twitch.tv'].includes(u.hostname.toLowerCase()) && u.protocol === 'https:';
  } catch { return false; }
}
function safeName(value) {
  return String(value || '').normalize('NFKC').replace(/[<>:"/\\|?*\x00-\x1f]/g, '_').replace(/[. ]+$/g, '').trim().slice(0, 150) || 'twitch-download';
}
function getOutputDir(value) {
  const fallback = path.join(os.homedir(), 'Downloads', 'Twitch Downloads');
  const dir = String(value || fallback).trim();
  if (!path.isAbsolute(dir)) throw new Error('Save folder must be an absolute path on this computer.');
  return dir;
}
function previewFolder(value) {
  try {
    const folder = getOutputDir(value);
    if (!fs.existsSync(folder)) return { folder, exists: false, items: [] };
    const stats = fs.statSync(folder);
    if (!stats.isDirectory()) return { folder, exists: false, error: 'That path is a file, not a folder.', items: [] };
    const items = fs.readdirSync(folder, { withFileTypes: true }).map(entry => {
      try {
        const info = fs.statSync(path.join(folder, entry.name));
        return { name: entry.name, type: entry.isDirectory() ? 'folder' : 'file', size: entry.isDirectory() ? null : info.size, modified: info.mtime.toISOString() };
      } catch { return null; }
    }).filter(Boolean).sort((a, b) => (a.type === b.type ? b.modified.localeCompare(a.modified) : a.type === 'folder' ? -1 : 1));
    return { folder, exists: true, total: items.length, items: items.slice(0, 100) };
  } catch (error) { return { folder: String(value || ''), exists: false, error: error.message, items: [] }; }
}
function publicJob(job) {
  const { proc, ...data } = job; return data;
}
async function checkYtDlp() {
  try { await execFileAsync(ytDlp, ['--version'], { windowsHide: true, timeout: 5000 }); return true; }
  catch { return false; }
}
function staticFile(req, res) {
  const pathname = decodeURIComponent(new URL(req.url, 'http://localhost').pathname);
  const file = pathname === '/' ? 'index.html' : pathname.slice(1);
  const full = path.resolve(ROOT, file);
  if (!full.startsWith(ROOT + path.sep) || !['index.html', 'app.js', 'styles.css', 'README.md'].includes(file)) return send(res, 404, 'Not found', 'text/plain; charset=utf-8');
  fs.readFile(full, (err, contents) => {
    if (err) return send(res, 404, 'Not found', 'text/plain; charset=utf-8');
    const types = { 'index.html': 'text/html; charset=utf-8', 'app.js': 'text/javascript; charset=utf-8', 'styles.css': 'text/css; charset=utf-8', 'README.md': 'text/markdown; charset=utf-8' };
    send(res, 200, contents, types[file]);
  });
}
const server = http.createServer(async (req, res) => {
  if (req.method === 'GET' && req.url.startsWith('/api/status')) return send(res, 200, { ready: await checkYtDlp(), downloader: ytDlp, platform: process.platform });
  if (req.method === 'GET' && req.url.startsWith('/api/files')) {
    const query = new URL(req.url, 'http://127.0.0.1').searchParams;
    return send(res, 200, previewFolder(query.get('folder')));
  }
  if (req.method === 'GET' && req.url === '/api/jobs') return send(res, 200, [...jobs.values()].map(publicJob).reverse());
  if (req.method === 'POST' && req.url === '/api/download') {
    try {
      const body = await readBody(req);
      if (!validTwitchUrl(body.url)) return send(res, 400, { error: 'Enter a secure Twitch video or clip URL.' });
      if (!await checkYtDlp()) return send(res, 503, { error: `yt-dlp was not found. Install it and restart this app. See README.md. (Looking for: ${ytDlp})` });
      const ext = ['mp4', 'mp3'].includes(body.ext) ? body.ext : 'mp4';
      const height = ['best', '1080', '720', '480', '360'].includes(String(body.height)) ? String(body.height) : 'best';
      const outputDir = getOutputDir(body.folder);
      fs.mkdirSync(outputDir, { recursive: true });
      const id = require('node:crypto').randomUUID();
      const job = { id, url: body.url, name: safeName(body.name), ext, height, folder: outputDir, status: 'queued', progress: 0, message: 'Starting download…', createdAt: new Date().toISOString() };
      jobs.set(id, job);
      const outputName = body.name && String(body.name).trim() ? `${job.name}.%(ext)s` : '%(title).150B.%(ext)s';
      const out = path.join(outputDir, outputName);
      const args = ['--newline', '--no-warnings', '--progress', '--no-playlist', '--no-overwrites', '--no-part', '--no-keep-video', '--restrict-filenames', '-o', out];
      if (ext === 'mp3') {
        args.push('-x', '--audio-format', 'mp3');
      } else {
        const format = height === 'best' ? 'bv*+ba/b' : `bv*[height<=${height}]+ba/b[height<=${height}]/b`;
        args.push('-f', format, '--merge-output-format', ext);
        if (ext === 'mp4') args.push('--remux-video', 'mp4');
      }
      args.push(body.url);
      const proc = spawn(ytDlp, args, { windowsHide: true, cwd: outputDir }); job.proc = proc; job.status = 'downloading';
      let output = '';
      proc.stdout.on('data', chunk => {
        output += chunk.toString(); if (output.length > 12000) output = output.slice(-6000);
        for (const line of chunk.toString().split(/\r?\n/)) {
          const match = line.match(/\[download\]\s+([\d.]+)%/);
          if (match) { job.progress = Math.min(100, Number(match[1])); job.message = `Downloading · ${job.progress.toFixed(1)}%`; }
          else if (/\[Merger\]|Merging formats/i.test(line)) job.message = 'Combining audio and video…';
          else if (/Destination:/.test(line)) job.message = 'Saving video…';
        }
      });
      proc.stderr.on('data', chunk => { output += chunk.toString(); if (output.length > 12000) output = output.slice(-6000); });
      proc.on('error', err => { job.status = 'error'; job.message = `Could not launch yt-dlp: ${err.message}`; });
      proc.on('close', code => {
        if (job.status === 'error' || job.status === 'cancelled') return;
        if (code === 0) { job.status = 'complete'; job.progress = 100; job.message = 'Download saved'; }
        else { job.status = 'error'; const lines = output.trim().split(/\r?\n/); job.message = lines.slice(-3).join(' ').slice(-400) || `yt-dlp exited with code ${code}`; }
        delete job.proc;
      });
      return send(res, 202, publicJob(job));
    } catch (error) { return send(res, 400, { error: error.message }); }
  }
  if (req.method === 'DELETE' && req.url.startsWith('/api/jobs/')) {
    const id = req.url.split('/').pop(); const job = jobs.get(id);
    if (!job) return send(res, 404, { error: 'Download not found.' });
    if (job.proc) { job.proc.kill(); job.status = 'cancelled'; job.message = 'Download cancelled'; delete job.proc; }
    return send(res, 200, publicJob(job));
  }
  if (req.method === 'GET') return staticFile(req, res);
  send(res, 405, { error: 'Method not allowed' });
});
server.listen(PORT, '127.0.0.1', () => console.log(`Twitch Local Downloader running at http://127.0.0.1:${PORT}`));
