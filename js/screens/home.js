import { getDoc, getMeta, listDocs, readSettings, setMeta } from '../db.js';
import { h } from '../dom.js';
import { resolveWorkoutBodyweight } from '../bodyweight.js';
import { collectCardio, liveCardio } from '../cardio.js';
import { activePlan, activeProgram, collectSessions, FILES } from '../model.js';
import { etDate, etWeekday, formatDisplayDate, weekStartKey } from '../time.js';
import { weekPlanView } from '../weekly-plan.js';
import { findActive } from '../workout-model.js';
import { getToken, signIn } from '../auth.js';
import { CANCEL_WORKOUT_PROMPT, cancelInProgressWorkout } from '../cancel-workout.js';
import { ask, reportError } from '../dialog.js';
import { displayLocation } from '../places.js';
import { paintStatus, scheduleSync } from '../sync.js';

const SHORT_DAYS = {
  monday: 'Mon',
  tuesday: 'Tue',
  wednesday: 'Wed',
  thursday: 'Thu',
  friday: 'Fri',
  saturday: 'Sat',
  sunday: 'Sun',
};

function scheduleLabel(program, mode) {
  const days = (program?.days || []).map((day) => SHORT_DAYS[day] || day);
  const start = program?.startTime;
  const end = program?.endTime;
  const when = start && end ? `${clockLabel(start, mode)}–${clockLabel(end, mode)}` : '';
  if (days.length && when) return `${days.join(' · ')} · ${when}`;
  if (days.length) return days.join(' · ');
  return when;
}

function setupCopy(missing) {
  if (missing.length === 1) return `Set your ${missing[0]} in Settings.`;
  if (missing.length === 2) return `Set your ${missing[0]} and ${missing[1]} in Settings.`;
  return `Set your ${missing.slice(0, -1).join(', ')}, and ${missing[missing.length - 1]} in Settings.`;
}

function clockLabel(hm, mode) {
  const [hourText, minute] = hm.split(':');
  const hour = Number(hourText);
  if (mode === '24') return `${hourText}:${minute}`;
  const suffix = hour >= 12 ? 'PM' : 'AM';
  const shown = hour % 12 || 12;
  return `${shown}:${minute} ${suffix}`;
}

export async function render(root, { navigate }) {
  const [programDoc, planDoc, docs, samples, settingsDoc, profileDoc, bodyDoc, flash] = await Promise.all([
    getDoc(FILES.programs),
    getDoc(FILES.plan),
    listDocs(),
    getMeta('sampleSessions'),
    getDoc(FILES.settings),
    getDoc(FILES.profile),
    getDoc(FILES.bodyweight),
    getMeta('flash'),
  ]);
  const settingsNow = await readSettings();
  if (flash) await setMeta('flash', '');
  const program = activeProgram(programDoc);
  const plan = activePlan(planDoc);
  const settings = settingsDoc?.records?.[0] || {};
  const profile = profileDoc?.records?.find((record) => record && !record.deleted) || {};
  const schedule = scheduleLabel(program, settings.timeFormat);
  const missing = [];
  if (!String(profile.name || '').trim()) missing.push('name');
  if (!schedule) missing.push('schedule');
  if (!displayLocation(settings)) missing.push('location');
  const sessions = collectSessions(docs).filter((session) => session && !session.deleted);
  const history = [...sessions, ...((samples || []).filter((session) => !session.deleted))];
  history.sort((a, b) => String(b.startedAt).localeCompare(String(a.startedAt)));
  const active = findActive(sessions);
  const weekday = etWeekday(new Date());
  const planned = (program?.days || []).includes(weekday);
  const dayName = weekday.charAt(0).toUpperCase() + weekday.slice(1);
  const weekStart = weekStartKey(new Date(), settingsNow.weekStart || settings.weekStart || 'monday');
  const weekDays = weekPlanView({
    program,
    liftSessions: sessions,
    cardioSessions: liveCardio(collectCardio(docs)),
    weekStart,
    weekStartsOn: settingsNow.weekStart || 'monday',
  });
  const bodyweight = resolveWorkoutBodyweight({
    records: bodyDoc?.records || [],
    workoutDate: etDate(new Date()),
    settings: settingsNow,
  });

  async function cancelFromHome(session) {
    const yes = await ask(root, CANCEL_WORKOUT_PROMPT);
    if (!yes) return;
    try {
      await cancelInProgressWorkout(session);
    } catch (error) {
      reportError(error?.message || 'This workout could not be cancelled.', 'Could not cancel');
      return;
    }
    navigate('#/');
  }

  const install = window.__phalanxInstall
    ? h('button', {
      type: 'button',
      class: 'btn ghost',
      onclick: async () => {
        window.__phalanxInstall.prompt();
        await window.__phalanxInstall.userChoice;
        window.__phalanxInstall = null;
        render(root, { navigate });
      },
    }, 'Install app')
    : h('p', { class: 'hint' }, 'On the Galaxy, open Chrome’s menu and choose Install app.');

  root.replaceChildren(h('main', { class: 'screen' },
    h('header', { class: 'top' },
      h('p', { class: 'eyebrow' }, 'Phalanx'),
      h('h1', {}, 'Lift'),
      h('p', { class: 'hint', 'data-sync': '1' }, 'Saved on this phone.'),
    ),
    flash ? h('p', { class: 'banner' }, flash) : null,
    h('section', { class: 'card hero' },
      h('h2', {}, plan?.name || 'Full Body'),
      h('p', {}, planned
        ? `${dayName} is a full-body day.`
        : `${dayName} is not a planned lifting day. You can still start the workout.`),
      schedule ? h('p', { class: 'hint' }, schedule) : null,
      missing.length ? h('p', { class: 'hint' }, h('a', { href: '#/settings' }, setupCopy(missing))) : null,
      bodyweight ? null : h('p', { class: 'banner' },
        'Enter your bodyweight to include estimated bodyweight volume. ',
        h('a', { href: '#/bodyweight' }, 'Enter bodyweight'),
      ),
      h('button', {
        type: 'button',
        class: 'btn ghost',
        onclick: () => navigate('#/week'),
      }, 'This week'),
      h('button', {
        type: 'button',
        class: 'btn primary',
        onclick: () => navigate('#/workout'),
      }, active ? 'Resume workout' : 'Start workout'),
      active ? h('button', {
        type: 'button',
        class: 'btn danger cancel-workout',
        onclick: () => cancelFromHome(active),
      }, 'Cancel workout') : null,
    ),
    (samples || []).length ? h('section', { class: 'card' },
      h('h2', {}, 'Sample workouts'),
      h('p', {}, 'Two sample workouts are on this phone so you can try Phalanx with no signal. They are not copied to Google Drive.'),
      h('button', {
        type: 'button',
        class: 'btn ghost',
        onclick: async () => {
          await setMeta('sampleSessions', []);
          render(root, { navigate });
        },
      }, 'Remove samples'),
    ) : null,
    h('section', { class: 'card' },
      h('h2', {}, 'This week'),
      h('div', { class: 'week-strip' }, weekDays.map((day) => h('div', { class: `week-chip${day.today ? ' is-today' : ''}` },
        h('span', { class: 'week-chip-day' }, day.short),
        h('span', { class: 'hint' }, [
          day.plannedLift ? (day.liftDone ? 'Lift ✓' : 'Lift') : '',
          day.plannedRun ? (day.runDone ? 'Run ✓' : 'Run') : '',
          day.plannedBike ? (day.bikeDone ? 'Bike ✓' : 'Bike') : '',
        ].filter(Boolean).join(' ') || '—'),
      ))),
      h('button', { type: 'button', class: 'btn ghost', onclick: () => navigate('#/week') }, 'Open weekly plan'),
    ),
    h('section', {},
      h('h2', { class: 'section-title' }, 'Recent'),
      history.length ? h('ul', { class: 'list' }, history.slice(0, 8).map((session) => {
        const done = (session.sets || []).filter((set) => set.completedAt && !set.deleted && !set.skipped).length;
        const inProgress = active && session.id === active.id;
        return h('li', {}, h('button', {
          type: 'button',
          class: 'list-btn',
          onclick: () => navigate(session.endedAt ? `#/summary?id=${session.id}` : '#/workout'),
        },
          h('span', {}, `${formatDisplayDate(session.startedAt)} · ${session.name || 'Workout'}`),
          h('span', { class: 'hint' }, `${session.sample ? 'Sample · ' : ''}${inProgress ? 'In progress · ' : ''}${done} sets`),
        ));
      })) : h('p', { class: 'hint' }, 'No workouts yet.'),
    ),
    h('section', { class: 'card' },
      getToken()
        ? h('p', {}, 'Signed in. Drive sync runs in the background.')
        : h('button', {
          type: 'button',
          class: 'btn ghost',
          onclick: async () => {
            try {
              const ok = await signIn();
              if (ok) scheduleSync();
              else reportError('Google sign-in did not finish. Workouts stay on this phone.', 'Sign-in did not finish');
            } catch (error) {
              reportError(error?.message || 'Google sign-in could not load.', 'Sign-in did not finish');
            }
            render(root, { navigate });
          },
        }, 'Sign in with Google'),
      install,
      h('p', { class: 'hint' }, 'Phalanx asks Google only for files it creates. ', h('a', { href: './privacy.html' }, 'Privacy policy')),
    ),
  ));
  paintStatus();
}

export function destroy() {}
