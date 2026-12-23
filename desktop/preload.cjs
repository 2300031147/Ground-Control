const { ipcRenderer } = require('electron');
if (location.origin === 'gcs://app' || (location.protocol === 'gcs:' && location.host === 'app')) {
  if (process.platform === 'linux') {
    require('electron').contextBridge.exposeInMainWorld('requestSerialAccess',
      path => ipcRenderer.invoke('serial-access', path));
  }
  const { baseUrl, token } = ipcRenderer.sendSync('engine-config');
  localStorage.setItem('gcs_base_url', baseUrl);
  localStorage.setItem('gcs_api_token', token);
}
