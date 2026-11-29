// 브라우저 테스트(e2e·ui·flow)가 함께 쓰는 Chromium 찾기.
// playwright-core는 저장소의 package.json으로 받는다(npm install). 브라우저는 다음 순서로 찾는다:
//   CHROME=<실행 파일>  →  playwright-core가 기대하는 Chrome for Testing  →  받아 둔 것 중 가장 새 것
// 받아 둔 게 없으면: npx playwright-core install chromium
const fs = require('fs');
const os = require('os');
const path = require('path');
const { chromium } = require('playwright-core');

const CACHE = process.env.PLAYWRIGHT_BROWSERS_PATH ||
  path.join(os.homedir(), process.platform === 'darwin' ? 'Library/Caches/ms-playwright' : '.cache/ms-playwright');
const INSIDE = [
  'chrome-mac-arm64/Google Chrome for Testing.app/Contents/MacOS/Google Chrome for Testing',
  'chrome-mac/Google Chrome for Testing.app/Contents/MacOS/Google Chrome for Testing',
  'chrome-linux64/chrome', 'chrome-linux/chrome', 'chrome-win/chrome.exe', 'chrome-win64/chrome.exe',
];

function find() {
  if (process.env.CHROME) return process.env.CHROME;
  const want = chromium.executablePath();
  if (fs.existsSync(want)) return want;
  const dirs = fs.existsSync(CACHE) ? fs.readdirSync(CACHE).filter((d) => /^chromium-\d+$/.test(d)) : [];
  for (const d of dirs.sort((a, b) => b.split('-')[1] - a.split('-')[1])) {
    const exe = INSIDE.map((p) => path.join(CACHE, d, p)).find((p) => fs.existsSync(p));
    if (exe) return exe;
  }
  throw new Error('테스트용 Chromium이 없어요. npx playwright-core install chromium 으로 받거나 CHROME=<실행 파일>을 주세요.');
}

module.exports = { chromium, CHROME: find() };
