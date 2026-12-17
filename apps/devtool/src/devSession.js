import './devSession.css';

const EVENTS_URL = '/__tiny_dev/events';
const OVERLAY_ID = 'tiny-dev-build-errors';

function isDevSession() {
  return new URLSearchParams(window.location.search).get('dev') === '1';
}

function ensureOverlay() {
  let overlay = document.getElementById(OVERLAY_ID);
  if (overlay) return overlay;
  overlay = document.createElement('section');
  overlay.id = OVERLAY_ID;
  overlay.hidden = true;
  overlay.setAttribute('role', 'alert');
  document.body.appendChild(overlay);
  return overlay;
}

function hideDiagnostics() {
  const overlay = document.getElementById(OVERLAY_ID);
  if (!overlay) return;
  overlay.hidden = true;
  overlay.replaceChildren();
}

function showDiagnostics(diagnostics) {
  if (!Array.isArray(diagnostics) || diagnostics.length === 0) {
    hideDiagnostics();
    return;
  }
  const overlay = ensureOverlay();
  const title = document.createElement('strong');
  title.textContent = 'Build failed — fix the errors and save';
  const rows = diagnostics.map((line) => {
    const row = document.createElement('pre');
    row.textContent = String(line);
    return row;
  });
  overlay.replaceChildren(title, ...rows);
  overlay.hidden = false;
}

function waitForManager(timeoutMs = 15_000) {
  const started = Date.now();
  return new Promise((resolve) => {
    const check = () => {
      if (window.__tinyDevtoolApps) {
        resolve(window.__tinyDevtoolApps);
        return;
      }
      if (Date.now() - started >= timeoutMs) {
        resolve(null);
        return;
      }
      setTimeout(check, 100);
    };
    check();
  });
}

let refreshing = false;
let refreshQueued = false;

async function refreshCurrentApp() {
  if (refreshing) {
    refreshQueued = true;
    return;
  }
  refreshing = true;
  try {
    const manager = await waitForManager();
    if (!manager) {
      console.error('[tiny dev] the debugger UI did not become ready for reload');
      return;
    }
    if (typeof manager.refreshCurrentApp === 'function') {
      await manager.refreshCurrentApp();
      return;
    }
    if (typeof manager.reloadActiveApp === 'function') {
      await manager.reloadActiveApp();
    }
  } catch (error) {
    console.error('[tiny dev] failed to reload the current app', error);
  } finally {
    refreshing = false;
    if (refreshQueued) {
      refreshQueued = false;
      void refreshCurrentApp();
    }
  }
}

/**
 * Connect the full devtool UI to the `tiny dev` compile/status stream.
 * Enabled only when the dev server opens the debugger with `?dev=1`.
 */
export function startDevSession() {
  if (!isDevSession()) return;

  window.__tinyDevSessionReady = false;
  const events = new EventSource(EVENTS_URL);
  events.onopen = () => {
    window.__tinyDevSessionReady = true;
  };
  events.onerror = () => {
    window.__tinyDevSessionReady = false;
  };
  events.onmessage = (event) => {
    let payload;
    try {
      payload = JSON.parse(event.data);
    } catch {
      return;
    }
    if (payload?.type === 'errors') {
      showDiagnostics(payload.diagnostics);
      return;
    }
    if (payload?.type === 'reload') {
      hideDiagnostics();
      void refreshCurrentApp();
    }
  };
}
