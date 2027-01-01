const { app, BrowserWindow, session } = require('electron');
const path = require('path');
const fs = require('fs');
const http = require('http');
const https = require('https');

app.commandLine.appendSwitch('autoplay-policy', 'no-user-gesture-required');
app.commandLine.appendSwitch('disable-features', 'OutOfBlinkCors');
app.commandLine.appendSwitch('ignore-certificate-errors');

const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.png': 'image/png',
  '.ico': 'image/x-icon',
  '.json': 'application/json'
};

function proxyRequest(targetUrl, res, redirects = 0) {
  if (redirects > 5) {
    res.writeHead(502);
    return res.end('Too many redirects');
  }
  let parsed;
  try { parsed = new URL(targetUrl); } catch (_) {
    res.writeHead(400);
    return res.end('Invalid URL');
  }
  const client = parsed.protocol === 'https:' ? https : http;
  const req = client.get(parsed, {
    headers: {
      'User-Agent': 'VLC/3.0.20 LibVLC/3.0.20',
      'Accept': '*/*'
    },
    rejectUnauthorized: false,
    timeout: 20000
  }, (upRes) => {
    if ([301, 302, 303, 307, 308].includes(upRes.statusCode) && upRes.headers.location) {
      const nextUrl = new URL(upRes.headers.location, parsed).toString();
      upRes.resume();
      return proxyRequest(nextUrl, res, redirects + 1);
    }
    res.writeHead(upRes.statusCode || 200, {
      'Content-Type': upRes.headers['content-type'] || 'application/octet-stream',
      'Access-Control-Allow-Origin': '*'
    });
    upRes.pipe(res);
  });

  // Immediately close upstream socket when channel changes
  res.on('close', () => {
    req.destroy();
  });

  req.on('error', (err) => {
    if (!res.headersSent) res.writeHead(502);
    res.end(err.message);
  });
  req.on('timeout', () => {
    req.destroy();
    if (!res.headersSent) res.writeHead(504);
    res.end('Timeout');
  });
}

function startLocalServer() {
  return new Promise((resolve) => {
    const server = http.createServer((req, res) => {
      const u = new URL(req.url, 'http://127.0.0.1');
      if (u.pathname === '/proxy') {
        const target = u.searchParams.get('url');
        if (!target) { res.writeHead(400); return res.end('Missing url'); }
        return proxyRequest(target, res);
      }
      let rel = decodeURIComponent(u.pathname === '/' ? '/index.html' : u.pathname);
      const filePath = path.join(__dirname, rel);
      if (fs.existsSync(filePath) && fs.statSync(filePath).isFile()) {
        const ext = path.extname(filePath).toLowerCase();
        res.writeHead(200, { 'Content-Type': MIME[ext] || 'application/octet-stream' });
        fs.createReadStream(filePath).pipe(res);
      } else {
        res.writeHead(404);
        res.end('Not found');
      }
    });
    server.listen(0, '127.0.0.1', () => resolve(server.address().port));
  });
}

async function createWindow() {
  const port = await startLocalServer();

  const win = new BrowserWindow({
    width: 1280,
    height: 760,
    minWidth: 960,
    minHeight: 600,
    title: 'Nafea TV',
    backgroundColor: '#071120',
    icon: path.join(__dirname, 'assets', 'icon.png'),
    autoHideMenuBar: true,
    webPreferences: {
      nodeIntegration: false,
      contextIsolation: true,
      webSecurity: false,
      allowRunningInsecureContent: true
    }
  });

  session.defaultSession.webRequest.onBeforeSendHeaders((details, callback) => {
    if (!details.url.startsWith('http://127.0.0.1')) {
      delete details.requestHeaders['Origin'];
      delete details.requestHeaders['Referer'];
      details.requestHeaders['User-Agent'] = 'VLC/3.0.20 LibVLC/3.0.20';
    }
    callback({ cancel: false, requestHeaders: details.requestHeaders });
  });

  // Allow CORS on all redirected stream & CDN servers
  session.defaultSession.webRequest.onHeadersReceived((details, callback) => {
    const headers = { ...details.responseHeaders };
    delete headers['access-control-allow-origin'];
    delete headers['Access-Control-Allow-Origin'];
    headers['Access-Control-Allow-Origin'] = ['*'];
    headers['Access-Control-Allow-Headers'] = ['*'];
    headers['Access-Control-Allow-Methods'] = ['GET, POST, OPTIONS'];
    callback({ responseHeaders: headers });
  });

  win.setMenuBarVisibility(false);
  win.loadURL(`http://127.0.0.1:${port}/index.html`);
}

app.whenReady().then(() => {
  createWindow();
  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) createWindow();
  });
});

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') app.quit();
});
