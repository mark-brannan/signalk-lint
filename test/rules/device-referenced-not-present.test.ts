import { describe, expect, it } from 'vitest'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { deviceReferencedNotPresent } from '../../src/rules/device-referenced-not-present.js'
import { lint } from '../../src/lint.js'
import { rules } from '../../src/rules/index.js'
import { Snapshot } from '../../src/types.js'

function fixture(name: string): Snapshot {
  const path = join(import.meta.dirname, '..', 'fixtures', `${name}.json`)
  return JSON.parse(readFileSync(path, 'utf8')) as Snapshot
}

type Providers = {
  enabled?: boolean
  pipeElements: { options: { subOptions: Record<string, unknown> } }[]
}[]

function providersOf(snapshot: Snapshot): Providers {
  return (snapshot.server.settings as Record<string, unknown>)
    .pipedProviders as Providers
}

const rule = deviceReferencedNotPresent

describe('host/device-referenced-not-present', () => {
  it('stays clean on a bench box whose vcan shim carries the name', () => {
    expect(rule.evaluate(fixture('can-interface-vcan-bench'))).toEqual([])
  })

  it('stays clean when the named interface is present', () => {
    expect(rule.evaluate(fixture('host-healthy'))).toEqual([])
  })

  it('fires when an enabled connection names an absent interface', () => {
    const findings = rule.evaluate(fixture('can-interface-absent'))
    expect(findings).toHaveLength(1)
    expect(findings[0]?.evidence).toEqual([
      {
        path: 'server.settings.pipedProviders',
        value: { id: 'n2k-can0', interface: 'can0' },
        file: 'settings.json'
      },
      { path: 'host.network', value: ['eth0', 'lo', 'wlan0'] }
    ])
  })

  it('does not fire when the connection is disabled', () => {
    const snapshot = fixture('can-interface-absent')
    providersOf(snapshot)[0]!.enabled = false
    expect(rule.evaluate(snapshot)).toEqual([])
  })

  it('does not fire when the interface exists but is down', () => {
    const snapshot = fixture('host-healthy')
    snapshot.host!.network![0]!.up = false
    expect(rule.evaluate(snapshot)).toEqual([])
  })

  it('reads an absent interface on canbus-canboatjs as can0, as canboatjs does', () => {
    const absent = fixture('can-interface-absent')
    delete providersOf(absent)[0]!.pipeElements[0]!.options.subOptions.interface
    expect(rule.evaluate(absent)[0]?.evidence[0]?.value).toEqual({
      id: 'n2k-can0',
      interface: 'can0'
    })

    const present = fixture('host-healthy')
    delete providersOf(present)[0]!.pipeElements[0]!.options.subOptions
      .interface
    expect(rule.evaluate(present)).toEqual([])
  })

  it('reads an empty interface on canbus-canboatjs as can0 too', () => {
    const snapshot = fixture('can-interface-absent')
    providersOf(snapshot)[0]!.pipeElements[0]!.options.subOptions.interface = ''
    expect(rule.evaluate(snapshot)[0]?.evidence[0]?.value).toEqual({
      id: 'n2k-can0',
      interface: 'can0'
    })
  })

  it('says nothing about a candump transport that names no interface', () => {
    const snapshot = fixture('can-interface-absent')
    providersOf(snapshot)[0]!.pipeElements[0]!.options.subOptions = {
      type: 'canbus'
    }
    expect(rule.evaluate(snapshot)).toEqual([])
  })

  it('checks the candump transport by its interface', () => {
    const snapshot = fixture('host-healthy')
    providersOf(snapshot)[0]!.pipeElements[0]!.options.subOptions = {
      type: 'canbus',
      interface: 'can1'
    }
    expect(rule.evaluate(snapshot)[0]?.evidence[0]?.value).toEqual({
      id: 'n2k-can0',
      interface: 'can1'
    })
  })

  it('ignores NMEA 2000 gateways that are not CAN interfaces', () => {
    const snapshot = fixture('can-interface-absent')
    providersOf(snapshot)[0]!.pipeElements[0]!.options.subOptions = {
      type: 'ydwg02-canboatjs',
      host: '192.168.4.1',
      port: '1457'
    }
    expect(rule.evaluate(snapshot)).toEqual([])
  })

  it('stays silent when settings.json is unreadable', () => {
    const snapshot = fixture('can-interface-absent')
    snapshot.server.settings = null
    expect(rule.evaluate(snapshot)).toEqual([])
  })

  it('declares the host facts it needs, so absence skips it visibly', () => {
    expect(rule.hostFacts).toEqual(['network'])
    const snapshot = fixture('can-interface-absent')
    snapshot.host = null
    const result = lint(snapshot, {}, [rule])
    expect(result.findings).toEqual([])
    expect(result.unevaluated).toEqual([
      { ruleId: rule.id, missing: ['host.network'] }
    ])
  })

  it('survives a garbage snapshot without throwing, as must the whole run', () => {
    const garbage = fixture('host-garbage')
    expect(() => rule.evaluate(garbage)).not.toThrow()
    expect(() => lint(garbage, {}, rules)).not.toThrow()
  })

  it('is pure: repeated evaluation yields identical results', () => {
    const snapshot = fixture('can-interface-absent')
    expect(rule.evaluate(snapshot)).toEqual(rule.evaluate(snapshot))
  })
})
