type StorageArea = {
  get(key: string | string[]): Promise<Record<string, any>>;
  set(values: Record<string, unknown>): Promise<void>;
  remove(key: string): Promise<void>;
  setAccessLevel(options: { accessLevel: "TRUSTED_CONTEXTS" }): Promise<void>;
};

type ChromeEvent<Listener> = { addListener(listener: Listener): void; removeListener(listener: Listener): void };

declare const chrome: {
  action: { onClicked: { addListener(listener: () => void): void } };
  declarativeNetRequest: {
    updateSessionRules(change: { removeRuleIds?: number[]; addRules?: Array<{ id: number; condition: { urlFilter: string; resourceTypes: string[] }; action: { type: "block" } }> }): Promise<void>;
  };
  permissions: {
    request(access: { origins: string[] }): Promise<boolean>;
    remove(access: { origins: string[] }): Promise<boolean>;
  };
  commands: { onCommand: { addListener(listener: (command: string, tab?: { id?: number }) => void): void } };
  tabs: {
    sendMessage(id: number, message: unknown): Promise<unknown>;
    create(details: { url: string; openerTabId?: number }): Promise<{ id?: number }>;
    getCurrent(): Promise<{ id?: number } | undefined>;
    remove(id: number): Promise<void>;
    onUpdated: ChromeEvent<(id: number, change: { url?: string }) => void>;
    onRemoved: ChromeEvent<(id: number) => void>;
  };
  runtime: {
    id?: string;
    getURL(path: string): string;
    openOptionsPage(): void;
    onInstalled: { addListener(listener: (details: { reason: string }) => void): void };
    sendMessage(message: unknown): Promise<unknown>;
    onMessage: { addListener(listener: (message: unknown, sender: { origin?: string }, reply: (value: unknown) => void) => boolean): void };
  };
  identity: {
    getRedirectURL(path?: string): string;
    launchWebAuthFlow(details: { url: string; interactive: boolean }): Promise<string | undefined>;
  };
  storage: {
    local: StorageArea;
    session: StorageArea;
    onChanged: {
      addListener(listener: (changes: Record<string, { newValue?: unknown }>, area: string) => void): void;
      removeListener(listener: (changes: Record<string, { newValue?: unknown }>, area: string) => void): void;
    };
  };
};
