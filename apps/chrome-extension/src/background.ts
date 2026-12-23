/**
 * Runs in the background: the toolbar icon opens the planner in Chrome's side panel, and the right-click
 * menu can add selected text as a task, or save the page or a link as a video to watch.
 */
import { uid, type State } from './model.ts';
import { dateOf, localTimeZone, replanToday } from './plan.ts';
import { parseEntry } from './quickadd.ts';
import { loadState, saveState } from './store.ts';

const ADD_TASK = 'planner-add-task';
const ADD_WATCH = 'planner-add-watch';
const ADD_LINK = 'planner-add-link';

const usePanel = () => chrome.sidePanel?.setPanelBehavior({ openPanelOnActionClick: true }).catch(() => undefined);

chrome.runtime.onInstalled.addListener(() => {
  void usePanel();
  void chrome.contextMenus.removeAll().then(() => {
    chrome.contextMenus.create({ id: ADD_TASK, title: 'Add “%s” to my tasks', contexts: ['selection'] });
    chrome.contextMenus.create({ id: ADD_WATCH, title: 'Add this page to To watch', contexts: ['page', 'video'] });
    chrome.contextMenus.create({ id: ADD_LINK, title: 'Add this link to To watch', contexts: ['link'] });
  });
});
chrome.runtime.onStartup?.addListener(() => void usePanel());

async function save(change: (s: State) => State): Promise<void> {
  const tz = localTimeZone();
  await saveState(replanToday(change(await loadState()), Date.now(), tz));
  await chrome.action.setBadgeBackgroundColor({ color: '#739BEA' });
  await chrome.action.setBadgeText({ text: '+1' });
  setTimeout(() => void chrome.action.setBadgeText({ text: '' }), 3000);
}

const cleanTitle = (t: string) => t.replace(/\s*[-–|]\s*YouTube\s*$/i, '').replace(/^\(\d+\)\s*/, '').trim().slice(0, 200);

chrome.contextMenus.onClicked.addListener((info, tab) => {
  const now = Date.now();
  const createdAt = new Date(now).toISOString();
  if (info.menuItemId === ADD_TASK && info.selectionText) {
    const parsed = parseEntry(info.selectionText.replace(/\s+/g, ' ').slice(0, 200), dateOf(now, localTimeZone()), { minutes: 30, priority: 'medium', type: 'task' });
    if (!parsed || parsed.kind === 'commitment' || parsed.kind === 'watch') return;
    void save((s) => ({ ...s, tasks: [...s.tasks, { id: uid(), title: parsed.title, kind: parsed.kind, subject: parsed.subject, habitId: null, minutes: parsed.minutes, priority: parsed.priority, due: parsed.due, day: parsed.day, at: parsed.at, notBefore: null, done: false, doneAt: null, createdAt }] }));
  }
  if (info.menuItemId === ADD_WATCH || info.menuItemId === ADD_LINK) {
    const url = info.menuItemId === ADD_LINK ? info.linkUrl : info.pageUrl;
    if (!url || !/^https?:\/\//i.test(url)) return;
    const title = (info.menuItemId === ADD_WATCH && tab?.title ? cleanTitle(tab.title) : '') || url.replace(/^https?:\/\/(www\.)?/, '').slice(0, 80);
    void save((s) => ({ ...s, watch: [...s.watch, { id: uid(), title, url: url.slice(0, 2000), minutes: 15, plan: false, watched: false, watchedAt: null, createdAt }] }));
  }
});
