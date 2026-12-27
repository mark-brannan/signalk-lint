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
          underVoltage: true,
          underVoltageEvents: null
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

  it('warns when the kernel logged under-voltage earlier this boot', () => {
    const result = lint(fixture('host-rpi-undervoltage-logged'), {}, [rule])
    expect(result.findings).toHaveLength(1)
    expect(result.findings[0]?.severity).toBe('warn')
    expect(result.findings[0]?.evidence).toEqual([
      {
        path: 'host.rpiHealth',
        value: {
          model: 'Raspberry Pi 5 Model B Rev 1.0',
          hwmon: '/sys/class/hwmon/hwmon2',
          underVoltage: false,
          underVoltageEvents: 3
        }
      }
    ])
  })

  it.each(['host-rpi-log-clean', 'host-rpi-log-unreadable'])(
    'is silent on %s',
    (name) => {
      expect(rule.evaluate(fixture(name))).toEqual([])
    }
  )

  it('warns from the log alone when there is no sensor to read', () => {
    const snapshot = fixture('host-rpi-no-sensor')
    snapshot.host!.rpiHealth!.underVoltageEvents = 1
    const findings = rule.evaluate(snapshot)
    expect(findings).toHaveLength(1)
    expect(findings[0]?.severity).toBeUndefined()
  })

  it('raises one finding when the sensor and the log both say so', () => {
    const snapshot = fixture('host-rpi-undervoltage')
    snapshot.host!.rpiHealth!.underVoltageEvents = 4
    expect(rule.evaluate(snapshot)).toHaveLength(1)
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
          underVoltage: null,
          underVoltageEvents: null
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
