const { app, BrowserWindow, shell, nativeTheme, net } = require('electron')
const { spawn } = require('child_process')
const path = require('path')
const { sanitizeApiLog, isSafeExternalUrl, waitForApi, parseVersion, isNewerVersion } = require('./lib/main-helpers')

let mainWindow = null
let apiProcess = null
const API_PORT = 3000

// ── Start the NetEase API server ─────────────────────────────────────
function startApiServer() {
  // Dev: node_modules next to main.js.
  // Packaged: a standalone production install (predist stages api-staging/node_modules,
  // extraResources ships it as Resources/api-runtime/node_modules). The package must sit
  // inside a real node_modules dir so its own deps (axios, express…) resolve by walk-up.
  const apiEntry = app.isPackaged
    ? path.join(process.resourcesPath, 'api-runtime', 'node_modules', 'NeteaseCloudMusicApi', 'app.js')
    : path.join(__dirname, 'node_modules', 'NeteaseCloudMusicApi', 'app.js')

  apiProcess = spawn(process.execPath, [apiEntry], {
    env: {
      ...process.env,
      PORT: String(API_PORT),
      HOST: '127.0.0.1',
      ELECTRON_RUN_AS_NODE: '1',
    },
    stdio: 'pipe',
  })

  apiProcess.stdout?.on('data', d => {
    const msg = sanitizeApiLog(d).trim()
    if (msg) console.log('[API]', msg)
  })
  apiProcess.stderr?.on('data', d => {
    const msg = sanitizeApiLog(d).trim()
    if (msg) console.error('[API ERR]', msg)
  })
  apiProcess.on('error', err => console.error('[API spawn error]', err))
}

// ── Create the main window (fixed proportions — per user request, do not
// switch to work-area-percentage sizing or persisted bounds) ─────────────
function createWindow() {
  nativeTheme.themeSource = 'dark'

  mainWindow = new BrowserWindow({
    width: 1100,
    height: 700,
    minWidth: 1100,
    minHeight: 700,
    backgroundColor: '#050510',
    // macOS: traffic lights inside the window, native blur behind it.
    // Windows/Linux: the normal window frame, with the menu bar hidden.
    ...(process.platform === 'darwin'
      ? { titleBarStyle: 'hiddenInset', vibrancy: 'under-window', visualEffectState: 'active' }
      : { autoHideMenuBar: true }),
    webPreferences: {
      nodeIntegration: false,
      contextIsolation: true,
      webSecurity: true,
    },
  })

  mainWindow.loadFile(path.join(__dirname, 'app', 'index.html'))

  // Open external web links in the system browser, not in Electron.
  // Non-web schemes are dropped rather than handed to the OS.
  mainWindow.webContents.setWindowOpenHandler(({ url }) => {
    if (isSafeExternalUrl(url)) shell.openExternal(url)
    return { action: 'deny' }
  })

  mainWindow.on('closed', () => { mainWindow = null })
  mainWindow.webContents.once('did-finish-load', () => { checkForUpdate() })
}

// ── "A newer version is available" notice ────────────────────────────
// Packaged builds ask GitHub once per start for the latest release tag and,
// if it is newer, show a small notice that links to the download page.
// Nothing is downloaded or installed; any failure is silent.
const RELEASES_API = 'https://api.github.com/repos/alexwang-engineering/music-planet/releases/latest'
const RELEASES_PAGE = 'https://github.com/alexwang-engineering/music-planet/releases/latest'
async function checkForUpdate() {
  if (!app.isPackaged && !process.env.NEBULA_UPDATE_CHECK) return
  try {
    const ctl = new AbortController()
    const timer = setTimeout(() => ctl.abort(), 6000)
    const res = await net.fetch(RELEASES_API, { signal: ctl.signal, headers: { Accept: 'application/vnd.github+json' } })
    clearTimeout(timer)
    if (!res.ok) return
    const tag = (await res.json()).tag_name
    const v = parseVersion(tag)                      // digits only, so safe to pass to the page
    if (!v || !isNewerVersion(tag, app.getVersion())) return
    const info = JSON.stringify({ version: v.join('.'), url: RELEASES_PAGE })
    mainWindow?.webContents.executeJavaScript(`window.__nebulaUpdate && window.__nebulaUpdate(${info})`).catch(() => {})
  } catch { /* offline, rate-limited, blocked: say nothing */ }
}

// ── App lifecycle ────────────────────────────────────────────────────
app.whenReady().then(async () => {
  startApiServer()

  try {
    await waitForApi({ port: API_PORT })
    console.log(`[App] API ready on :${API_PORT}`)
  } catch (e) {
    // Not fatal — app shows "start API" message itself
    console.warn('[App] API did not respond in time; opening anyway')
  }

  createWindow()

  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) createWindow()
  })
})

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') app.quit()
})

app.on('will-quit', () => {
  if (apiProcess) {
    apiProcess.kill('SIGTERM')
    apiProcess = null
  }
})
