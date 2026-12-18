
const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('thuna', {
    appName: 'THUNA',
    platform: process.platform,
    gestureLab: {
        getDirectory: () => ipcRenderer.invoke('thuna:gesture-lab:directory'),
        saveRecording: (payload) => ipcRenderer.invoke('thuna:gesture-lab:save', payload),
        listRecordings: () => ipcRenderer.invoke('thuna:gesture-lab:list'),
        loadRecording: (filename) => ipcRenderer.invoke('thuna:gesture-lab:load', filename),
        deleteRecording: (filename) => ipcRenderer.invoke('thuna:gesture-lab:delete', filename)
    }
});
