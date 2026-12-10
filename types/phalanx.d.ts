/**
 * Core Phalanx records. These describe the JSON files. They are not loaded by the app.
 */

export interface RecordBase {
  id: string;
  updatedAt: string;
  deleted?: boolean;
}

export interface Envelope<T = RecordBase> {
  format: string;
  version: number;
  timezone?: string;
  updatedAt: string;
  records: T[];
}

export interface SetRecord extends RecordBase {
  exerciseId?: string;
  setNumber?: number | null;
  order?: number | null;
  setKind?: string;
  targetWeight?: number | null;
  targetReps?: number | null;
  weight?: number | null;
  reps?: number | null;
  weightUnit?: string | null;
  addedWeight?: number | null;
  addedWeightUnit?: string | null;
  bodyweight?: number | null;
  bodyweightUnit?: string | null;
  distance?: number | null;
  distanceUnit?: string | null;
  seconds?: number | null;
  notes?: string;
  rpe?: number | null;
  restSec?: number | null;
  completedAt?: string | null;
  skipped?: boolean;
}

export interface Session extends RecordBase {
  date?: string;
  month?: string;
  name?: string;
  planId?: string | null;
  templateId?: string | null;
  startedAt?: string;
  endedAt?: string | null;
  durationSec?: number | null;
  notes?: string;
  sample?: boolean;
  source?: string;
  externalKey?: string;
  sets?: Array<SetRecord | null>;
}

export interface TemplateExercise {
  exerciseId: string;
  name?: string;
  strongName?: string;
  sets?: number | null;
  targetWeight?: number | null;
  targetReps?: number | null;
  unit?: string;
  restSec?: number | null;
  notes?: string;
}

export interface Template extends RecordBase {
  name: string;
  notes?: string;
  source?: string;
  sourceName?: string;
  edited?: boolean;
  generated?: boolean;
  lastUsedAt?: string | null;
  exercises?: TemplateExercise[];
}

export interface Exercise extends RecordBase {
  name: string;
  aliases?: string[];
  userAliases?: string[];
  role?: string;
  restSec?: number | null;
  equipment?: string;
  type?: string;
  muscles?: string[];
  swapGroup?: string;
}

export interface Program extends RecordBase {
  name?: string;
  active?: boolean;
  days?: string[];
  startTime?: string;
  endTime?: string;
  planId?: string;
}

declare global {
  interface Window {
    __phalanxInstall?: { prompt: () => void; userChoice: Promise<unknown> } | null;
    google?: {
      accounts: {
        oauth2: {
          initTokenClient: (config: {
            client_id: string;
            scope: string;
            callback: (response: { error?: string; access_token?: string; expires_in?: number }) => void;
          }) => {
            callback: (response: { error?: string; access_token?: string; expires_in?: number }) => void;
            error_callback: () => void;
            requestAccessToken: (options?: { prompt?: string }) => void;
          };
          revoke: (token: string, done: () => void) => void;
        };
      };
    };
    webkitAudioContext?: typeof AudioContext;
  }

  interface NotificationOptions {
    renotify?: boolean;
    vibrate?: number[];
    showTrigger?: unknown;
  }

  // Experimental scheduled-notification API. Absent on some browsers.
  var TimestampTrigger: (new (timestamp: number) => unknown) | undefined;
}

export {};
