const { ipcRenderer } = require('electron');
if (location.origin === 'gcs://app' || (location.protocol === 'gcs:' && location.host === 'app')) {
  const { contextBridge } = require('electron');
  if (process.platform === 'linux') {
    contextBridge.exposeInMainWorld('requestSerialAccess',
      path => ipcRenderer.invoke('serial-access', path));
  }
  if (process.platform === 'linux' || process.platform === 'win32') {
    contextBridge.exposeInMainWorld('dfuDriverStatus',
      () => ipcRenderer.invoke('dfu-status'));
    contextBridge.exposeInMainWorld('rescanDfuDevices',
      () => ipcRenderer.invoke('dfu-rescan'));
    contextBridge.exposeInMainWorld('requestDfuAccess',
      target => ipcRenderer.invoke('dfu-access', target));
    contextBridge.exposeInMainWorld('onDfuStatusChange', (handler) => {
      if (typeof handler !== 'function') return () => {};
      const listener = (_event, status) => handler(status);
      ipcRenderer.on('dfu-status-changed', listener);
      return () => ipcRenderer.removeListener('dfu-status-changed', listener);
    });
  }
  const { baseUrl, token, version } = ipcRenderer.sendSync('engine-config');
  contextBridge.exposeInMainWorld('desktopVersion', version);
  localStorage.setItem('gcs_base_url', baseUrl);
  localStorage.setItem('gcs_api_token', token);
}
