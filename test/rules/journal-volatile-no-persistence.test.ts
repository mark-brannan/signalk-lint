import { describe, expect, it } from 'vitest'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { journalVolatileNoPersistence } from '../../src/rules/journal-volatile-no-persistence.js'
import { journaldNoMaxUse } from '../../src/rules/journald-no-max-use.js'
import { lint } from '../../src/lint.js'
import { Snapshot } from '../../src/types.js'

function fixture(name: string): Snapshot {
  const path = join(import.meta.dirname, '..', 'fixtures', `${name}.json`)
  return JSON.parse(readFileSync(path, 'utf8')) as Snapshot
}

const rule = journalVolatileNoPersistence

describe('host/journal-volatile-no-persistence', () => {
  it('fires on Pi OS volatile storage even with /var/log/journal present', () => {
    const findings = rule.evaluate(fixture('host-journal-volatile'))
    expect(findings).toHaveLength(1)
    expect(findings[0]?.severity).toBeUndefined()
    expect(findings[0]?.evidence).toEqual([
      {
        path: 'host.journald',
        value: { storage: 'volatile', persistentJournalDir: true }
      }
    ])
  })

  it('is the rule that speaks where journald-no-max-use is silent', () => {
    const snapshot = fixture('host-journal-volatile')
    expect(journaldNoMaxUse.evaluate(snapshot)).toEqual([])
    expect(rule.evaluate(snapshot)).toHaveLength(1)
  })

  it('fires on a persistence setting journald has not acted on yet', () => {
    const findings = rule.evaluate(fixture('host-journal-persistent-pending'))
    expect(findings).toHaveLength(1)
    expect(findings[0]?.evidence).toEqual([
      {
        path: 'host.journald',
        value: { storage: 'persistent', persistentJournalDir: false }
      }
    ])
  })

  it.each([null, 'auto'])(
    'fires on Storage=%s without /var/log/journal',
    (storage) => {
      const snapshot = fixture('host-journal-persistent-pending')
      snapshot.host!.journald!.storage = storage
      expect(rule.evaluate(snapshot)).toHaveLength(1)
    }
  )

  it.each([null, 'auto', 'persistent'])(
    'does not fire on Storage=%s once the journal is on disk',
    (storage) => {
      const snapshot = fixture('host-healthy')
      snapshot.host!.journald!.storage = storage
      expect(rule.evaluate(snapshot)).toEqual([])
    }
  )

  it('does not fire on an explicit Storage=none', () => {
    expect(rule.evaluate(fixture('host-journal-none'))).toEqual([])
  })

  it('reports that it could not see when no journald config was read', () => {
    const findings = rule.evaluate(fixture('host-journal-unread'))
    expect(findings).toHaveLength(1)
    expect(findings[0]?.severity).toBe('info')
    expect(findings[0]?.evidence).toEqual([
      { path: 'host.journald.files', value: [] }
    ])
  })

  it('declares the host facts it needs, so absence skips it visibly', () => {
    expect(rule.hostFacts).toEqual(['journald'])
    const snapshot = fixture('host-journal-volatile')
    snapshot.host!.journald = null
    const result = lint(snapshot, {}, [rule])
    expect(result.findings).toEqual([])
    expect(result.unevaluated).toEqual([
      { ruleId: rule.id, missing: ['host.journald'] }
    ])
  })

  it('survives a garbage snapshot without throwing', () => {
    const garbage = fixture('host-garbage')
    expect(() => rule.evaluate(garbage)).not.toThrow()
    expect(rule.evaluate(garbage)).toEqual([])
  })

  it('is pure: repeated evaluation yields identical results', () => {
    const snapshot = fixture('host-journal-volatile')
    expect(rule.evaluate(snapshot)).toEqual(rule.evaluate(snapshot))
  })
})
