// Clicking the toolbar icon opens the settings page.
const api = globalThis.browser ?? globalThis.chrome;
api.action.onClicked.addListener(() => api.runtime.openOptionsPage());
