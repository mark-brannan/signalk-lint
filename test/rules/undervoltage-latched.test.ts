import { describe, expect, it } from 'vitest'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { undervoltageLatched } from '../../src/rules/undervoltage-latched.js'
import { lint } from '../../src/lint.js'
import { Snapshot } from '../../src/types.js'

function fixture(name: string): Snapshot {
  const path = join(import.meta.dirname, '..', 'fixtures', `${name}.json`)
  return JSON.parse(readFileSync(path, 'utf8')) as Snapshot
}

const rule = undervoltageLatched

describe('host/undervoltage-latched', () => {
  it('fires when the firmware flags under-voltage', () => {
    const findings = rule.evaluate(fixture('host-rpi-undervoltage'))
    expect(findings).toHaveLength(1)
    expect(findings[0]?.severity).toBeUndefined()
    expect(findings[0]?.evidence).toEqual([
      {
        path: 'host.rpiHealth',
        value: {
          model: 'Raspberry Pi 4 Model B Rev 1.4',
          hwmon: '/sys/class/hwmon/hwmon1',
          underVoltage: true
        }
      }
    ])
  })

  it('fires through lint() at warn, with documented provenance', () => {
    const result = lint(fixture('host-rpi-undervoltage'), {}, [rule])
    expect(result.findings).toHaveLength(1)
    expect(result.findings[0]?.severity).toBe('warn')
    expect(result.findings[0]?.provenance).toBe('documented')
  })

  it('does not fire on a Pi whose supply is holding up', () => {
    expect(rule.evaluate(fixture('host-rpi-supply-ok'))).toEqual([])
  })

  it('reports at info that it could not see on a Pi with no rpi_volt sensor', () => {
    const findings = rule.evaluate(fixture('host-rpi-no-sensor'))
    expect(findings).toHaveLength(1)
    expect(findings[0]?.severity).toBe('info')
    expect(findings[0]?.evidence).toEqual([
      {
        path: 'host.rpiHealth',
        value: {
          model: 'Raspberry Pi 4 Model B Rev 1.4',
          hwmon: null,
          underVoltage: null
        }
      }
    ])
  })

  it('is silent off a Pi, and not listed as unevaluated there', () => {
    const snapshot = fixture('host-rpi-undervoltage')
    snapshot.host!.rpiHealth = null
    const result = lint(snapshot, {}, [rule])
    expect(result.findings).toEqual([])
    expect(result.unevaluated).toEqual([])
  })

  it('is silent on a capture that never looked at the host', () => {
    const snapshot = fixture('host-rpi-undervoltage')
    snapshot.host = null
    expect(rule.evaluate(snapshot)).toEqual([])
  })

  it('reads a capture with no rpiHealth key as no Pi', () => {
    const snapshot = fixture('host-journal-volatile')
    expect(rule.evaluate(snapshot)).toEqual([])
  })

  it('survives a garbage snapshot without throwing', () => {
    const garbage = fixture('host-garbage')
    garbage.host!.rpiHealth = {
      model: 4,
      underVoltage: 'yes'
    } as unknown as NonNullable<Snapshot['host']>['rpiHealth']
    expect(() => rule.evaluate(garbage)).not.toThrow()
    expect(rule.evaluate(garbage)).toEqual([])
  })

  it('is pure: repeated evaluation yields identical results', () => {
    const snapshot = fixture('host-rpi-undervoltage')
    expect(rule.evaluate(snapshot)).toEqual(rule.evaluate(snapshot))
  })
})
