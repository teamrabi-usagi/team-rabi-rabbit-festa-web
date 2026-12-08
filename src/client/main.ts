/**
 * 入口。URLの設定を読んで開始画面かゲーム画面を出す。?gallery=1 ならカード一覧。
 * ?online=1（入口）・?room=合言葉（招待URL）ならオンライン対戦。
 */

import { startGameApp } from './app.js';
import { startOnlineApp } from './online/onlineApp.js';
import { renderGallery } from './ui/gallery.js';
import { renderStartScreen } from './ui/startScreen.js';
import { settingsFromQuery, settingsToQuery, type AppSettings } from './ui/settings.js';

const appRoot = document.getElementById('app');
if (appRoot === null) {
  throw new Error('main.ts: #app not found');
}
const app: HTMLElement = appRoot;

function showStart(settings: AppSettings): void {
  renderStartScreen(app, settings, (s) => {
    history.replaceState(null, '', `?${settingsToQuery(s)}`);
    play(s);
  });
}

function play(settings: AppSettings): void {
  startGameApp(app, settings, () => showStart(settingsFromQuery(location.search)));
}

const initial = settingsFromQuery(location.search);
const params = new URLSearchParams(location.search);
if (params.get('online') === '1' || params.has('room')) {
  startOnlineApp(app, params.get('room') ?? '');
} else if (params.get('gallery') === '1') {
  renderGallery(app, initial.rules);
} else if (initial.autostart) {
  play(initial);
} else {
  showStart(initial);
}
