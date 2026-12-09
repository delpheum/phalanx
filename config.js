/**
 * Public config for Phalanx. Nothing in this file is a secret.
 * The Google OAuth client id is a browser client id: it is meant to ship in the page.
 * Restrict it by JavaScript origin in Google Cloud (localhost and the GitHub Pages origin).
 * PICKER_API_KEY stays empty until a browser API key exists. v1.0 does not open the Google Picker.
 */
export const APP_VERSION = '1.0.0';

/** Empty uses relative URLs, which work at a GitHub Pages subpath such as /phalanx/. */
export const BASE_PATH = '';

export const GOOGLE_CLIENT_ID = '255490447736-rqd27gqg0ja36ipv65e4l30p0ldqq4g3.apps.googleusercontent.com';

export const PICKER_API_KEY = '';

/** v1.0 reads and writes only files this app creates. Calendar is not requested until a release that uses it. */
export const DRIVE_SCOPE = 'https://www.googleapis.com/auth/drive.file';

export const TIME_ZONE = 'America/New_York';

export const DRIVE_FOLDER_NAME = 'Phalanx';
