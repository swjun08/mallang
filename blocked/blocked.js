const url = decodeURIComponent(location.hash.slice(1));
try { document.getElementById('url').textContent = new URL(url).hostname; } catch { document.getElementById('url').hidden = true; }
document.getElementById('back').onclick = () => (history.length > 1 ? history.back() : location.replace('chrome://newtab'));
