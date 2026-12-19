/**
 * Runs in the background: adds "Add to my to-do list" to the right-click menu for selected text, and
 * opens setup the first time the extension is installed.
 */
import { uid, type State } from './model.ts';
import { dateOf, localTimeZone, replanToday } from './plan.ts';
import { parseTodo } from './quickadd.ts';
import { loadState, saveState } from './store.ts';

const MENU_ID = 'ascend-add-todo';

chrome.runtime.onInstalled.addListener(() => {
  void chrome.contextMenus.removeAll().then(() => chrome.contextMenus.create({ id: MENU_ID, title: 'Add “%s” to my to-do list', contexts: ['selection'] }));
  void loadState().then((s) => {
    if (!s.settings.setupDone) void chrome.tabs.create({ url: chrome.runtime.getURL('week.html#setup') });
  });
});

chrome.contextMenus.onClicked.addListener((info) => {
  if (info.menuItemId !== MENU_ID || !info.selectionText) return;
  void (async () => {
    const tz = localTimeZone();
    const now = Date.now();
    const parsed = parseTodo(info.selectionText!.replace(/\s+/g, ' ').slice(0, 200), dateOf(now, tz), { minutes: 30, priority: 'normal' });
    if (!parsed) return;
    const state: State = await loadState();
    const todo = { id: uid(), title: parsed.title, minutes: parsed.minutes, priority: parsed.priority, due: parsed.due, done: false, doneAt: null, createdAt: new Date(now).toISOString() };
    await saveState(replanToday({ ...state, todos: [...state.todos, todo] }, now, tz));
    await chrome.action.setBadgeBackgroundColor({ color: '#739BEA' });
    await chrome.action.setBadgeText({ text: '+1' });
    setTimeout(() => void chrome.action.setBadgeText({ text: '' }), 3000);
  })();
});
