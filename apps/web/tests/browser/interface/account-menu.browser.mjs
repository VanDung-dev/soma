import { createElement } from 'react';
import { createRoot } from 'react-dom/client';
import { flushSync } from 'react-dom';
import { waitFor } from '../wait.mjs';

export async function checkAccountMenu() {
  const { App } = await import('/src/app.tsx');
  const assert = (ok, message) => { if (!ok) throw Error(message); };
  const tauri = Object.getOwnPropertyDescriptor(window, 'isTauri');
  const internals = Object.getOwnPropertyDescriptor(window, '__TAURI_INTERNALS__');
  const originalTitle = document.title;
  const email = 'learner@example.com';
  const calls = [];
  let signedIn = false;
  let failSignOut = true;
  let finishSignIn;
  // The page's own copy of the app has the same popover id.
  const pageRoot = document.getElementById('root');
  const pageMenu = pageRoot.querySelector('.account-menu');
  pageMenu?.removeAttribute('id');
  const host = document.createElement('div');
  host.style.cssText = 'position: fixed; inset: 0; z-index: 1';
  document.body.append(host);
  const root = createRoot(host);
  try {
    Object.defineProperty(window, 'isTauri', { configurable: true, value: true });
    Object.defineProperty(window, '__TAURI_INTERNALS__', { configurable: true, value: {
      metadata: { currentWindow: { label: 'main' }, currentWebview: { label: 'main' } },
      transformCallback: () => 1,
      invoke: async command => {
        calls.push(command);
        switch (command) {
          case 'load_account': return signedIn
            ? { id: 'learner', email, used_bytes: 0, limit_bytes: 1e6, verification: { status: 'none' } } : null;
          case 'load_logins': return { logins: [
            { occurred_at: '2026-12-31T03:00:00Z', client: 'desktop', device: 'Máy của Lan', ip: '192.0.2.1', current: true },
            { occurred_at: '2026-12-30T03:00:00Z', client: 'web', device: 'Mozilla/5.0 (Windows NT 10.0) Firefox/140.0', ip: '192.0.2.2', current: false },
          ] };
          case 'sign_in': return new Promise((resolve, reject) => { finishSignIn = { resolve, reject }; });
          case 'cancel_sign_in': finishSignIn.reject('cancelled'); return;
          case 'sign_out':
            if (failSignOut) throw Error('offline');
            signedIn = false;
            return;
          default: throw Error(`Unexpected command ${command}`);
        }
      },
    } });
    flushSync(() => root.render(createElement(App)));
    const menu = host.querySelector('.account-menu');
    const trigger = host.querySelector('.module-settings');
    const item = name => [...menu.querySelectorAll('a, button')].find(element => element.firstChild.textContent === name);
    const open = () => { if (!menu.matches(':popover-open')) trigger.click(); };

    assert(!calls.includes('load_account'), 'Read the account only when it is shown');
    open();
    await waitFor(() => item('Đăng nhập bằng Google'), 'Offer sign-in when signed out');
    assert(item('Cài đặt') && !item('Tài khoản') && !item('Đăng xuất'), 'Offer Settings without account actions when signed out');
    const bounds = menu.getBoundingClientRect(), anchor = trigger.getBoundingClientRect();
    assert(bounds.top >= anchor.bottom && bounds.right <= innerWidth && Math.abs(bounds.right - anchor.right) < 1, 'Open below the button, aligned to its edge');

    item('Đăng nhập bằng Google').click();
    await waitFor(() => item('Hủy'), 'Show the pending sign-in');
    item('Cài đặt').click();
    await waitFor(() => host.querySelector('.settings-page'), 'Open Settings from the menu');
    assert(!menu.matches(':popover-open') && !calls.includes('cancel_sign_in'), 'Close the menu and keep the pending sign-in');
    open();
    item('Hủy').click();
    await waitFor(() => item('Đăng nhập bằng Google'), 'Return to sign-in after cancelling');
    assert(!menu.querySelector('[role="alert"]'), 'Treat cancelling as a choice, not an error');

    item('Đăng nhập bằng Google').click();
    await waitFor(() => item('Hủy'), 'Start another sign-in');
    signedIn = true;
    finishSignIn.resolve();
    await waitFor(() => item('Đăng xuất'), 'Show the signed-in account');
    assert(menu.querySelector('[role="status"]').textContent === email, 'Show the account email');
    item('Tài khoản').click();
    const page = await waitFor(() => host.querySelector('.settings-page .settings-value')?.closest('.settings-page'), 'Open the Account section');
    assert(page.textContent.includes(email), 'Share the account with Settings');
    const logins = await waitFor(() => page.querySelector('.login-history')?.children, 'Show the sign-in history');
    assert(logins.length === 2 && logins[0].textContent.startsWith('Máy của LanPhiên này') && logins[0].textContent.includes('192.0.2.1')
      && logins[1].textContent.startsWith('Firefox · Windows') && !logins[1].textContent.includes('Phiên này'), 'Name each device and mark this session');

    open();
    item('Đăng xuất').click();
    await waitFor(() => menu.querySelector('[role="alert"]'), 'Report a failed sign-out');
    assert(item('Đăng xuất'), 'Stay signed in when sign-out fails');
    failSignOut = false;
    item('Đăng xuất').click();
    await waitFor(() => item('Đăng nhập bằng Google') && !page.textContent.includes(email), 'Sign out in the menu and Settings together');
    host.querySelector('.settings-close').click();
    await waitFor(() => host.querySelector('.home-page'), 'Return to the previous page');
    assert(!menu.matches(':popover-open') && document.activeElement === trigger, 'Close the menu and return focus to its button');
    return { signIn: true, cancel: true, signOut: true, sharedState: true, history: true };
  } finally {
    flushSync(() => root.unmount());
    host.remove();
    if (pageMenu) pageMenu.id = 'account-menu';
    if (tauri) Object.defineProperty(window, 'isTauri', tauri); else delete window.isTauri;
    if (internals) Object.defineProperty(window, '__TAURI_INTERNALS__', internals); else delete window.__TAURI_INTERNALS__;
    document.title = originalTitle;
  }
}
