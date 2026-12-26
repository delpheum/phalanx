import { getDoc, getMeta, listDocs, readSettings, saveRecordFile, setMeta } from '../db.js';
import { field, h } from '../dom.js';
import { liveBodyweightEntries, latestBodyweight, makeBodyweightEntry, upsertBodyweightEntry } from '../bodyweight.js';
import { collectSessions, FILES } from '../model.js';
import { etDate, formatDisplayDate, nowIso } from '../time.js';
import { findActive } from '../workout-model.js';
import { getToken, signIn } from '../auth.js';
import { CANCEL_WORKOUT_PROMPT, cancelInProgressWorkout } from '../cancel-workout.js';
import { ask, reportError } from '../dialog.js';
import { paintStatus, scheduleSync } from '../sync.js';
import { readTemplateRecords } from '../template-store.js';
import { lastFinishedLift, lastUsedTemplate, startWorkoutHash } from '../launch.js';
import { dayTotals, nutritionTargets, progressRatio } from '../nutrition.js';
import { bodyWeightUnit, trimNum } from '../units.js';

export async function render(root, { navigate }) {
  const [docs, samples, settings, bodyDoc, foodDoc, flash, templates] = await Promise.all([
    listDocs(),
    getMeta('sampleSessions'),
    readSettings(),
    getDoc(FILES.bodyweight),
    getDoc(FILES.nutritionLog),
    getMeta('flash'),
    readTemplateRecords(),
  ]);
  if (flash) await setMeta('flash', '');
  const sessions = collectSessions(docs).filter((session) => session && !session.deleted);
  const history = [...sessions, ...((samples || []).filter((session) => !session.deleted))];
  history.sort((a, b) => String(b.startedAt).localeCompare(String(a.startedAt)));
  const active = findActive(sessions);
  const last = lastFinishedLift(sessions);
  const planned = lastUsedTemplate(templates);
  const today = etDate(new Date());
  const totals = dayTotals(foodDoc?.records || [], today);
  const targets = nutritionTargets(settings);
  const unit = bodyWeightUnit(settings);
  const latest = latestBodyweight(bodyDoc?.records || []);
  const todayWeight = liveBodyweightEntries(bodyDoc?.records || []).find((entry) => entry.date === today);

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

  async function logWeight() {
    const input = h('input', {
      inputmode: 'decimal',
      autocomplete: 'off',
      'aria-label': `Bodyweight in ${unit}`,
      placeholder: latest ? trimNum(latest.weight) : unit,
      value: todayWeight ? String(todayWeight.weight) : '',
    });
    const dialog = h('dialog', { class: 'sheet' },
      h('form', { method: 'dialog' },
        h('h2', {}, 'Log Weight'),
        h('p', { class: 'hint' }, 'Saved to your dated bodyweight log.'),
        field(`Weight (${unit})`, input),
        h('div', { class: 'actions' },
          h('button', { type: 'submit', value: 'cancel', class: 'btn ghost' }, 'Cancel'),
          h('button', { type: 'submit', value: 'ok', class: 'btn primary' }, 'Save'),
        ),
      ),
    );
    root.append(dialog);
    dialog.addEventListener('close', async () => {
      const saved = dialog.returnValue === 'ok';
      const value = input.value;
      dialog.remove();
      if (!saved) return;
      const entry = makeBodyweightEntry({
        date: today,
        weight: Number(String(value).replace(',', '.')),
        unit,
        at: nowIso(),
      });
      if (!entry) {
        reportError('Enter a bodyweight greater than zero.', 'Bodyweight was not saved');
        return;
      }
      const next = upsertBodyweightEntry(bodyDoc?.records || [], entry);
      await saveRecordFile(FILES.bodyweight, 'phalanx.core.bodyweight', next);
      const newest = latestBodyweight(next);
      if (newest) {
        await saveRecordFile(FILES.settings, 'phalanx.core.settings', [{
          ...settings,
          bodyWeight: newest.weight,
          bodyWeightUnit: newest.unit,
          updatedAt: nowIso(),
        }]);
      }
      scheduleSync();
      render(root, { navigate });
    }, { once: true });
    dialog.showModal();
    input.focus();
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
    : null;

  const heroName = active?.name || planned?.name || last?.name || 'Full Body';
  root.replaceChildren(h('main', { class: 'screen' },
    h('header', { class: 'top' },
      h('p', { class: 'eyebrow' }, 'Phalanx'),
      h('h1', {}, 'Today'),
      h('p', { class: 'hint', 'data-sync': '1' }, 'Saved on this phone.'),
    ),
    flash ? h('p', { class: 'banner' }, flash) : null,
    h('section', { class: 'card hero' },
      h('p', { class: 'eyebrow' }, active ? 'In progress' : 'Next workout'),
      h('h2', {}, heroName),
      h('p', { class: 'hint' }, active
        ? 'Pick up where you left off.'
        : 'One tap starts the session. Floor is the short morning fallback.'),
      h('div', { class: 'hero-actions' },
        h('button', {
          type: 'button',
          class: 'btn primary hero-start',
          onclick: () => navigate(active ? '#/workout' : startWorkoutHash({ sessions, templates })),
        }, active ? 'Resume Workout' : 'Start Workout'),
        h('button', {
          type: 'button',
          class: 'btn ghost hero-floor',
          onclick: () => navigate(active ? '#/workout' : '#/workout?floor=1'),
        }, '20-min Floor'),
      ),
      active ? h('button', {
        type: 'button',
        class: 'btn danger cancel-workout',
        onclick: () => cancelFromHome(active),
      }, 'Cancel workout') : null,
    ),
    h('section', { class: 'card fuel-snap' },
      h('div', { class: 'card-head' },
        h('h2', {}, 'Fuel'),
        h('button', { type: 'button', class: 'btn ghost', onclick: () => navigate('#/fuel?log=1') }, 'Log Food'),
      ),
      meter('Calories', totals.calories, targets.calories, ''),
      meter('Protein', totals.protein, targets.protein, 'g'),
    ),
    h('section', { class: 'card weigh-card' },
      h('div', { class: 'card-head' },
        h('div', {},
          h('h2', {}, 'Quick Weigh-In'),
          h('p', { class: 'hint' }, todayWeight
            ? `Today: ${trimNum(todayWeight.weight)} ${todayWeight.unit || unit}`
            : (latest ? `Last: ${trimNum(latest.weight)} ${latest.unit || unit}` : 'No weight logged yet.')),
        ),
        h('button', { type: 'button', class: 'btn primary weigh-pill', onclick: logWeight }, 'Log Weight'),
      ),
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
      history.length ? h('ul', { class: 'list' }, history.slice(0, 6).map((session) => {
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

function meter(label, value, target, unit) {
  const ratio = progressRatio(value, target);
  return h('div', { class: 'meter' },
    h('div', { class: 'meter-head' },
      h('span', {}, label),
      h('span', { class: 'hint' }, `${Math.round(value)} / ${Math.round(target)}${unit}`),
    ),
    h('div', { class: 'meter-track', role: 'progressbar', 'aria-valuenow': String(Math.round(value)), 'aria-valuemin': '0', 'aria-valuemax': String(Math.round(target)), 'aria-label': label },
      h('span', { class: 'meter-fill', style: `width:${Math.round(ratio * 100)}%` }),
    ),
  );
}

export function destroy() {}
