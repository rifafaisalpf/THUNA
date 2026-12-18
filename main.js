
const { app, BrowserWindow, ipcMain } = require('electron');
const path = require('path');
const fs = require('fs');
const gestureStorage = require('./recognition/gestureStorage');

function gestureRecordingsDir() {
    return path.join(app.getPath('userData'), 'gesture-recordings');
}

function registerGestureLabIpc() {
    ipcMain.handle('thuna:gesture-lab:directory', () => {
        const dir = gestureRecordingsDir();
        fs.mkdirSync(dir, { recursive: true });
        return dir;
    });

    ipcMain.handle('thuna:gesture-lab:save', (_event, payload) => {
        if (!payload || !payload.recording) {
            throw new Error('Missing gesture recording');
        }

        const recording = gestureStorage.normaliseRecording(payload.recording);
        const format = String(payload.format || 'json').toLowerCase();
        if (format !== 'json' && format !== 'csv') {
            throw new Error('Unsupported recording format');
        }

        const dir = gestureRecordingsDir();
        fs.mkdirSync(dir, { recursive: true });

        const name = gestureStorage.uniqueFilename(
            recording.label,
            format,
            (candidate) => fs.existsSync(path.join(dir, candidate))
        );
        const content = format === 'csv'
            ? gestureStorage.toCsv(recording)
            : gestureStorage.toJson(recording);
        const file = path.join(dir, name);

        fs.writeFileSync(file, content, { encoding: 'utf8', flag: 'wx' });

        return {
            name,
            path: file,
            bytes: Buffer.byteLength(content, 'utf8')
        };
    });

    ipcMain.handle('thuna:gesture-lab:list', () => {
        const dir = gestureRecordingsDir();
        fs.mkdirSync(dir, { recursive: true });

        return fs.readdirSync(dir)
            .map((name) => {
                const safe = gestureStorage.safeFilename(name);
                if (!safe) return null;
                const full = path.join(dir, safe);
                const stat = fs.statSync(full);
                if (!stat.isFile()) return null;
                return {
                    name: safe,
                    label: safe.split('_')[0],
                    bytes: stat.size,
                    modifiedAt: stat.mtime.toISOString()
                };
            })
            .filter(Boolean)
            .sort((a, b) => b.modifiedAt.localeCompare(a.modifiedAt));
    });

    ipcMain.handle('thuna:gesture-lab:load', (_event, filename) => {
        const safe = gestureStorage.safeFilename(filename);
        if (!safe) {
            throw new Error('Invalid recording filename');
        }

        const full = path.join(gestureRecordingsDir(), safe);
        const text = fs.readFileSync(full, 'utf8');
        const ext = path.extname(safe).slice(1).toLowerCase();
        const recording = gestureStorage.parse(text, ext);
        recording.name = safe;
        return recording;
    });

    ipcMain.handle('thuna:gesture-lab:delete', (_event, filename) => {
        const safe = gestureStorage.safeFilename(filename);
        if (!safe) {
            throw new Error('Invalid recording filename');
        }
        const full = path.join(gestureRecordingsDir(), safe);
        if (!fs.existsSync(full)) {
            return { name: safe, deleted: false };
        }
        fs.unlinkSync(full);
        return { name: safe, deleted: true };
    });
}

function createWindow() {
    const win = new BrowserWindow({
        width: 1200,
        height: 800,
        minWidth: 900,
        minHeight: 600,
        title: 'THUNA',

        webPreferences: {
            nodeIntegration: false,
            contextIsolation: true,
            sandbox: true,
            preload: path.join(__dirname, 'preload.js')
        }
    });

    win.loadFile(path.join(__dirname, 'index.html'));

    // Prevent unexpected external window creation
    win.webContents.setWindowOpenHandler(() => {
        return { action: 'deny' };
    });
}

// Start application
app.whenReady().then(() => {
    // THUNA connects to ESP32 over local HTTP; ensure no unexpected CORS/preflight blocks in dev.
    app.on('web-contents-created', (_event, contents) => {
        contents.on('render-process-gone', (_ev, details) => {
            console.error('[THUNA] Renderer process gone:', details);
        });
    });

    registerGestureLabIpc();
    createWindow();

    // Reopen window when application is activated
    app.on('activate', () => {
        if (BrowserWindow.getAllWindows().length === 0) {
            createWindow();
        }
    });
});

// Close application when all windows are closed
app.on('window-all-closed', () => {
    if (process.platform !== 'darwin') {
        app.quit();
    }
});
