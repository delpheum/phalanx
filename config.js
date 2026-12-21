/**
 * Public config for Phalanx. Nothing in this file is a secret.
 * The Google OAuth client id is a browser client id: it is meant to ship in the page.
 * PICKER_API_KEY stays empty until a browser API key exists. v0.1 does not open the Google Picker.
 */
export const APP_VERSION = '0.1.24';

/** Cache name for this build. Cleanup drops every other cache, including phalanx-1.0.x. It does not compare version numbers. */
export const CACHE_NAME = `phalanx-${APP_VERSION}`;

export function isCurrentAppCache(key) {
  return key === CACHE_NAME;
}

/**
 * Leave this empty. Asset URLs are relative, so the same files work at
 * http://127.0.0.1:8080/, at https://delpheum.github.io/phalanx/, and at
 * https://delpheum-phalanx.pages.dev/.
 * Do not set this to "/phalanx": nothing prefixes it, and a prefix would break a root host.
 */
export const BASE_PATH = '';

/** Live site. GitHub Pages serves the main branch root at this subpath. */
export const PAGES_URL = 'https://delpheum.github.io/phalanx/';

/**
 * Google sign-in origin. Authorized JavaScript origins cannot include a path,
 * so this is the host only, not /phalanx/. The token flow does not redirect.
 * If the Cloud console requires a redirect URI anyway, use this same origin.
 * Local development can add http://127.0.0.1:8080 and http://localhost:8080 beside it.
 */
export const GOOGLE_ORIGIN = 'https://delpheum.github.io';

export const GOOGLE_CLIENT_ID = '255490447736-rqd27gqg0ja36ipv65e4l30p0ldqq4g3.apps.googleusercontent.com';

export const PICKER_API_KEY = '';

/** v0.1 reads and writes only files this app creates. Calendar is not requested until a release that uses it. */
export const DRIVE_SCOPE = 'https://www.googleapis.com/auth/drive.file';

export const TIME_ZONE = 'America/New_York';

export const DRIVE_FOLDER_NAME = 'Phalanx';
