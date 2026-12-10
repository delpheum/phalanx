import { getDoc, getMeta, listDocs, setMeta } from '../db.js';
import { h } from '../dom.js';
import { activePlan, activeProgram, collectSessions, FILES } from '../model.js';
import { etWeekday, formatDisplayDate } from '../time.js';
import { findActive } from '../workout-model.js';
import { getToken, signIn } from '../auth.js';
import { CANCEL_WORKOUT_PROMPT, cancelInProgressWorkout } from '../cancel-workout.js';
import { ask, reportError } from '../dialog.js';
import { paintStatus, scheduleSync } from '../sync.js';

function clockLabel(hm, mode) {
  const [hourText, minute] = hm.split(':');
  const hour = Number(hourText);
  if (mode === '24') return `${hourText}:${minute}`;
  const suffix = hour >= 12 ? 'PM' : 'AM';
  const shown = hour % 12 || 12;
  return `${shown}:${minute} ${suffix}`;
}

export async function render(root, { navigate }) {
  const [programDoc, planDoc, docs, samples, settingsDoc, flash] = await Promise.all([
    getDoc(FILES.programs),
    getDoc(FILES.plan),
    listDocs(),
    getMeta('sampleSessions'),
    getDoc(FILES.settings),
    getMeta('flash'),
  ]);
  if (flash) await setMeta('flash', '');
  const program = activeProgram(programDoc);
  const plan = activePlan(planDoc);
  const settings = settingsDoc?.records?.[0] || {};
  const sessions = collectSessions(docs).filter((session) => session && !session.deleted);
  const history = [...sessions, ...((samples || []).filter((session) => !session.deleted))];
  history.sort((a, b) => String(b.startedAt).localeCompare(String(a.startedAt)));
  const active = findActive(sessions);
  const weekday = etWeekday(new Date());
  const planned = (program?.days || []).includes(weekday);
  const dayName = weekday.charAt(0).toUpperCase() + weekday.slice(1);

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
      h('h1', {}, formatDisplayDate(new Date())),
      h('p', { class: 'hint', 'data-sync': '1' }, 'Saved on this phone.'),
    ),
    flash ? h('p', { class: 'banner' }, flash) : null,
    h('section', { class: 'card hero' },
      h('h2', {}, plan?.name || 'Full Body'),
      h('p', {}, planned
        ? `${dayName} is a full-body day.`
        : `${dayName} is not a planned lifting day. You can still start the workout.`),
      h('p', { class: 'hint' }, `${program?.location || ''} · ${clockLabel(program?.startTime || '06:00', settings.timeFormat)}–${clockLabel(program?.endTime || '07:00', settings.timeFormat)}`),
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
    h('section', {},
      h('h2', { class: 'section-title' }, 'Recent'),
      history.length ? h('ul', { class: 'list' }, history.slice(0, 8).map((session) => {
        const done = (session.sets || []).filter((set) => set.completedAt && !set.deleted && !set.skipped).length;
        const inProgress = active && session.id === active.id;
        const open = h('button', {
          type: 'button',
          class: 'list-btn',
          onclick: () => navigate(session.endedAt ? `#/summary?id=${session.id}` : '#/workout'),
        },
          h('span', {}, `${formatDisplayDate(session.startedAt)} · ${session.name || 'Workout'}`),
          h('span', { class: 'hint' }, `${session.sample ? 'Sample · ' : ''}${inProgress ? 'In progress · ' : ''}${done} sets`),
        );
        if (!inProgress) return h('li', {}, open);
        return h('li', { class: 'in-progress' },
          open,
          h('button', {
            type: 'button',
            class: 'btn danger cancel-workout',
            onclick: () => cancelFromHome(session),
          }, 'Cancel workout'),
        );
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
    h('nav', { class: 'nav' },
      h('a', { href: '#/', 'aria-current': 'page' }, 'Workout'),
      h('a', { href: '#/templates' }, 'Templates'),
      h('a', { href: '#/settings' }, 'Settings'),
    ),
  ));
  paintStatus();
}

export function destroy() {}
