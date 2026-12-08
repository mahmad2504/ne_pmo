import Keycloak from 'keycloak-js';
import config from '../keycloak.config.json';

const keycloak = new Keycloak({
  url: config.keycloakUrl,
  realm: config.realm,
  clientId: config.clientId,
});

let initPromise = null;

export function initKeycloak() {
  if (!initPromise) {
    initPromise = keycloak.init({
      onLoad: 'check-sso',
      pkceMethod: 'S256',
      checkLoginIframe: false,
      responseMode: 'query',
    }).catch((error) => {
      initPromise = null;
      throw error;
    });
  }
  return initPromise;
}

export function login() {
  return keycloak.login({
    redirectUri: `${window.location.origin}/`,
  });
}

export function logout() {
  return keycloak.logout({
    redirectUri: `${window.location.origin}/`,
  });
}

export function sessionFromToken() {
  if (!keycloak.authenticated || !keycloak.tokenParsed) return null;
  const roles = keycloak.tokenParsed.realm_access?.roles ?? [];
  return {
    username: keycloak.tokenParsed.preferred_username,
    name: keycloak.tokenParsed.name,
    email: keycloak.tokenParsed.email,
    roles: roles.filter((role) => role === 'user' || role === 'admin'),
  };
}

const notedRefreshErrors = new WeakSet();
let loginRedirect = null;
let refreshRetry = null;

function statusOf(error) {
  const status = error?.response?.status;
  return typeof status === 'number' ? status : 0;
}

function noteRefreshFailure(error) {
  const status = statusOf(error);
  if (!error || typeof error !== 'object' || notedRefreshErrors.has(error)) return status;
  notedRefreshErrors.add(error);
  const response = error.response;
  Promise.resolve().then(async () => {
    let description = '';
    if (response && typeof response.clone === 'function') {
      try {
        const body = await response.clone().json();
        description = body?.error_description || body?.error || '';
      } catch {
        description = '';
      }
    }
    console.warn('Token refresh failed', status || error.message, description);
  });
  return status;
}

function sessionRejected(status) {
  return status === 400 || !keycloak.authenticated;
}

function redirectToLogin() {
  if (!loginRedirect) {
    const redirectUri = `${window.location.origin}${window.location.pathname}${window.location.search}`;
    loginRedirect = keycloak.login({ redirectUri }).finally(() => {
      loginRedirect = null;
    });
  }
  return loginRedirect;
}

function retryRefresh() {
  if (!refreshRetry) {
    refreshRetry = new Promise((resolve) => {
      window.setTimeout(resolve, 400);
    }).then(() => keycloak.updateToken(30)).finally(() => {
      refreshRetry = null;
    });
  }
  return refreshRetry;
}

async function sendToLogin() {
  try {
    await redirectToLogin();
  } catch (loginError) {
    console.warn('Sign-in redirect failed', loginError);
    throw new Error('Your session expired. Sign in again.');
  }
}

async function refreshForRequest() {
  try {
    await keycloak.updateToken(30);
  } catch (error) {
    if (sessionRejected(noteRefreshFailure(error))) {
      await sendToLogin();
      return;
    }
    try {
      await retryRefresh();
    } catch (retryError) {
      if (sessionRejected(noteRefreshFailure(retryError))) {
        await sendToLogin();
        return;
      }
      throw new Error('Could not refresh your session. Reload the page.');
    }
  }
}

export async function authHeader() {
  if (!keycloak.authenticated) return {};
  await refreshForRequest();
  if (!keycloak.authenticated || !keycloak.token) return {};
  return { Authorization: `Bearer ${keycloak.token}` };
}

export default keycloak;
