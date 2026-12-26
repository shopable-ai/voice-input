'use strict';

const { randomBytes, createHash } = require('node:crypto');
const { spawnSync } = require('node:child_process');
const fs = require('node:fs');
const path = require('node:path');
const os = require('node:os');

const ACCOUNT = 'voice-input-r22-android';
const SERVICE = 'com.shopable.voice-input.r22.lan-mac96';
const KEYCHAIN = path.join(os.homedir(), 'Library/Keychains/login.keychain-db');
const SECURITY = '/usr/bin/security';

function readCredential() {
  const result = spawnSync(SECURITY, ['find-generic-password', '-s', SERVICE, '-a', ACCOUNT, '-w', KEYCHAIN],
    { encoding: 'utf8', timeout: 6000, stdio: ['ignore', 'pipe', 'ignore'] });
  const value = result.stdout?.trim();
  return result.status === 0 && /^[A-Za-z0-9_-]{43}$/.test(value ?? '') ? value : null;
}

if (require.main === module) {
  const mode = process.argv[2];
  if (mode === 'provision') {
    if (!readCredential()) {
      const token = randomBytes(32).toString('base64url');
      // The security process receives the secret on stdin. Its argument list and outputs omit it.
      const command = ['add-generic-password', '-a', ACCOUNT, '-s', SERVICE, '-w', token, JSON.stringify(KEYCHAIN)].join(' ');
      spawnSync(SECURITY, ['-i'], { input: command + '\n', timeout: 6000, stdio: ['pipe', 'ignore', 'ignore'] });
    }
    const token = readCredential();
    if (!token) throw new Error('Could not provision the login Keychain item');
    const digest = createHash('sha256').update(token).digest('hex');
    if (fs.existsSync('bearer.sha256') && fs.readFileSync('bearer.sha256', 'utf8').trim() !== digest) {
      throw new Error('Existing verifier differs from the Keychain item');
    }
    if (!fs.existsSync('bearer.sha256')) fs.writeFileSync('bearer.sha256', digest + '\n', { mode: 0o600, flag: 'wx' });
    console.log('Keychain item and verifier ready.');
  } else {
    throw new Error('Usage: node credential.cjs provision');
  }
}

module.exports = { readCredential };
