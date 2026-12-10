import { DRIVE_SCOPE, GOOGLE_CLIENT_ID } from '../config.js';
import { beginSync, clearSessionAccount, presentMismatch } from './account.js';
import { getMeta, logFailure, setMeta } from './db.js';

let token = '';
let expiresAt = 0;
let client = null;
/** @type {ReturnType<typeof setTimeout> | null} */
let renewTimer = null;
let foreignBlock = null;
const listeners = new Set();

function emit() {
  for (const listener of listeners) listener();
}

export function onAuth(listener) {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

export function getToken() {
  if (!token || Date.now() >= expiresAt - 5000) return '';
  return token;
}

function loadScript() {
  if (window.google?.accounts?.oauth2) return Promise.resolve();
  return new Promise((resolve, reject) => {
    const script = document.createElement('script');
    // Google requires this file from their origin. It is not vendored, and no other host is allowed.
    script.src = 'https://accounts.google.com/gsi/client';
    script.async = true;
    script.onload = () => resolve();
    script.onerror = () => reject(new Error('Google sign-in could not load. You can still log workouts on this phone.'));
    document.head.appendChild(script);
  });
}

function tokenClient() {
  if (!client) {
    client = window.google.accounts.oauth2.initTokenClient({
      client_id: GOOGLE_CLIENT_ID,
      scope: DRIVE_SCOPE,
      callback: () => {},
    });
    // Authorized JavaScript origin: https://delpheum.github.io (config.js GOOGLE_ORIGIN). No /phalanx path.
  }
  return client;
}

function requestToken(prompt) {
  return new Promise((resolve) => {
    const current = tokenClient();
    current.callback = (response) => {
      if (!response || response.error || !response.access_token) {
        resolve(false);
        return;
      }
      token = response.access_token;
      expiresAt = Date.now() + (Number(response.expires_in) || 3600) * 1000;
      armRenew();
      resolve(true);
    };
    current.error_callback = () => resolve(false);
    const options = {};
    if (prompt !== undefined) options.prompt = prompt;
    current.requestAccessToken(options);
  });
}

function armRenew() {
  clearTimeout(renewTimer);
  const wait = Math.max(20000, expiresAt - Date.now() - 5 * 60 * 1000);
  renewTimer = setTimeout(() => {
    silentRenew().catch((error) => logFailure('renew', error));
  }, wait);
}

export function takeForeignBlock() {
  const owner = foreignBlock;
  foreignBlock = null;
  return owner;
}

async function acceptToken() {
  const current = getToken();
  if (!current) return false;
  const gate = await beginSync(current);
  if (!gate.upload) {
    await revokeToken();
    if (gate.revoke) {
      foreignBlock = gate.owner;
      const choice = await presentMismatch(gate.owner);
      foreignBlock = null;
      if (choice === 'sign-in') return signIn();
    }
    return false;
  }
  emit();
  return true;
}

export async function signIn() {
  await loadScript();
  const ok = await requestToken('select_account');
  if (!ok) return false;
  const accepted = await acceptToken();
  if (accepted) await setMeta('googleSeen', true);
  return accepted;
}

export async function silentRenew() {
  if (!navigator.onLine) return false;
  try {
    await loadScript();
  } catch {
    return false;
  }
  const ok = await requestToken('');
  if (!ok) return false;
  return acceptToken();
}

export async function bootAuth() {
  const seen = await getMeta('googleSeen');
  if (!seen || !navigator.onLine) return false;
  return silentRenew();
}

export async function revokeToken() {
  const current = token;
  token = '';
  expiresAt = 0;
  clearTimeout(renewTimer);
  client = null;
  clearSessionAccount();
  if (current && window.google?.accounts?.oauth2?.revoke) {
    await new Promise((resolve) => {
      try {
        window.google.accounts.oauth2.revoke(current, () => resolve());
      } catch {
        resolve();
      }
    });
  }
  emit();
}
