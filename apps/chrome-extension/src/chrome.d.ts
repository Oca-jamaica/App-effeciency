/** The small part of the Chrome extension API this extension uses. */
declare namespace chrome {
  namespace storage {
    interface StorageChange { oldValue?: unknown; newValue?: unknown }
    const local: {
      get(keys: string | string[]): Promise<Record<string, unknown>>;
      set(items: Record<string, unknown>): Promise<void>;
    };
    const onChanged: { addListener(fn: (changes: Record<string, StorageChange>, area: string) => void): void };
  }
  namespace runtime {
    function getURL(path: string): string;
    const onInstalled: { addListener(fn: () => void): void };
    const onStartup: { addListener(fn: () => void): void } | undefined;
  }
  namespace tabs {
    function create(props: { url: string }): Promise<unknown>;
  }
  namespace contextMenus {
    function create(props: { id: string; title: string; contexts: string[] }): void;
    function removeAll(): Promise<void>;
    const onClicked: { addListener(fn: (info: { menuItemId: string | number; selectionText?: string; pageUrl?: string; linkUrl?: string }, tab?: { title?: string; url?: string }) => void): void };
  }
  namespace sidePanel {
    function setPanelBehavior(behavior: { openPanelOnActionClick: boolean }): Promise<void>;
  }
  namespace action {
    function setBadgeText(details: { text: string }): Promise<void>;
    function setBadgeBackgroundColor(details: { color: string }): Promise<void>;
  }
}
