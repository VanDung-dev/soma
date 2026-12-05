import { createElement } from 'react';
import { createRoot } from 'react-dom/client';
import { flushSync } from 'react-dom';

export async function checkDesktopUpdates() {
  const { App } = await import('/src/app.tsx');
  const host = document.createElement('div');
  document.body.append(host);
  const tauri = Object.getOwnPropertyDescriptor(window, 'isTauri');
  const internals = Object.getOwnPropertyDescriptor(window, '__TAURI_INTERNALS__');
  const originalTitle = document.title;
  const originalUrl = location.href;
  const originalHistory = history.state;
  const calls = [];
  let root;
  let includePrerelease = false;
  let checkOnStartup = true;
  let supported = true;
  let rejectCheck = false;
  let pauseCheck = false;
  let checkComplete;
  let downloadComplete;
  const assert = (condition, message) => { if (!condition) throw Error(message); };
  const find = selector => host.querySelector(selector);
  const button = name => [...host.querySelectorAll('button')].find(element => element.textContent === name);
  const checkButton = () => button('Kiểm tra');
  const canCheck = () => checkButton()?.getAttribute('aria-disabled') === 'false';
  const checkDialog = () => find('dialog[open]');
  const dialogShows = message => checkDialog()?.textContent.includes(message);
  async function closeCheckDialog() {
    button('Đóng').click();
    await until(() => !checkDialog() && document.activeElement === checkButton(), 'Restore focus to the check button without scrolling');
  }
  const updateLink = () => find('.module-header a[href="/settings#updates"]');
  const channelOptions = () => find('[aria-labelledby="settings-update-channel-label"]');
  const channelButton = value => channelOptions()?.querySelector(`button[data-value="${value}"]`);
  const selectedChannel = () => channelOptions()?.querySelector('button[aria-pressed="true"]')?.dataset.value;
  const preferences = () => ({ includePrerelease, checkOnStartup });
  const startupChecks = () => calls.filter(([name, args]) => name === 'check_for_update' && args.onStartup);
  async function until(check, message) {
    for (let i = 0; i < 120; i++) {
      if (check()) return;
      await new Promise(requestAnimationFrame);
    }
    throw Error(message);
  }
  function launch(desktop) {
    if (root) flushSync(() => root.unmount());
    history.replaceState(originalHistory, '', '/home');
    Object.defineProperty(window, 'isTauri', { configurable: true, value: desktop });
    root = createRoot(host);
    flushSync(() => root.render(createElement(App)));
  }
  async function openUpdates() {
    find('.module-settings').click();
    await until(() => find('.settings-navigation a[href="/settings#updates"]'), 'Show the desktop updates section');
    find('.settings-navigation a[href="/settings#updates"]').click();
    await until(canCheck, 'Show the manual update control');
  }

  try {
    launch(false);
    const workspace = find('.module-content > .model-space');
    const home = find('.home-page');
    find('.module-settings').click();
    await until(() => find('.settings-navigation'), 'Open browser settings');
    assert(find('.module-content > main.settings-page') && !workspace.isConnected && !home.isConnected,
      'Show Settings as the only mounted page');
    assert(!find('a[href="/settings#updates"]'), 'Hide desktop updates in the browser');
    find('.module-settings').click();
    await until(() => !find('.settings-page') && find('.home-page'), 'Return to the previous page');
    assert(find('.home-page') !== home, 'Mount Home again when leaving Settings');

    Object.defineProperty(window, '__TAURI_INTERNALS__', { configurable: true, value: {
      metadata: { currentWindow: { label: 'main' }, currentWebview: { label: 'main' } },
      transformCallback: () => 1,
      invoke: async (command, args) => {
        calls.push([command, args]);
        switch (command) {
          case 'listen_for_app_exit':
          case 'plugin:webview|set_webview_zoom': return;
          case 'get_update_settings': return { currentVersion: '0.1.0', supported, ...preferences() };
          case 'set_update_preferences':
            includePrerelease = args.includePrerelease ?? includePrerelease;
            checkOnStartup = args.checkOnStartup ?? checkOnStartup;
            return preferences();
          case 'check_for_update':
            if (args.onStartup && !checkOnStartup) return null;
            if (pauseCheck) await new Promise(resolve => { checkComplete = resolve; });
            if (rejectCheck) throw Error('offline');
            if (includePrerelease) return { status: 'available', version: '0.2.0-dev.1', notes: 'Release notes' };
            return args.onStartup ? { status: 'available', version: '0.1.1', notes: null } : { status: 'noRelease' };
          case 'download_update': return new Promise(resolve => { downloadComplete = resolve; });
          case 'install_update': return;
          default: throw Error(`Unexpected command ${command}`);
        }
      },
    } });
    launch(true);
    await until(() => updateLink(), 'Show the update notice when a startup check finds a release');
    assert(startupChecks().length === 1, 'Check once when the app opens');
    updateLink().click();
    await until(() => canCheck() && button('Tải và cài đặt'), 'Open Updates with the startup update ready to install');
    assert(!find('.module-content > .model-space'), 'Render only Settings in the desktop window');
    assert(startupChecks().length === 1, 'Opening Updates must not start another automatic check');
    const automatic = find('#settings-update-on-startup');
    assert([...channelOptions().querySelectorAll('button')].map(option => option.textContent).join('|') === 'Ổn định|Thử nghiệm'
      && selectedChannel() === 'stable', 'Show the two short channel labels with Stable selected');
    assert(!channelOptions().querySelector('svg'), 'Show text-only channel choices');
    assert(automatic.checked && automatic.matches('.settings-switch-control > .settings-switch')
      && automatic.nextElementSibling?.matches('.camera-mode-switch'), 'Use the shared switch with startup checks enabled');

    const scrollArea = find('.settings-scroll');
    const checkRow = checkButton().closest('.settings-row');
    assert(checkRow.firstElementChild.textContent === 'Kiểm tra bản cập nhật'
      && checkRow.lastElementChild.contains(checkButton()), 'Keep the check label and the action in separate columns');
    const checkRowTop = checkRow.getBoundingClientRect().top;
    const scrollTop = scrollArea.scrollTop;
    const settingsUrl = location.href;
    const stableLayout = () => find('.settings-scroll') === scrollArea && location.href === settingsUrl
      && scrollArea.scrollTop === scrollTop && checkButton().closest('.settings-row').getBoundingClientRect().top === checkRowTop;
    pauseCheck = true;
    checkButton().focus({ preventScroll: true });
    checkButton().click();
    await until(() => checkComplete && dialogShows('Đang kiểm tra cập nhật'), 'Show checking progress in the popup');
    assert(stableLayout(), 'Keep Settings in place during the request');
    pauseCheck = false;
    checkComplete();
    await until(() => dialogShows('Bạn đang dùng bản mới nhất.'), 'Show the latest-version message when there is no stable release to offer');
    await closeCheckDialog();
    assert(stableLayout(), 'Keep Settings in place after dismissing the result');
    assert(!host.textContent.includes('Bạn đang dùng bản mới nhất.'), 'Keep the result out of the Settings page');
    rejectCheck = true;
    checkButton().click();
    await until(() => dialogShows('Không kiểm tra được bản cập nhật'), 'Show a manual offline error in the popup');
    await closeCheckDialog();
    rejectCheck = false;
    channelButton('preview').click();
    await until(() => includePrerelease && selectedChannel() === 'preview' && canCheck(), 'Persist the selected preview channel');
    assert(channelButton('stable').getAttribute('aria-pressed') === 'false', 'Keep the channels mutually exclusive');
    checkButton().click();
    await until(() => dialogShows('0.2.0-dev.1') && dialogShows('Release notes'), 'Show the available preview and release notes in the popup');
    await closeCheckDialog();
    automatic.click();
    await until(() => !checkOnStartup && !automatic.checked && canCheck(), 'Save the disabled startup preference');

    const install = 'Tải và cài đặt';
    button(install).click();
    await until(() => downloadComplete, 'Start downloading the selected update');
    find('.module-settings').click();
    await until(() => updateLink(), 'Leave Updates before the download finishes');
    downloadComplete();
    downloadComplete = undefined;
    updateLink().click();
    await until(() => button(install) && !button(install).disabled, 'Return to the selected update');
    assert(!calls.some(([name]) => name === 'install_update'), 'Leaving Updates during a download must not install');
    button(install).click();
    await until(() => downloadComplete, 'Download before installing');
    downloadComplete();
    await until(() => calls.some(([name, args]) => name === 'install_update' && args.version === '0.2.0-dev.1'), 'Install the selected update');

    supported = false;
    launch(true);
    await openUpdates();
    assert(startupChecks().length === 1, 'Relaunch with startup checks disabled');
    assert(!find('#settings-update-on-startup').checked && selectedChannel() === 'preview', 'Restore both saved preferences');
    checkButton().click();
    await until(() => dialogShows('0.2.0-dev.1'), 'Allow manual version checks in development');
    assert(!button(install), 'Hide installation on an unsigned build');
    await closeCheckDialog();
    find('#settings-update-on-startup').click();
    await until(() => checkOnStartup && canCheck(), 'Re-enable startup checks');
    assert(startupChecks().length === 1, 'Enabling the preference takes effect on the next launch');
    launch(true);
    await until(() => updateLink(), 'Check again after relaunching with startup checks enabled');
    assert(startupChecks().length === 2, 'Check only once on the re-enabled launch');
    return { desktopOnly: true, startupOptOut: true, releaseChannels: true, devChecks: true, offline: true, installGuard: true };
  } finally {
    if (root) flushSync(() => root.unmount());
    host.remove();
    history.replaceState(originalHistory, '', originalUrl);
    document.title = originalTitle;
    if (tauri) Object.defineProperty(window, 'isTauri', tauri); else delete window.isTauri;
    if (internals) Object.defineProperty(window, '__TAURI_INTERNALS__', internals); else delete window.__TAURI_INTERNALS__;
  }
}
