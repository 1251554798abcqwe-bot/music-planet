// Fails on any high or critical npm advisory except the reviewed exceptions below.
// Each exception must name the advisory and why this app cannot reach it.
import { execFileSync } from 'node:child_process'

// No exceptions are currently needed. The node-forge signature-verification
// exception (GHSA-86w9-cpqp-85rv) was removed once node-forge 1.4.4 shipped a fix.
const ACCEPTED = {}

let raw
try {
  raw = execFileSync('npm', ['audit', '--json'], { encoding: 'utf8', shell: process.platform === 'win32' })
} catch (err) {
  raw = err.stdout // npm audit exits non-zero when it finds anything
}
const { vulnerabilities = {} } = JSON.parse(raw)

const blocking = []
for (const [name, vuln] of Object.entries(vulnerabilities)) {
  for (const via of vuln.via) {
    if (typeof via !== 'object') continue // a parent package; its advisory is listed under the child
    if (!['high', 'critical'].includes(via.severity)) continue
    if (ACCEPTED[via.url]) {
      console.log(`accepted  ${name} ${via.url} (${ACCEPTED[via.url]})`)
      continue
    }
    blocking.push(`${via.severity.padEnd(8)}  ${name} ${via.url} ${via.title}`)
  }
}

if (blocking.length) {
  console.error(`npm audit: ${blocking.length} unaccepted high/critical advisories\n${blocking.join('\n')}`)
  process.exit(1)
}
console.log('npm audit: no unaccepted high/critical advisories')
