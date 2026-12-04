const { test } = require('node:test')
const assert = require('node:assert/strict')
const http = require('node:http')
const { sanitizeApiLog, isSafeExternalUrl, waitForApi } = require('../lib/main-helpers')

test('sanitizeApiLog redacts cookie query values and drops blank lines', () => {
  const input = Buffer.from('GET /login?phone=1&cookie=MUSIC_U=abc123;os=pc\r\n\r\nGET /search?keywords=x\n')
  assert.equal(sanitizeApiLog(input), 'GET /login?phone=1&cookie=[redacted]\nGET /search?keywords=x')
})

test('sanitizeApiLog matches the cookie parameter case-insensitively', () => {
  assert.equal(sanitizeApiLog('/song/url?Cookie=secret'), '/song/url?Cookie=[redacted]')
})

test('sanitizeApiLog leaves lines without a cookie untouched', () => {
  assert.equal(sanitizeApiLog('server running @ http://127.0.0.1:3000'), 'server running @ http://127.0.0.1:3000')
})

test('isSafeExternalUrl allows only http and https', () => {
  assert.equal(isSafeExternalUrl('https://music.163.com/'), true)
  assert.equal(isSafeExternalUrl('http://example.com/a?b=c'), true)
  for (const bad of ['file:///etc/passwd', 'javascript:alert(1)', 'smb://host/share', 'not a url', '']) {
    assert.equal(isSafeExternalUrl(bad), false, bad)
  }
})

test('waitForApi resolves once the server answers', async () => {
  const server = http.createServer((req, res) => res.end('ok'))
  await new Promise(r => server.listen(0, '127.0.0.1', r))
  try {
    await waitForApi({ port: server.address().port, retries: 2, delay: 10 })
  } finally {
    server.close()
  }
})

test('waitForApi rejects after the retry budget when nothing listens', async () => {
  const server = http.createServer()
  await new Promise(r => server.listen(0, '127.0.0.1', r))
  const { port } = server.address()
  await new Promise(r => server.close(r))
  await assert.rejects(waitForApi({ port, retries: 2, delay: 10 }), /API did not start/)
})

test('isNewerVersion: only a well-formed, strictly newer tag counts', () => {
  const { isNewerVersion, parseVersion } = require('../lib/main-helpers')
  assert.deepEqual(parseVersion('v1.2.3'), [1, 2, 3])
  assert.equal(parseVersion('1.2'), null)
  assert.equal(parseVersion('v1.2.3"); alert(1)//'), null)
  assert.equal(isNewerVersion('v1.0.1', '1.0.0'), true)
  assert.equal(isNewerVersion('v1.10.0', '1.9.9'), true)
  assert.equal(isNewerVersion('v1.0.0', '1.0.0'), false)
  assert.equal(isNewerVersion('v0.9.9', '1.0.0'), false)
  assert.equal(isNewerVersion('latest', '1.0.0'), false)
})
