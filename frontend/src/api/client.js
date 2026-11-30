let backendBaseUrl = 'http://localhost:8000';

export function isElectronApp() {
  return Boolean(typeof window !== 'undefined' && window.bifrost && window.bifrost.isElectron);
}

export async function initBackendBaseUrl() {
  if (isElectronApp() && window.bifrost.getBackendUrl) {
    try {
      const url = await window.bifrost.getBackendUrl();
      if (url) {
        backendBaseUrl = url.replace(/\/+$/, '');
      }
    } catch (err) {
      console.error('Failed to resolve dynamic backend URL:', err);
    }
  }
  return backendBaseUrl;
}

export function getApiBaseUrl() {
  return backendBaseUrl;
}

export function apiFetch(path, options) {
  const cleanPath = path.startsWith('/') ? path : `/${path}`;
  return fetch(`${backendBaseUrl}${cleanPath}`, options);
}

export async function encryptApiConfigs(configs) {
  if (!isElectronApp() || !window.bifrost.encryptSecret) {
    return configs;
  }
  return Promise.all(
    configs.map(async (c) => {
      if (!c.apiKey) return c;
      const encryptedKey = await window.bifrost.encryptSecret(c.apiKey);
      return { ...c, apiKey: encryptedKey };
    })
  );
}

export async function decryptApiConfigs(configs) {
  if (!isElectronApp() || !window.bifrost.decryptSecret) {
    return configs;
  }
  return Promise.all(
    configs.map(async (c) => {
      if (!c.apiKey || !c.apiKey.startsWith('enc:')) return c;
      const decryptedKey = await window.bifrost.decryptSecret(c.apiKey);
      return { ...c, apiKey: decryptedKey };
    })
  );
}
