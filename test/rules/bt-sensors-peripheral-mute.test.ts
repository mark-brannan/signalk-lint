import { describe, expect, it } from 'vitest'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { btSensorsPeripheralMute } from '../../src/rules/bt-sensors-peripheral-mute.js'
import { Snapshot } from '../../src/types.js'

function fixture(name: string): Snapshot {
  const path = join(import.meta.dirname, '..', 'fixtures', `${name}.json`)
  return JSON.parse(readFileSync(path, 'utf8')) as Snapshot
}

type Peripheral = {
  active?: unknown
  params?: Record<string, unknown>
  gattParams?: Record<string, unknown>
  paths?: unknown
}
type BtConfig = {
  enabled: boolean
  configuration: { peripherals?: unknown }
}

function btConfigOf(snapshot: Snapshot): BtConfig {
  const plugins = snapshot.server.pluginConfig as Record<string, BtConfig>
  return plugins['bt-sensors-plugin-sk']
}

function peripheralsOf(snapshot: Snapshot): Peripheral[] {
  return btConfigOf(snapshot).configuration.peripherals as Peripheral[]
}

const BASE =
  'server.pluginConfig.bt-sensors-plugin-sk.configuration.peripherals'
const FILE = 'plugin-config-data/bt-sensors-plugin-sk.json'

const rule = btSensorsPeripheralMute

describe('plugin/bt-sensors-peripheral-mute', () => {
  it('does not fire on peripherals that publish', () => {
    // A polled JBDBMS with pollFreq set, a JikongBMS (which polls on its own
    // default), a notification class with no pollFreq, and an inactive
    // peripheral with no paths at all.
    expect(rule.evaluate(fixture('bt-sensors-peripherals-publishing'))).toEqual(
      []
    )
  })

  it('flags each mute peripheral once, citing what silences it', () => {
    const findings = rule.evaluate(fixture('bt-sensors-peripheral-mute'))
    expect(findings).toHaveLength(2)
    expect(findings.map((f) => f.evidence)).toEqual([
      [{ path: `${BASE}.0.gattParams.pollFreq`, value: null, file: FILE }],
      [{ path: `${BASE}.1.paths`, value: {}, file: FILE }]
    ])
  })

  it('cites both causes when a poll-only peripheral also has no paths', () => {
    const snapshot = fixture('bt-sensors-peripheral-mute')
    peripheralsOf(snapshot)[0].paths = undefined

    const findings = rule.evaluate(snapshot)
    expect(findings[0]?.evidence.map((e) => e.path)).toEqual([
      `${BASE}.0.paths`,
      `${BASE}.0.gattParams.pollFreq`
    ])
    expect(findings[0]?.evidence[0]?.value).toBeNull()
  })

  it.each([
    ['zero', 0],
    ['null', null],
    ['an empty string', '']
  ])('treats a pollFreq of %s as unset', (_label, pollFreq) => {
    const snapshot = fixture('bt-sensors-peripheral-mute')
    peripheralsOf(snapshot)[0].gattParams = { useGATT: true, pollFreq }

    const findings = rule.evaluate(snapshot)
    expect(findings[0]?.evidence).toEqual([
      { path: `${BASE}.0.gattParams.pollFreq`, value: pollFreq, file: FILE }
    ])
  })

  it('fires on a poll-only class with useGATT false', () => {
    // JBDBMS and HumsienkBMS override usingGATT() to return true, so the
    // flag does not take them off the empty notification path.
    const snapshot = fixture('bt-sensors-peripheral-mute')
    peripheralsOf(snapshot)[0].gattParams = { useGATT: false }
    expect(rule.evaluate(snapshot)[0]?.evidence[0]?.path).toBe(
      `${BASE}.0.gattParams.pollFreq`
    )
  })

  it('points at gattParams itself when the peripheral has none', () => {
    const snapshot = fixture('bt-sensors-peripheral-mute')
    delete peripheralsOf(snapshot)[0].gattParams
    expect(rule.evaluate(snapshot)[0]?.evidence).toEqual([
      { path: `${BASE}.0.gattParams`, value: null, file: FILE }
    ])
  })

  it('reads pollFreq from params when gattParams does not carry it', () => {
    // The plugin assigns params then gattParams onto the sensor, so either
    // can set it.
    const snapshot = fixture('bt-sensors-peripheral-mute')
    const first = peripheralsOf(snapshot)[0]
    first.params = { ...first.params, pollFreq: 30 }
    expect(rule.evaluate(snapshot)).toHaveLength(1)
  })

  it('lets gattParams.pollFreq override params.pollFreq', () => {
    const snapshot = fixture('bt-sensors-peripheral-mute')
    const first = peripheralsOf(snapshot)[0]
    first.params = { ...first.params, pollFreq: 30 }
    first.gattParams = { useGATT: true, pollFreq: 0 }

    const findings = rule.evaluate(snapshot)
    expect(findings[0]?.evidence[0]).toEqual({
      path: `${BASE}.0.gattParams.pollFreq`,
      value: 0,
      file: FILE
    })
  })

  it('treats a paths object with only empty values as no paths', () => {
    const snapshot = fixture('bt-sensors-peripheral-mute')
    peripheralsOf(snapshot)[1].paths = { voltage: '' }
    expect(rule.evaluate(snapshot)[1]?.evidence[0]?.path).toBe(
      `${BASE}.1.paths`
    )
  })

  it.each([
    ['active is false', { active: false }],
    ['active is absent', { active: undefined }],
    ['sensorClass is absent', { params: { name: 'Unknown' } }]
  ])('does not fire when %s', (_label, patch) => {
    const snapshot = fixture('bt-sensors-peripheral-mute')
    const peripherals = peripheralsOf(snapshot)
    peripherals.forEach((p, i) => (peripherals[i] = { ...p, ...patch }))
    expect(rule.evaluate(snapshot)).toEqual([])
  })

  it('does not fire when the plugin is disabled', () => {
    const snapshot = fixture('bt-sensors-peripheral-mute')
    btConfigOf(snapshot).enabled = false
    expect(rule.evaluate(snapshot)).toEqual([])
  })

  it('does not fire when the plugin has no peripherals list', () => {
    const snapshot = fixture('bt-sensors-peripheral-mute')
    delete btConfigOf(snapshot).configuration.peripherals
    expect(rule.evaluate(snapshot)).toEqual([])
  })

  it('does not fire when the plugin is not installed', () => {
    const snapshot = fixture('bt-sensors-peripheral-mute')
    snapshot.server.pluginConfig = {}
    expect(rule.evaluate(snapshot)).toEqual([])
  })

  it('does not fire when pluginConfig is absent entirely', () => {
    const snapshot = fixture('bt-sensors-peripheral-mute')
    snapshot.server.pluginConfig = null
    expect(rule.evaluate(snapshot)).toEqual([])
  })

  it('is pure: repeated evaluation yields identical results', () => {
    const snapshot = fixture('bt-sensors-peripheral-mute')
    expect(rule.evaluate(snapshot)).toEqual(rule.evaluate(snapshot))
  })
})
