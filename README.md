# Nuclear Local Music Plugin
Local music player plugin for Nuclear Music Player as support for playback of locally stored music files was deprecated by the developer.
Play local audio files from your Windows machine inside Nuclear music player.

## Features

- Scans a folder (and subfolders) for audio files
- Adds all found tracks directly to the Nuclear queue with `file://` URLs — **no internet lookup needed**
- Reads metadata from filenames (or full ID3/FLAC tags if you install `music-metadata`)
- Configurable via Nuclear's built-in Settings panel
- Re-scans automatically when you change the folder path

## Supported formats

`mp3`, `flac`, `wav`, `ogg`, `m4a`, `aac`, `opus`, `wma`, `aiff`, `aif`

---

## Quick start

### 1. Install the plugin

```
# Create the plugin folder anywhere, e.g.:
mkdir %USERPROFILE%\nuclear-plugins\nuclear-local-music
cd    %USERPROFILE%\nuclear-plugins\nuclear-local-music
```

Copy `package.json`, `index.ts`, and `utils.ts` into that folder.

### 2. (Optional but recommended) Enable rich metadata

```
npm install music-metadata
```

Then open `utils.ts` and **uncomment** the `music-metadata` block inside `parseMetadata()`.  
This gives you proper track titles, artist names, album art, and duration for every file.

### 3. Load in Nuclear

1. Open Nuclear → **Preferences → Plugins** (left sidebar).
2. Click **Add Plugin** and select the plugin folder.
3. Toggle the plugin **on**.

### 4. Configure

Open Nuclear → **Preferences → Settings → Local Music**:

| Setting | Default | Description |
|---|---|---|
| Music folder path | `C:\Users\<you>\Music` | Absolute path to your music library |
| Auto-scan on startup | ✅ | Scan and load on every Nuclear launch |
| Scan subfolders | ✅ | Include all nested folders |

Click **Save** (or change the folder path) to trigger an immediate re-scan.

---

## How it works

```
onEnable
  └─ readSettings (folder, recursive)
       └─ scanMusicFolder()         ← walks the directory tree
            └─ parseMetadata()      ← extracts title/artist/album/art
                 └─ toFileUrl()     ← C:\... → file:///C:/...
                      └─ api.Queue.addToQueue(tracks)
```

Each `Track` is given a pre-resolved `stream` with `protocol: 'file'`, so Nuclear skips the normal online stream-resolution step and plays the file directly.

---

## Troubleshooting

| Problem | Fix |
|---|---|
| No tracks loaded | Check the folder path in Settings; make sure it exists and contains audio files |
| Wrong title / "Unknown Artist" | Install `music-metadata` and uncomment Strategy B in `utils.ts` |
| Queue cleared on every scan | Expected — the plugin replaces the queue with the latest scan results |
| File won't play | Ensure Nuclear's Chromium build supports the codec (FLAC and MP3 are universally fine) |

---

## Project structure

```
nuclear-local-music/
├── package.json   ← plugin manifest
├── index.ts       ← lifecycle hooks (onLoad / onEnable / onDisable)
└── utils.ts       ← scanner, metadata parser, file URL helper
```