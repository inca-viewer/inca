

# Inca

**Learn to build with AI by changing a real app**

Inca is a working media player, storyboard creator and voice-cloning caption editor<br>
It runs in a browser tab.<br>
Written entirely by Grok, an AI, with one person directing and testing it

Download it, use it with your own media, then ask an AI to change it<br>
It's free, private and runs entirely on your own PC.<br>
There's no account and no cloud, and it keeps working without the internet<br>
Portable, no install needed. Works in Chrome, Firefox, Edge, Opera or Brave

**[Download Inca for Windows (130 MB)](https://github.com/inca-viewer/inca/releases/latest/download/inca.zip)**<br>
Unzip it anywhere and run `inca.exe`.<br>
If Windows says it protected your PC, ask AI for help<br>
or click 'More info' then 'Run anyway'

<a href="https://github.com/user-attachments/assets/ce1c570f-370a-4e00-999f-fc32f9b065c4"><img src="app/docs/screens/page layout.jpg" width="20%"></a><br>

<img src="app/docs/screens/setup.jpg" width="70%" alt="Setup">

---

# Inca v1.0 (legacy)

*The original app description, kept for reference. There is no v1.0 release*

**Storyboard Creator<br>
Voice Cloning Caption Editor<br>
and Windows File Explorer in a Browser Tab**<br><br>
Portable - no install needed - Chrome, Firefox, Edge, Opera or Brave

<img src="app/docs/screens/xyZPE.svg" width="70%" alt="Inca interface diagram">

---

## What it is

Inca is a platform for finding, organising and manipulating local media<br>
and creating new content using AI tools <br>
shuffle a folder, build a playlist, write or edit captions<br>
clone a voice, change pitch and speed, cut and join clips

<table><tr>
<td align="center">page layout<br><a href="https://github.com/user-attachments/assets/7bcd15ce-d788-4f07-aae4-c66bb40cd234"><img src="app/docs/screens/page layout.jpg" width="100%"></a></td>
<td align="center">popouts<br><a href="https://github.com/user-attachments/assets/4f5f8120-554c-4a40-b83d-22841b9a0d1d"><img src="app/docs/screens/pop thumbs.jpg" width="100%"></a></td>
<td align="center">voice cloning<br><a href="https://github.com/user-attachments/assets/7b528d4c-d857-40ea-bae5-4fd9559f3d38"><img src="app/docs/screens/cloning.jpg" width="100%"></a></td>
<td align="center">selecting<br><a href="https://github.com/user-attachments/assets/00ba6ba7-26cb-40a8-b672-da419ad4685f"><img src="app/docs/screens/selecting.jpg" width="100%"></a></td>
  <td align="center">youtube downloads<br><a href="https://github.com/user-attachments/assets/d5d88675-df15-4b7b-9551-6baa537b3a9a"><img src="app/docs/screens/youtube.jpg" width="100%"></a></td>
  <td align="center">captions<br><a href="https://github.com/user-attachments/assets/40430096-b958-4d84-8773-3a1dc9e53c8e"><img src="app/docs/screens/split, merge captions.jpg" width="100%"></a></td>

</tr></table>

Use it to:

- File and organize (move, copy, rename, favorite, convert)
- Edit captions. Add subtitles or voices to images, video or text
- Clone voices locally or via APIs
- Build persistent pathways and storyboards from your own files
- Change names, voices, cuts, timing, captions and story into evolving arcs
- Insert yourself into existing media scenes with new dialogs
- Characters use your name as if talking directly to you

---

## Features

### Browse and play

- Fast, media-first interface
- 6×6 video thumbsheets
- Shuffle folders and playlists
- Search, sort, and view files in the browser
- Concurrent music / playlists across browser tabs
- Smooth playback of any media format using transcode

### File without leaving the tab

- Move, copy, rename, delete
- Favorites and history
- Slideshows, clips, joins, conversions
- `index` builds 6×6 thumbsheets
- `mp4` converts to a browser-friendly mp4 format
- Use Recycle Bin to undo mp4 or json changes

### Remix, don’t destroy

- Set start times, skips, pauses, skinny, pitch, and speed
- Cut scenes in or out of existing media or edit them in place
- Non-destructive caption and subtitle create / edit / search
- Change names, story, voices, and cuts on existing images, movies, text, or captions
- Build cascading pathways and storyboards that persist and evolve
- Top-and-tail JPGs plus clip split/join — useful for AI-generated content

### Voice

- Local voice cloning with **Chatterbox**, **Qwen3**, **Kitten** and **Zonos3**; captions with **Parakeet**
- Optional external APIs: **ElevenLabs** and **Venice**

### Built to stay out of the way

- Lightweight and portable — no installer
- Vanilla JavaScript + AutoHotkey + a small Node server
- No IDE, no extra libraries, no browser extensions
- Does not change Windows or browser settings
- Source is plain files you can open and edit in Notepad
- Use AI to explain, add or change features
- run `app\helper\compile.cmd` to rebuild `inca.exe` after changing `ahk.ahk`


---

## Mouse and gestures

| Action | What it does |
| --- | --- |
| **Middle click** | Next media *(long click = previous)*<br>Toggles list / thumb view |
| **Back click** | Exit media / menu / on-screen keyboard<br>jump to top or reload |
| **Long back click** | Close the tab or window |
| **Long left click** | Over text → on-screen keyboard<br>Over selected text → find matching files on the PC<br>Over a thumb → pop it out of the page<br>Over a folder → copy selected files (instead of move) |
| **Right click + slide** | Volume |
| **Left click + slide** | Move the player, or select media |
| **Double right click** | 6×6 thumbsheet |
| **Wheel** | Seek *(wheel + click = zoom)* |

<img src="app/docs/screens/mouse1.png" width="18%" alt="Mouse controls">

---

## Getting started

1. Double-click `inca.exe` in the Inca folder. No install (build it once with `app\helper\compile.cmd`)
2. The first run opens **Setup**. After that, the browser opens the last page used, or **Downloads**. Bookmark that tab
3. Play, file, caption, or remix from there

**Exit:** tray icon > Exit, or `Ctrl + Esc`<br>
**Remove:** delete the Inca folder

Want to tweak behavior?<br>
Edit the source or settings in Notepad (an AI assistant can help)<br>
Run `app\helper\compile.cmd` to build `inca.exe` after editing `ahk.ahk`

---

## How editing stays safe

Edits are non-destructive

- Playback tweaks (pitch, speed, start, skips, skinny) live on the pathway, not as a baked-over original.
- Caption changes do not have to overwrite the source subtitle.
- When Inca generates a new MP4 or text file, the previous file is sent to the Recycle Bin so you can restore it.

The idea is a growing web of versions and pathways from media you already have — not a one-way render.

---

## Disabled or bedridden

Left or right hand mouse-focused<br>An on-screen keyboard appears when needed for search, captions etc.

1. 1 m × 12 mm threaded rod, two nuts, heatshrink
2. Drill a 12 mm hole in wood to bend the arm and run cables
3. Drill a 20 mm hole for the top and bottom nuts

  <img src="app/docs/screens/computer arm 5.jpg" width="17.6%" alt="Desk arm 1"> <img src="app/docs/screens/computer arm 4.jpg" width="20.7%" alt="Desk arm 5"> <img src="app/docs/screens/computer arm 1.jpg" width="18%" alt="Desk arm 3"> <img src="app/docs/screens/computer arm 2.jpg" width="18.2%" alt="Desk arm 2"> <img src="app/docs/screens/computer arm 3.jpg" width="13.2%" alt="Desk arm 4">

---

## Requirements

- Windows
- Chrome, Firefox, Edge, Opera, or Brave
- No extra installers, IDEs, or extensions
- Download voice models in **Setup** > **Voice models**; they go into `app\tools\models`
- Or use ElevenLabs or Venice APIs

---

## Source

JavaScript, AutoHotkey, CSS, and a small Node server. The source is in the repo; the Windows programs it uses (node, ffmpeg, yt-dlp, Ahk2Exe) come in the release zip.
