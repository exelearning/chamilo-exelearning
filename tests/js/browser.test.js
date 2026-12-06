import { afterEach, describe, expect, it, vi } from 'vitest';

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
  vi.resetModules();
});

describe('editor host page', () => {
  it('initializes the controls, handles messages and forwards keyboard shortcuts', async () => {
    const origin = 'https://lms.example';
    const editorWindow = { postMessage: vi.fn() };
    const listeners = {};
    const documentListeners = {};
    const click = {};
    const saveButton = { addEventListener: (type, fn) => { click.save = fn; } };
    const closeButton = { addEventListener: (type, fn) => { click.close = fn; } };
    const status = { dataset: {} };
    const config = {
      origin, packageId: 1, expectedHash: 'hash', returnUrl: '/start.php',
      i18n: { saving: 'saving', unsaved: 'unsaved' },
    };
    const controls = {
      iframe: { contentWindow: editorWindow },
      '[data-exelearning-save]': saveButton,
      '[data-exelearning-close]': closeButton,
      '[data-exelearning-status]': status,
      '[data-exelearning-title]': { value: 'Title' },
    };
    const root = {
      dataset: { config: JSON.stringify(config) },
      querySelector: (selector) => controls[selector],
    };
    const win = {
      addEventListener: (type, fn) => { listeners[type] = fn; },
      location: { assign: vi.fn() },
    };
    vi.stubGlobal('window', win);
    vi.stubGlobal('document', {
      querySelector: () => root,
      addEventListener: (type, fn) => { documentListeners[type] = fn; },
    });

    await import('../../resources/js/editor.js');
    const send = (data) => listeners.message({ data, source: editorWindow, origin });
    send({ type: 'DOCUMENT_LOADED' });
    expect(root.dataset.loaded).toBe('true');
    expect(status.textContent).toBe('');
    expect(saveButton.disabled).toBe(false);
    click.close();
    expect(win.location.assign).toHaveBeenCalledWith('/start.php');

    const preventDefault = vi.fn();
    documentListeners.keydown({ key: 'a', ctrlKey: true, preventDefault });
    expect(preventDefault).not.toHaveBeenCalled();
    documentListeners.keydown({ key: 'S', metaKey: true, preventDefault });
    expect(preventDefault).toHaveBeenCalledOnce();
    expect(saveButton.disabled).toBe(true);
    expect(status.dataset.state).toBe('info');
    expect(status.textContent).toBe('saving');
    expect(editorWindow.postMessage).toHaveBeenCalledWith(expect.objectContaining({ type: 'REQUEST_EXPORT' }), origin);
    click.save();
    expect(editorWindow.postMessage).toHaveBeenCalledTimes(1);
  });
});

describe('embedded editor bridge', () => {
  it('does not attach listeners without a configured parent', async () => {
    const win = { addEventListener: vi.fn() };
    win.parent = win;
    vi.stubGlobal('window', win);
    await import('../../resources/js/editor-bridge.js');
    expect(win.addEventListener).not.toHaveBeenCalled();
  });

  it('numbers document updates, marks exports and rejects foreign messages', async () => {
    vi.useFakeTimers();
    const origin = 'https://lms.example';
    const parent = { postMessage: vi.fn() };
    const listeners = {};
    const documentListeners = {};
    const win = {
      parent,
      __EXE_EMBEDDING_CONFIG__: { parentOrigin: origin },
      addEventListener: (type, fn) => { listeners[type] = fn; },
    };
    vi.stubGlobal('window', win);
    vi.stubGlobal('document', {
      addEventListener: (type, fn) => { documentListeners[type] = fn; },
    });
    await import('../../resources/js/editor-bridge.js');
    vi.advanceTimersByTime(1000);
    const manager = {};
    const first = { on: vi.fn() };
    manager.ydoc = first;
    win.eXeLearning = { app: { project: { _yjsBridge: { documentManager: manager } } } };
    vi.advanceTimersByTime(1000);
    expect(first.on).toHaveBeenCalledWith('update', expect.any(Function));
    const update = first.on.mock.calls[0][1];
    update();
    update();
    expect(parent.postMessage).not.toHaveBeenCalled();

    const send = (data, source = parent, messageOrigin = origin) => {
      listeners.message({ data, source, origin: messageOrigin });
    };
    send({ type: 'REQUEST_EXPORT', requestId: 'foreign' }, {});
    send({ type: 'REQUEST_EXPORT', requestId: 'foreign' }, parent, 'https://other.example');
    send(null);
    expect(parent.postMessage).not.toHaveBeenCalled();
    send({ type: 'REQUEST_EXPORT', requestId: 'save' });
    expect(parent.postMessage).toHaveBeenLastCalledWith({ type: 'EXPORT_MARK', requestId: 'save', seq: 2 }, origin);
    vi.advanceTimersByTime(300);
    expect(parent.postMessage).toHaveBeenLastCalledWith({ type: 'DOCUMENT_CHANGED', seq: 2 }, origin);
    vi.advanceTimersByTime(700);
    expect(first.on).toHaveBeenCalledTimes(1);

    const second = { on: vi.fn() };
    manager.ydoc = second;
    vi.advanceTimersByTime(1000);
    expect(second.on).toHaveBeenCalledWith('update', expect.any(Function));

    const preventDefault = vi.fn();
    documentListeners.keydown({ key: 'x', ctrlKey: true, preventDefault });
    expect(preventDefault).not.toHaveBeenCalled();
    documentListeners.keydown({ key: 'S', ctrlKey: true, preventDefault });
    expect(preventDefault).toHaveBeenCalledOnce();
    expect(parent.postMessage).toHaveBeenLastCalledWith({ type: 'SAVE_SHORTCUT' }, origin);
  });
});

describe('package viewer', () => {
  it('hides unsupported controls and toggles fullscreen on supported viewers', async () => {
    const unsupported = {};
    const button = { addEventListener: vi.fn() };
    const viewer = { querySelector: () => button, requestFullscreen: vi.fn() };
    const doc = {
      querySelectorAll: () => [{ querySelector: () => null }, { querySelector: () => unsupported }, viewer],
      fullscreenElement: null,
      exitFullscreen: vi.fn(),
    };
    vi.stubGlobal('document', doc);
    await import('../../resources/js/viewer.js');
    expect(unsupported.hidden).toBe(true);
    expect(button.addEventListener).toHaveBeenCalledWith('click', expect.any(Function));
    const toggle = button.addEventListener.mock.calls[0][1];
    toggle();
    expect(viewer.requestFullscreen).toHaveBeenCalledOnce();
    doc.fullscreenElement = viewer;
    toggle();
    expect(doc.exitFullscreen).toHaveBeenCalledOnce();
  });
});
