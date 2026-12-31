import { createElement } from 'react';
import { createRoot } from 'react-dom/client';
import { flushSync } from 'react-dom';

function luminance(color) {
  const [red, green, blue] = color.match(/\d+/g).map(channel => {
    const value = Number(channel) / 255;
    return value <= 0.04045 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4;
  });
  return red * 0.2126 + green * 0.7152 + blue * 0.0722;
}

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
  let rejectDownload = false;
  let rejectInstall = false;
  let stableResult = { status: 'noRelease' };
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
  const checkSymbol = () => checkDialog()?.querySelector('.hand-camera-error-symbol');
  async function closeCheckDialog(action = 'Đóng') {
    button(action).click();
    await until(() => !checkDialog() && document.activeElement === checkButton(), 'Restore focus to the check button without scrolling');
  }
  const updateLink = () => find('.module-header a[href="/settings#updates"]');
  const channelOptions = () => find('[aria-labelledby="settings-update-channel-label"]');
  const channelButton = value => channelOptions()?.querySelector(`button[data-value="${value}"]`);
  const selectedChannel = () => channelOptions()?.querySelector('button[aria-pressed="true"]')?.dataset.value;
  const preferences = () => ({ includePrerelease, checkOnStartup });
  const startupChecks = () => calls.filter(([name, args]) => name === 'check_for_update' && args.onStartup);
  const installCalls = () => calls.filter(([name]) => name === 'install_update');
  const cancelCalls = () => calls.filter(([name]) => name === 'cancel_update');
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
    find('.account-menu a[href="/settings"]').click();
    await until(() => find('.settings-navigation a[href="/settings#updates"]'), 'Show the desktop updates section');
    find('.settings-navigation a[href="/settings#updates"]').click();
    await until(canCheck, 'Show the manual update control');
  }

  try {
    launch(false);
    const workspace = find('.module-content > .model-space');
    const home = find('.home-page');
    find('.account-menu a[href="/settings"]').click();
    await until(() => find('.settings-navigation'), 'Open browser settings');
    assert(find('.module-content > main.settings-page') && !workspace.isConnected && !home.isConnected,
      'Show Settings as the only mounted page');
    assert(!find('a[href="/settings#updates"]'), 'Hide desktop updates in the browser');
    find('.settings-close').click();
    await until(() => !find('.settings-page') && find('.home-page'), 'Return to the previous page');
    assert(find('.home-page') !== home, 'Mount Home again when leaving Settings');

    Object.defineProperty(window, '__TAURI_INTERNALS__', { configurable: true, value: {
      metadata: { currentWindow: { label: 'main' }, currentWebview: { label: 'main' } },
      transformCallback: () => 1,
      invoke: async (command, args) => {
        calls.push([command, args]);
        switch (command) {
          case 'listen_for_app_exit':
          case 'listen_for_study_files':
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
            return args.onStartup ? { status: 'available', version: '0.1.1', notes: null } : stableResult;
          case 'download_update':
            if (rejectDownload) throw Error('offline during download');
            args.onProgress.onmessage(37);
            return new Promise(resolve => { downloadComplete = resolve; });
          case 'cancel_update':
            downloadComplete?.(false);
            return;
          case 'install_update':
            if (rejectInstall) throw Error('install failed');
            return new Promise(() => {});
          default: throw Error(`Unexpected command ${command}`);
        }
      },
    } });
    launch(true);
    await until(() => updateLink(), 'Show the update notice when a startup check finds a release');
    assert(startupChecks().length === 1, 'Check once when the app opens');
    updateLink().click();
    await until(() => canCheck() && button('Cập nhật ngay'), 'Offer the startup update when opening Updates');
    await closeCheckDialog('Để sau');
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
    const progressDialog = checkDialog();
    const spinner = checkSymbol()?.querySelector('.alert-card-spinner');
    assert(spinner && !checkSymbol().querySelector('svg') && progressDialog.querySelector('[role="status"]'),
      'Show a neutral progress indicator while checking, without a warning');
    const reducedMotion = matchMedia('(prefers-reduced-motion: reduce)').matches;
    assert((getComputedStyle(spinner).animationName === 'none') === reducedMotion, 'Respect reduced motion while checking');
    assert(stableLayout(), 'Keep Settings in place during the request');
    pauseCheck = false;
    checkComplete();
    await until(() => dialogShows('Bạn đang dùng bản mới nhất.'), 'Show the latest-version message when there is no stable release to offer');
    assert(checkDialog() === progressDialog && checkSymbol()?.dataset.variant === 'success'
      && checkSymbol().querySelector('svg circle') && checkDialog().querySelector('[role="status"]'),
      'Replace the spinner with a circular check in the same dialog');
    const symbolStyle = getComputedStyle(checkSymbol());
    const symbolLuminance = luminance(symbolStyle.color);
    const backgroundLuminance = luminance(symbolStyle.backgroundColor);
    const contrast = (Math.max(symbolLuminance, backgroundLuminance) + 0.05) / (Math.min(symbolLuminance, backgroundLuminance) + 0.05);
    assert(contrast >= 4.5, 'Keep the success icon distinct from its background');
    await closeCheckDialog();
    assert(stableLayout(), 'Keep Settings in place after dismissing the result');
    assert(!host.textContent.includes('Bạn đang dùng bản mới nhất.'), 'Keep the result out of the Settings page');
    stableResult = { status: 'current' };
    checkButton().click();
    await until(() => dialogShows('Bạn đang dùng bản mới nhất.') && checkSymbol()?.dataset.variant === 'success',
      'Show success when the installed version matches the published version');
    await closeCheckDialog();
    stableResult = { status: 'ahead', version: '0.0.9' };
    checkButton().click();
    await until(() => dialogShows('mới hơn bản 0.0.9'), 'Explain when the installed version is ahead of the selected channel');
    assert(!button('Cập nhật ngay'), 'Never offer a downgrade');
    await closeCheckDialog();
    rejectCheck = true;
    checkButton().click();
    await until(() => dialogShows('Không kiểm tra được bản cập nhật'), 'Show a manual offline error in the popup');
    assert(checkSymbol()?.dataset.variant === 'alert' && checkDialog().querySelector('[role="alert"]'),
      'Render failed checks as warnings');
    await closeCheckDialog();
    rejectCheck = false;
    channelButton('preview').click();
    await until(() => includePrerelease && selectedChannel() === 'preview' && canCheck(), 'Persist the selected preview channel');
    assert(channelButton('stable').getAttribute('aria-pressed') === 'false', 'Keep the channels mutually exclusive');
    checkButton().click();
    await until(() => dialogShows('0.2.0-dev.1') && dialogShows('Release notes'), 'Show the available preview and release notes in the popup');
    await closeCheckDialog('Để sau');
    automatic.click();
    await until(() => !checkOnStartup && !automatic.checked && canCheck(), 'Save the disabled startup preference');

    const install = 'Cập nhật ngay';
    const restart = 'Cập nhật và khởi động lại';
    const installError = 'Không tải hoặc cài đặt được bản cập nhật';
    const bar = () => checkDialog()?.querySelector('progress');
    const finishDownload = () => { downloadComplete(true); downloadComplete = undefined; };
    async function startDownload(action = install) {
      button(action).click();
      await until(() => downloadComplete && bar()?.value === 37 && dialogShows('37%'), 'Show download progress in the dialog');
      assert(button('Hủy') === document.activeElement && !button(restart), 'Offer only Cancel while downloading');
    }
    checkButton().click();
    await until(() => button(install), 'Offer the available preview');
    rejectDownload = true;
    button(install).click();
    await until(() => dialogShows(installError) && button('Thử lại'), 'Allow retry after a failed download');
    rejectDownload = false;
    await startDownload('Thử lại');
    await closeCheckDialog('Hủy');
    assert(cancelCalls().length === 1, 'Cancel stops the running download');
    downloadComplete = undefined;
    checkButton().click();
    await until(() => button(install), 'Offer the update again after cancelling');
    await startDownload();
    finishDownload();
    await until(() => button(restart) && bar().value === 100 && checkSymbol().dataset.variant === 'success', 'Wait for confirmation after the download');
    assert(installCalls().length === 0, 'Never install without confirmation');
    await closeCheckDialog('Hủy');
    assert(cancelCalls().length === 2 && installCalls().length === 0, 'Cancel discards a finished download');
    checkButton().click();
    await until(() => button(install), 'Offer the update after discarding it');
    await startDownload();
    find('.settings-close').click();
    await until(() => updateLink() && cancelCalls().length === 3, 'Leaving Updates cancels the download');
    downloadComplete = undefined;
    updateLink().click();
    await until(() => button(install), 'Return to the selected update');
    await startDownload();
    finishDownload();
    await until(() => button(restart), 'Finish the download');
    rejectInstall = true;
    button(restart).click();
    await until(() => dialogShows(installError) && button('Thử lại'), 'Allow retry after a failed installation');
    rejectInstall = false;
    await startDownload('Thử lại');
    finishDownload();
    await until(() => button(restart), 'Finish the download after retry');
    button(restart).click();
    await until(() => installCalls().length === 2 && dialogShows('Đang cài đặt'), 'Install after confirmation');
    assert(!button('Hủy') && !button(restart), 'Installation cannot be cancelled');
    assert(installCalls().every(([, args]) => args.version === '0.2.0-dev.1'), 'Install only the selected version');

    supported = false;
    launch(true);
    await openUpdates();
    assert(startupChecks().length === 1, 'Relaunch with startup checks disabled');
    assert(!find('#settings-update-on-startup').checked && selectedChannel() === 'preview', 'Restore both saved preferences');
    checkButton().click();
    await until(() => dialogShows('0.2.0-dev.1'), 'Allow manual version checks in development');
    assert(!button(install), 'Hide installation on an unsigned build');
    await closeCheckDialog('Để sau');
    find('#settings-update-on-startup').click();
    await until(() => checkOnStartup && canCheck(), 'Re-enable startup checks');
    assert(startupChecks().length === 1, 'Enabling the preference takes effect on the next launch');
    launch(true);
    await until(() => updateLink(), 'Check again after relaunching with startup checks enabled');
    assert(startupChecks().length === 2, 'Check only once on the re-enabled launch');
    return { desktopOnly: true, startupOptOut: true, releaseChannels: true, devChecks: true, offline: true,
      checkStates: true, installGuard: true, installRetry: true, theme: document.documentElement.dataset.theme, contrast, reducedMotion };
  } finally {
    if (root) flushSync(() => root.unmount());
    host.remove();
    history.replaceState(originalHistory, '', originalUrl);
    document.title = originalTitle;
    if (tauri) Object.defineProperty(window, 'isTauri', tauri); else delete window.isTauri;
    if (internals) Object.defineProperty(window, '__TAURI_INTERNALS__', internals); else delete window.__TAURI_INTERNALS__;
  }
}
