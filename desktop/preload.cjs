const { ipcRenderer } = require('electron');
if (location.origin === 'gcs://app' || (location.protocol === 'gcs:' && location.host === 'app')) {
  const { baseUrl, token } = ipcRenderer.sendSync('engine-config');
  localStorage.setItem('gcs_base_url', baseUrl);
  localStorage.setItem('gcs_api_token', token);
}
