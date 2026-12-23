/** Three quick steps the first time: your hours, what's already fixed, your habits. */
import { chips, h } from '../dom.ts';
import { WHEN_LABEL, type State } from '../model.ts';
import type { App } from './core.ts';
import { habitsView } from './progress-views.ts';
import { commitmentsSection } from './settings.ts';

const WHENS = (['any', 'morning', 'afternoon', 'evening'] as const).map((w) => ({ value: w, label: WHEN_LABEL[w] }));

export function onboarding(app: App, step: number, go: (step: number) => void): HTMLElement {
  const p = app.state.prefs;
  const finish = () => app.update((s) => ({ ...s, onboarded: true }), 'All set — add tasks, homework and goals and they’ll be planned around all of this.');
  const dots = h('div', { class: 'dots', 'aria-hidden': 'true' }, [0, 1, 2].map((i) => h('span', { class: i === step ? 'on' : '' })));
  const nav = (back: boolean, nextLabel: string, next: () => void) => h('div', { class: 'ob-nav' },
    back ? h('button', { type: 'button', class: 'btn ghost', onClick: () => go(step - 1) }, 'Back') : h('button', { type: 'button', class: 'btn ghost', onClick: finish }, 'Skip setup'),
    h('button', { type: 'button', class: 'btn primary', onClick: next }, nextLabel));
  const set = (patch: Partial<State['prefs']>) => app.update((s) => ({ ...s, prefs: { ...s.prefs, ...patch } }));
  if (step === 0) {
    const t = (id: string, value: string, apply: (v: string) => void) => h('input', { class: 'input', id, type: 'time', value, onChange: (e: Event) => { const v = (e.target as HTMLInputElement).value; if (v) apply(v); } });
    return h('div', { class: 'onboard' }, dots,
      h('h2', null, 'When do you work?'),
      h('p', { class: 'muted' }, 'Your planner only fills these hours. You can change them any time.'),
      h('span', { class: 'label strong' }, 'Weekdays'),
      h('div', { class: 'row2' }, t('ob-wd-start', p.weekdayHours.start, (v) => set({ weekdayHours: { ...p.weekdayHours, start: v } })), t('ob-wd-end', p.weekdayHours.end, (v) => set({ weekdayHours: { ...p.weekdayHours, end: v } }))),
      h('span', { class: 'label strong' }, 'Weekends and holidays'),
      h('div', { class: 'row2' }, t('ob-we-start', p.weekendHours.start, (v) => set({ weekendHours: { ...p.weekendHours, start: v } })), t('ob-we-end', p.weekendHours.end, (v) => set({ weekendHours: { ...p.weekendHours, end: v } }))),
      h('span', { class: 'label strong' }, 'You focus best in the'),
      chips(WHENS, p.focusWhen, (v) => set({ focusWhen: v })),
      nav(false, 'Next', () => go(1)));
  }
  if (step === 1) {
    return h('div', { class: 'onboard' }, dots,
      h('h2', null, 'What’s already fixed?'),
      h('p', { class: 'muted' }, 'School, work, clubs — anything at a set time. Nothing will be planned over these. Holidays can be added in Settings.'),
      commitmentsSection(app),
      nav(true, 'Next', () => go(2)));
  }
  return h('div', { class: 'onboard' }, dots,
    h('h2', null, 'Any habits?'),
    h('p', { class: 'muted' }, 'Things you do regularly, like piano practice or the gym. They’re planned on the right days.'),
    habitsView(app),
    nav(true, 'Finish', finish));
}
