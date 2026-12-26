import { describe, expect, it } from 'vitest'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { healthcheckLastWatchOnly } from '../../src/rules/healthcheck-last-watch-only.js'
import { danglingProviderReference } from '../../src/rules/dangling-provider-reference.js'
import { lint } from '../../src/lint.js'
import { Snapshot } from '../../src/types.js'

function fixture(name: string): Snapshot {
  const path = join(import.meta.dirname, '..', 'fixtures', `${name}.json`)
  return JSON.parse(readFileSync(path, 'utf8')) as Snapshot
}

function watchEvidence(id: string) {
  return {
    path: `server.pluginConfig.signalk-healthcheck.configuration.providers.${id}.enabled`,
    value: true,
    file: 'plugin-config-data/signalk-healthcheck.json'
  }
}

const rule = healthcheckLastWatchOnly

describe('plugin/healthcheck-last-watch-only', () => {
  it('warns on two live watches, naming the unchecked one first', () => {
    const result = lint(fixture('healthcheck-watches-two-live'), {}, [rule])
    expect(result.findings.map((f) => f.severity)).toEqual(['warn'])
    expect(result.findings[0]?.evidence).toEqual([
      watchEvidence('n2k-can0'),
      watchEvidence('n2k-can1')
    ])
  })

  it('does not fire on a single watch', () => {
    expect(rule.evaluate(fixture('healthcheck-watches-single'))).toEqual([])
  })

  it('does not count a watch that is off', () => {
    expect(rule.evaluate(fixture('healthcheck-watches-one-off'))).toEqual([])
  })

  it('does not count a dead watch that is not last', () => {
    // Two dead watches ahead of the one live one.
    expect(rule.evaluate(fixture('healthcheck-provider-dangling'))).toEqual([])
  })

  it('leaves a dead last watch to the dangling-reference rule', () => {
    const snapshot = fixture('healthcheck-watches-last-dead')
    expect(rule.evaluate(snapshot)).toEqual([])
    expect(danglingProviderReference.evaluate(snapshot)).toHaveLength(1)
  })

  it('still warns when settings.json cannot be read', () => {
    const snapshot = fixture('healthcheck-watches-two-live')
    snapshot.server.settings = null
    expect(rule.evaluate(snapshot)).toHaveLength(1)
  })

  it('does not fire when healthcheck is switched off', () => {
    const snapshot = fixture('healthcheck-watches-two-live')
    const plugins = snapshot.server.pluginConfig as Record<
      string,
      { enabled: boolean }
    >
    plugins['signalk-healthcheck']!.enabled = false
    expect(rule.evaluate(snapshot)).toEqual([])
  })

  it('is pure', () => {
    const snapshot = fixture('healthcheck-watches-two-live')
    expect(rule.evaluate(snapshot)).toEqual(rule.evaluate(snapshot))
  })
})
