// Nuclear Local Music Plugin
// Single-file, zero-import bundle — required because Nuclear's plugin loader
// evals this file directly and does not support multi-file modules or npm imports.

'use strict';

// ─── Constants ────────────────────────────────────────────────────────────────

const CATEGORY = 'Local Music';

const SUPPORTED_EXTENSIONS = [
    'mp3', 'flac', 'wav', 'ogg', 'm4a', 'aac', 'opus', 'wma', 'aiff', 'aif',
];

const MIME_MAP = {
    mp3: 'audio/mpeg',
    flac: 'audio/flac',
    wav: 'audio/wav',
    ogg: 'audio/ogg',
    m4a: 'audio/mp4',
    aac: 'audio/aac',
    opus: 'audio/opus',
    wma: 'audio/x-ms-wma',
    aiff: 'audio/aiff',
    aif: 'audio/aiff',
};

// ─── Subscription cleanup ref ─────────────────────────────────────────────────

let _unsubscribeFolder = null;

// ─── Plugin lifecycle ─────────────────────────────────────────────────────────

module.exports = {

    async onLoad(api) {
        await api.Settings.register([
            {
                id: 'musicFolder',
                title: 'Music folder path',
                category: CATEGORY,
                description: 'Absolute path to your local music folder (e.g. C:\\Users\\You\\Music)',
                kind: 'string',
                default: 'C:\\Users\\admin\\Music\\songs',
            },
            {
                id: 'autoScan',
                title: 'Auto-scan on startup',
                category: CATEGORY,
                description: 'Automatically scan the music folder when Nuclear starts',
                kind: 'boolean',
                default: true,
            },
            {
                id: 'recursive',
                title: 'Scan subfolders',
                category: CATEGORY,
                description: 'Include all subfolders when scanning',
                kind: 'boolean',
                default: true,
            },
            {
                id: 'supportedFormats',
                title: 'Supported formats',
                category: CATEGORY,
                description: 'Read-only list of supported audio formats',
                kind: 'string',
                default: SUPPORTED_EXTENSIONS.join(', '),
            },
        ]);
    },

    async onEnable(api) {
        const autoScan = await api.Settings.get('autoScan');
        if (autoScan) {
            await runScan(api);
        }

        _unsubscribeFolder = api.Settings.subscribe('musicFolder', async () => {
            await runScan(api);
        });

        api.Logger.info('[LocalMusic] Plugin enabled.');
    },

    async onDisable(_api) {
        if (_unsubscribeFolder) {
            _unsubscribeFolder();
            _unsubscribeFolder = null;
        }
    },

    async onUnload(_api) {
        // nothing to tear down
    },
};

// ─── Core scan + queue logic ──────────────────────────────────────────────────

async function runScan(api) {
    // const folder = await api.Settings.get('musicFolder');
    const folder = 'C:/Users/admin/Music/songs';
    const recursive = await api.Settings.get('recursive');

    if (!folder) {
        api.Logger.warn('[LocalMusic] No music folder configured.');
        return;
    }

    api.Logger.info('[LocalMusic] Scanning: ' + folder + ' (recursive=' + recursive + ')');

    let files;
    try {
        files = await scanMusicFolder(folder, recursive);
    } catch (err) {
        api.Logger.error('[LocalMusic] Scan failed: ' + (err && err.message ? err.message : String(err)));
        return;
    }

    if (!files || files.length === 0) {
        api.Logger.warn('[LocalMusic] No supported audio files found.');
        return;
    }

    api.Logger.info('[LocalMusic] Found ' + files.length + ' file(s). Building track list...');

    const tracks = [];

    for (const filePath of files) {
        try {
            const meta = parseFromFilename(filePath);
            const fileUrl = toFileUrl(filePath);
            const ext = filePath.split('.').pop().toLowerCase();

            tracks.push({
                title: meta.title || baseName(filePath),
                artist: meta.artist || 'Unknown Artist',
                album: meta.album,
                duration: meta.duration,
                thumbnail: meta.thumbnail,
                stream: {
                    url: fileUrl,
                    protocol: 'file',
                    mimeType: MIME_MAP[ext] || 'audio/*',
                },
            });
        } catch (err) {
            api.Logger.warn('[LocalMusic] Skipping ' + filePath + ': ' + (err && err.message ? err.message : String(err)));
        }
    }

    if (tracks.length === 0) {
        api.Logger.warn('[LocalMusic] No tracks could be parsed.');
        return;
    }

    await api.Queue.clearQueue();
    await api.Queue.addToQueue(tracks);

    api.Logger.info('[LocalMusic] Added ' + tracks.length + ' track(s) to the queue.');
}

// ─── Filesystem scan via raw Tauri IPC ───────────────────────────────────────
// We bypass any npm package entirely and call the Tauri backend over IPC directly.
// __TAURI__ is always available in the Nuclear WebView (it is a Tauri app).

async function tauriInvoke(cmd, args) {
    const fn = (typeof __TAURI__ !== 'undefined') &&
        (__TAURI__.core && __TAURI__.core.invoke
            ? __TAURI__.core.invoke        // Tauri v2
            : __TAURI__.tauri && __TAURI__.tauri.invoke
                ? __TAURI__.tauri.invoke   // Tauri v1
                : null);
    if (!fn) throw new Error('Tauri IPC not available');
    return fn(cmd, args);
}

async function scanMusicFolder(folder, recursive) {
    const results = [];
    await walk(folder, recursive, results);
    return results;
}

async function walk(dir, recursive, acc) {
    let entries;
    try {
        entries = await tauriInvoke('plugin:fs|read_dir', { path: dir });
    } catch (err) {
        // raise error to caller
        throw new Error('[LocalMusic] Failed to read directory: ' + dir + ' -> ' + (err && err.message ? err.message : String(err)));
    }

    if (!Array.isArray(entries)) return;

    for (const entry of entries) {
        if (!entry || !entry.name) continue;

        if (entry.isDirectory) {
            if (recursive) {
                await walk(joinPath(dir, entry.name), recursive, acc);
            }
            continue;
        }

        const full = joinPath(dir, entry.name);
        const ext = getExtname(full).slice(1).toLowerCase();
        if (SUPPORTED_EXTENSIONS.includes(ext)) {
            acc.push(full);
        }
    }
}

// ─── Metadata + path helpers ──────────────────────────────────────────────────

function parseFromFilename(filePath) {
    const base = getBasename(filePath, getExtname(filePath));
    const stripped = base.replace(/^\d+[\s.\-]+/, '').trim();
    const dashIdx = stripped.indexOf(' - ');
    if (dashIdx !== -1) {
        return {
            artist: stripped.slice(0, dashIdx).trim() || undefined,
            title: stripped.slice(dashIdx + 3).trim() || undefined,
        };
    }
    return { title: stripped || base };
}

function toFileUrl(filePath) {
    const normalised = filePath.replace(/\\/g, '/');
    const prefixed = normalised.startsWith('/') ? normalised : '/' + normalised;
    return 'file://' + prefixed;
}

function joinPath() {
    const parts = Array.from(arguments);
    const cleaned = parts.map(function (p, i) {
        return p.replace(/\\/g, '/')
            .replace(/^\/+/, i === 0 ? '' : '')
            .replace(/\/+$/, '');
    }).filter(Boolean);
    return cleaned.join('/');
}

function getExtname(filePath) {
    const base = filePath.replace(/\\/g, '/').split('/').pop() || '';
    const idx = base.lastIndexOf('.');
    return idx >= 0 ? base.slice(idx) : '';
}

function getBasename(filePath, ext) {
    const base = filePath.replace(/\\/g, '/').split('/').pop() || '';
    if (ext && base.toLowerCase().endsWith(ext.toLowerCase())) {
        return base.slice(0, base.length - ext.length);
    }
    return base;
}

function baseName(filePath) {
    const parts = filePath.replace(/\\/g, '/').split('/');
    const fileName = parts[parts.length - 1] || filePath;
    return fileName.replace(/\.[^.]+$/, '');
}
// ...existing code...
module.exports._scanMusicFolder = scanMusicFolder;
module.exports._walk = walk;
module.exports._tauriInvoke = tauriInvoke;
// ...existing code...