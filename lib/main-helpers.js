// Pure helpers used by main.js, kept free of Electron imports so they can be
// unit-tested with plain Node (see test/main-helpers.test.js).
const http = require('http')

// Redacts the NetEase login cookie from API server log lines before they are
// printed, so session tokens never reach the terminal or crash logs.
function sanitizeApiLog(chunk) {
  return chunk
    .toString()
    .split(/\r?\n/)
    .map(line => line.replace(/([?&]cookie=).*/i, '$1[redacted]'))
    .filter(Boolean)
    .join('\n')
}

// Only web links may leave the app. Anything else (file:, javascript:,
// custom schemes) could launch local programs through shell.openExternal.
function isSafeExternalUrl(url) {
  try {
    const { protocol } = new URL(url)
    return protocol === 'https:' || protocol === 'http:'
  } catch {
    return false
  }
}

// Polls the local API until it answers any HTTP response, or gives up.
function waitForApi({ port, retries = 40, delay = 400 }) {
  return new Promise((resolve, reject) => {
    const attempt = () => {
      http.get(`http://127.0.0.1:${port}/search?keywords=test&limit=1`, res => {
        res.resume()
        resolve()
      }).on('error', () => {
        if (retries-- <= 0) return reject(new Error('API did not start'))
        setTimeout(attempt, delay)
      })
    }
    attempt()
  })
}

// Release tag ("v1.2.0" or "1.2.0") → [1, 2, 0], or null if it is not a plain version.
function parseVersion(tag) {
  const m = /^v?(\d{1,4})\.(\d{1,4})\.(\d{1,4})$/.exec(String(tag || '').trim())
  return m ? [Number(m[1]), Number(m[2]), Number(m[3])] : null
}

// True only when `latest` is a well-formed version strictly newer than `current`.
function isNewerVersion(latest, current) {
  const a = parseVersion(latest), b = parseVersion(current)
  if (!a || !b) return false
  for (let i = 0; i < 3; i++) { if (a[i] !== b[i]) return a[i] > b[i] }
  return false
}

module.exports = { sanitizeApiLog, isSafeExternalUrl, waitForApi, parseVersion, isNewerVersion }
