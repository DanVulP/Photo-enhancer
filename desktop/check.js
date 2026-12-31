// Starts the installed app and tries the main things: node check.js "<path to exe>"
const { chromium } = require('playwright-core'), { spawn } = require('child_process'), fs = require('fs'), path = require('path');
const say = m => console.log(`::notice::${m}`);
(async () => {
  const data = path.join(process.env.RUNNER_TEMP, 'data'), exe = process.argv[2], pics = path.join(process.env.USERPROFILE, 'Pictures', 'Photo darkroom');
  const p = spawn(exe, ['--remote-debugging-port=9333'], { env: { ...process.env, DARKROOM_DATA: data }, stdio: 'inherit' }); let b;
  for (let i = 0; i < 40 && !b; i++) { await new Promise(r => setTimeout(r, 1000)); b = await chromium.connectOverCDP('http://127.0.0.1:9333').catch(() => null); }
  const w = b.contexts()[0].pages()[0]; await w.waitForFunction(() => self.__dark, null, { timeout: 30000 });
  say('started ' + JSON.stringify(await w.evaluate(() => [location.href, crossOriginIsolated, [...document.querySelectorAll('header button:not([hidden])')].map(x => x.textContent || x.id)])));
  await w.evaluate(async () => { const r = await (await fetch('sample.jpg')).blob(); await self.__dark.openFiles([new File([r], 'test.jpg', { type: 'image/jpeg' })]); }); await w.waitForTimeout(3000);
  await w.evaluate(() => document.getElementById('find').click()); await w.waitForTimeout(1500); await w.waitForFunction(() => document.getElementById('busy').hidden, null, { timeout: 120000 });
  say('people: ' + await w.$eval('#toast', e => e.textContent));
  await (await b.newBrowserCDPSession()).send('Browser.setDownloadBehavior', { behavior: 'default' }); // Playwright otherwise takes downloads for itself
  await w.click('button:text-is("Export")'); await w.click('#save');
  for (let i = 0; i < 20 && !(fs.existsSync(pics) && fs.readdirSync(pics).some(f => f.endsWith('.jpg'))); i++) await w.waitForTimeout(1000);
  if (!fs.readdirSync(pics).some(f => f.endsWith('.jpg'))) throw new Error('The photo was not saved. Message: ' + await w.$eval('#toast', e => e.textContent));
  say('saved: ' + fs.readdirSync(pics).map(f => f + ' ' + fs.statSync(path.join(pics, f)).size).join(', '));
  if (process.argv[3]) { await w.waitForSelector('#update:not([hidden])', { timeout: 90000 }); await Promise.all([w.waitForEvent('load'), w.click('#update')]); await w.waitForFunction(() => self.__dark); say('updated from GitHub, masks file: ' + await w.evaluate(() => fetch('js/masks.js').then(r => r.status))); }
  await b.close().catch(() => {}); p.kill(); process.exit(0);
})().catch(e => { console.log('::error::' + String(e).replace(/\n/g, ' ').slice(0, 600)); process.exit(1); });
