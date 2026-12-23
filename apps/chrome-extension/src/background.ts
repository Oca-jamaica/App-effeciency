/**
 * Runs in the background: the toolbar icon opens the planner in Chrome's side panel, and selected text
 * on any page can be added as a task from the right-click menu.
 */
import { uid, type State } from './model.ts';
import { dateOf, localTimeZone, replanToday } from './plan.ts';
import { parseEntry } from './quickadd.ts';
import { loadState, saveState } from './store.ts';

const MENU_ID = 'planner-add-task';

const usePanel = () => chrome.sidePanel?.setPanelBehavior({ openPanelOnActionClick: true }).catch(() => undefined);

chrome.runtime.onInstalled.addListener(() => {
  void usePanel();
  void chrome.contextMenus.removeAll().then(() => chrome.contextMenus.create({ id: MENU_ID, title: 'Add “%s” to my tasks', contexts: ['selection'] }));
});
chrome.runtime.onStartup?.addListener(() => void usePanel());

chrome.contextMenus.onClicked.addListener((info) => {
  if (info.menuItemId !== MENU_ID || !info.selectionText) return;
  void (async () => {
    const tz = localTimeZone();
    const now = Date.now();
    const parsed = parseEntry(info.selectionText!.replace(/\s+/g, ' ').slice(0, 200), dateOf(now, tz), { minutes: 30, priority: 'medium' });
    if (!parsed) return;
    const state: State = await loadState();
    const next: State = parsed.kind === 'commitment'
      ? { ...state, commitments: [...state.commitments, { id: uid(), title: parsed.title, from: parsed.from, to: parsed.to, days: [], date: parsed.date }] }
      : { ...state, tasks: [...state.tasks, { id: uid(), title: parsed.title, minutes: parsed.minutes, priority: parsed.priority, due: parsed.due, notBefore: null, done: false, doneAt: null, createdAt: new Date(now).toISOString() }] };
    await saveState(replanToday(next, now, tz));
    await chrome.action.setBadgeBackgroundColor({ color: '#739BEA' });
    await chrome.action.setBadgeText({ text: '+1' });
    setTimeout(() => void chrome.action.setBadgeText({ text: '' }), 3000);
  })();
});
