# Local Twitch Downloader

A small browser interface backed by a local Node.js server and [yt-dlp](https://github.com/yt-dlp/yt-dlp). The page is served only on `127.0.0.1`; video downloads are written directly to a folder on this computer.

This is a vibe-coded app created with OpenAI Codex.

## Requirements

- Node.js 18 or newer
- yt-dlp (required)
- FFmpeg (recommended; required for MP3 extraction and for combining separate video/audio streams)

On Windows, install the tools from PowerShell, for example:

```powershell
winget install yt-dlp.yt-dlp
winget install Gyan.FFmpeg.Shared
```

If `winget` does not offer a package on your system, use the installation directions on the official yt-dlp and FFmpeg sites. Open a new terminal after installation so its PATH is refreshed.

## Run

In this folder, run:

```powershell
npm start
```

Open <http://127.0.0.1:4173>. Keep the terminal open while using the app. Stop the server with Ctrl+C.

If yt-dlp is installed somewhere that is not on PATH, set `YT_DLP_PATH` to its full executable path before starting the server. You may set `PORT` to choose another local port.

## Options and notes

- Supports Twitch video/VOD and clip links.
- Choose MP4 video or audio-only MP3, plus a maximum video resolution for MP4.
- The save folder must be an absolute path. Leave it blank for the current user's `Downloads\Twitch Downloads` folder.
- The right-side folder preview includes its own save-path field, kept in sync with the download form, and lists items directly inside that folder. It refreshes after a download completes.
- Leave the filename blank to let yt-dlp use the Twitch video title.
- Twitch access restrictions still apply. For subscriber-only or otherwise restricted videos, yt-dlp may need an authorized browser cookie configuration; this app intentionally does not collect or store Twitch credentials.
- This project only exposes its local interface on loopback. Keep Node and yt-dlp updated, and only download content you have permission to save.
