// Adds the Windows app's own buttons to the editor's top bar
const { ipcRenderer: ipc } = require('electron');
let up; const show = () => { if (up) { up.hidden = false; up.onclick = () => { up.disabled = true; ipc.send('apply'); }; } };
ipc.on('update', show);
addEventListener('DOMContentLoaded', async () => {
  const bar = document.querySelector('header'), s = await ipc.invoke('state'); up = document.getElementById('update'); if (!bar || !s) return;
  const add = (text, title, msg) => { const b = document.createElement('button'); b.textContent = text; b.title = title; b.onclick = () => ipc.send(msg); bar.insertBefore(b, up || null); };
  if (innerWidth > 700) { add('Saved photos', 'Open the folder with your saved photos', 'folder'); if (s.claude) add('Ask Claude', 'Ask for a change to this app in your Claude project', 'claude'); }
  if (s.ready) show();
});
