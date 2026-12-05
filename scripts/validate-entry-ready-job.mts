/**
 * Smoke-check server Entry READY job: dry-run against live Hyperliquid,
 * assert gate shape, never require Telegram secrets.
 */
import assert from 'node:assert/strict'
import {
  resetEntryReadyJobStateForTests,
  runEntryReadyJob,
} from '../src/lib/entryReadyJob.ts'
import { readyNotifyKey } from '../src/lib/entryReadyShared.ts'

resetEntryReadyJobStateForTests()

const result = await runEntryReadyJob()

assert.equal(typeof result.ok, 'boolean')
assert.equal(typeof result.notified, 'boolean')
assert.ok(
  [
    'sent',
    'not-ready',
    'confirm-wait',
    'deduped',
    'not-configured',
    'rate-limit',
    'telegram-error',
    'compute-error',
  ].includes(result.reason),
  `unexpected reason ${result.reason}`,
)

// Dry-run without send must never claim Telegram sent.
assert.equal(result.notified, false)
assert.notEqual(result.reason, 'sent')

if (result.reason !== 'compute-error') {
  assert.ok(result.tradeSetup)
  assert.ok(result.execution)
  assert.ok(result.confirmSummary)
  assert.equal(typeof result.confirmOk, 'boolean')
  assert.ok(result.openTimeMs != null && result.openTimeMs > 0)
  assert.ok(result.direction === 'Short' || result.direction === 'Long')
  assert.ok(result.entry != null && result.entry > 0)
  assert.ok(result.dedupeKey)
  assert.equal(
    result.dedupeKey,
    readyNotifyKey({
      openTimeMs: result.openTimeMs!,
      direction: result.direction as 'Short' | 'Long',
      entry: result.entry!,
    }),
  )

  // READY+READY without confirm → confirm-wait; otherwise not-ready or confirm-wait or not-configured
  if (result.tradeSetup === 'READY' && result.execution === 'READY') {
    if (result.confirmOk) {
      assert.equal(result.reason, 'not-configured')
    } else {
      assert.equal(result.reason, 'confirm-wait')
    }
  } else {
    assert.equal(result.reason, 'not-ready')
  }
}

console.log('validate-entry-ready-job: ok')
console.log(
  JSON.stringify(
    {
      reason: result.reason,
      tradeSetup: result.tradeSetup,
      execution: result.execution,
      confirmation: result.confirmation,
      confirmOk: result.confirmOk,
      detail: result.detail,
    },
    null,
    2,
  ),
)
