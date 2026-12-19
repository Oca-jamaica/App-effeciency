/** The popup: add a to-do in a second, see today, tick things off. The full week opens in a tab. */
import { checkbox, h, mount } from './dom.ts';
import { fmtDay, fmtTime, quickAdd, showItem, startApp, todoList, weeksAhead, type App } from './app.ts';
import { toggleBlock, type PlanItem } from './plan.ts';

const root = document.getElementById('app')!;
let tab: 'today' | 'todo' = 'today';

function openWeek(hash = ''): void {
  const url = `week.html${hash}`;
  if (typeof chrome !== 'undefined' && chrome.tabs) void chrome.tabs.create({ url: chrome.runtime.getURL(url) });
  else location.href = url;
}

// Containers that stay put between refreshes, so typing in quick add is never interrupted.
const banner = h('div');
const tabs = h('div');
const content = h('div', { class: 'content' });
let built = false;

function itemRow(app: App, i: PlanItem): HTMLElement {
  const busy = i.kind === 'busy';
  const canTick = !!i.blockId && !busy;
  return h(
    'li',
    { class: `item k-${i.kind} s-${i.status}` },
    h('span', { class: 'item-time' }, fmtTime(i.start, app.tz)),
    h('button', { type: 'button', class: 'item-main', onClick: () => showItem(app, i), disabled: busy, 'aria-label': `${i.title}, ${fmtTime(i.start, app.tz)} to ${fmtTime(i.end, app.tz)}` },
      h('span', { class: 'item-title' }, i.title),
      h('span', { class: 'item-sub' }, busy ? 'busy' : i.status === 'missed' ? 'not done · moved later' : `${Math.round((i.end - i.start) / 60_000)} min`)),
    canTick ? checkbox(i.status === 'done', `Mark ${i.title} done`, () => app.update((s) => toggleBlock(s, i.blockId!, app.now(), app.tz))) : h('span', { class: 'check-space' }),
  );
}

function render(app: App): void {
  if (!built) {
    built = true;
    mount(
      root,
      h('header', { class: 'pop-head' },
        h('div', null, h('div', { class: 'brand' }, 'ASCEND'), h('div', { class: 'muted small' }, fmtDay(app.today(), { weekday: 'long', day: 'numeric', month: 'long' }))),
        h('div', { class: 'head-actions' },
          h('button', { type: 'button', class: 'btn', onClick: () => openWeek() }, 'My week'),
          h('button', { type: 'button', class: 'icon-btn', 'aria-label': 'Set up my week', title: 'Set up my week', onClick: () => openWeek('#setup') }, '⚙'))),
      banner,
      quickAdd(app),
      tabs,
      content,
    );
  }
  const weeks = weeksAhead(app);
  const today = app.today();
  const now = app.now();
  mount(banner, app.state.settings.setupDone ? null : h('div', { class: 'banner' },
    h('div', null, h('strong', null, 'Set up your week in a minute'), h('div', { class: 'muted small' }, 'Add school, habits like piano, and goals. Then your to-dos fit around them.')),
    h('button', { type: 'button', class: 'btn primary', onClick: () => openWeek('#setup') }, 'Set up')));
  const open = app.state.todos.filter((t) => !t.done).length;
  mount(tabs, h('div', { class: 'seg', role: 'tablist' },
    h('button', { type: 'button', role: 'tab', 'aria-selected': String(tab === 'today'), class: tab === 'today' ? 'on' : '', onClick: () => { tab = 'today'; render(app); } }, 'Today'),
    h('button', { type: 'button', role: 'tab', 'aria-selected': String(tab === 'todo'), class: tab === 'todo' ? 'on' : '', onClick: () => { tab = 'todo'; render(app); } }, `To-do${open ? ` (${open})` : ''}`)));

  if (tab === 'todo') {
    mount(content, todoList(app, weeks));
    return;
  }
  const items = weeks[0]!.days.find((d) => d.date === today)?.items ?? [];
  const next = items.find((i) => i.kind !== 'busy' && i.end > now && i.status !== 'done' && i.status !== 'missed');
  mount(
    content,
    next ? h('div', { class: 'next' },
      h('div', { class: 'eyebrow' }, next.start <= now ? 'Now' : 'Next'),
      h('div', { class: 'next-title' }, next.title),
      h('div', { class: 'muted small' }, `${fmtTime(next.start, app.tz)}–${fmtTime(next.end, app.tz)}`),
      next.blockId ? h('button', { type: 'button', class: 'btn primary', onClick: () => app.update((s) => toggleBlock(s, next.blockId!, app.now(), app.tz), `Nice — ${next.title} done`) }, 'Done') : null) : null,
    items.length ? h('ul', { class: 'items' }, items.map((i) => itemRow(app, i))) : h('p', { class: 'empty' }, 'Nothing planned today. Add a to-do above and it’s fitted into your day.'),
  );
}

void startApp(render);
