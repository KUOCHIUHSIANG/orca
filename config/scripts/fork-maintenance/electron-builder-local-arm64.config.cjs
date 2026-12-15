const base = require('../../electron-builder.config.cjs')

module.exports = {
  ...base,
  files: [
    ...base.files,
    '!.codegraph{,/**/*}',
    '!test-results{,/**/*}',
    '!playwright-report{,/**/*}'
  ],
  // Why: osx-sign otherwise asks Apple's timestamp server once per file when a local identity signs.
  mac: { ...base.mac, timestamp: 'none' }
}
