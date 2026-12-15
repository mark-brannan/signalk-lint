import { describe, expect, it } from 'vitest'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { danglingProviderReference } from '../../src/rules/dangling-provider-reference.js'
import { lint } from '../../src/lint.js'
import { Snapshot } from '../../src/types.js'

function fixture(name: string): Snapshot {
  const path = join(import.meta.dirname, '..', 'fixtures', `${name}.json`)
  return JSON.parse(readFileSync(path, 'utf8')) as Snapshot
}

type Watch = { enabled?: unknown }
type HealthcheckConfig = {
  enabled: unknown
  configuration: { providers: Record<string, Watch> }
}

function healthcheckOf(snapshot: Snapshot): HealthcheckConfig {
  const plugins = snapshot.server.pluginConfig as Record<
    string,
    HealthcheckConfig
  >
  return plugins['signalk-healthcheck']!
}

function watchPath(id: string): string {
  return `server.pluginConfig.signalk-healthcheck.configuration.providers.${id}.enabled`
}

const rule = danglingProviderReference

describe('plugin/dangling-provider-reference', () => {
  it('flags an enabled watch on a connection that does not exist', () => {
    const findings = rule.evaluate(fixture('healthcheck-provider-dangling'))
    const missing = findings.filter((f) => f.severity === undefined)
    expect(missing).toHaveLength(1)
    expect(missing[0]?.evidence).toEqual([
      {
        path: watchPath('n2k-can0'),
        value: true,
        file: 'plugin-config-data/signalk-healthcheck.json'
      },
      {
        path: 'server.settings.pipedProviders.0.id',
        value: 'n2k-can1',
        file: 'settings.json'
      },
      {
        path: 'server.settings.pipedProviders.1.id',
        value: 'ais-usb',
        file: 'settings.json'
      }
    ])
  })

  it('reports a missing connection at warn through lint()', () => {
    const result = lint(fixture('healthcheck-provider-dangling'), {}, [rule])
    expect(result.findings.map((f) => f.severity).sort()).toEqual([
      'info',
      'warn'
    ])
  })

  it('flags a watch on a disabled connection separately, at info', () => {
    const findings = rule.evaluate(fixture('healthcheck-provider-dangling'))
    const disabled = findings.filter((f) => f.severity === 'info')
    expect(disabled).toHaveLength(1)
    expect(disabled[0]?.evidence).toEqual([
      {
        path: watchPath('ais-usb'),
        value: true,
        file: 'plugin-config-data/signalk-healthcheck.json'
      },
      {
        path: 'server.settings.pipedProviders.1.enabled',
        value: false,
        file: 'settings.json'
      }
    ])
  })

  it('does not fire on watches of connections that exist and are on', () => {
    expect(rule.evaluate(fixture('healthcheck-provider-present'))).toEqual([])
  })

  it('does not fire on a watch keyed by a configured plugin id', () => {
    // Plugins feed delta statistics under their own id, so this watch works.
    const snapshot = fixture('healthcheck-provider-present')
    const ids = Object.keys(healthcheckOf(snapshot).configuration.providers)
    expect(ids).toContain('venus')
    expect(rule.evaluate(snapshot)).toEqual([])
  })

  it('flags a watch keyed by a disabled plugin, at info', () => {
    const snapshot = fixture('healthcheck-provider-present')
    const plugins = snapshot.server.pluginConfig as Record<
      string,
      { enabled: unknown }
    >
    plugins['venus']!.enabled = false
    const findings = rule.evaluate(snapshot)
    expect(findings).toHaveLength(1)
    expect(findings[0]?.severity).toBe('info')
    expect(findings[0]?.evidence).toEqual([
      {
        path: watchPath('venus'),
        value: true,
        file: 'plugin-config-data/signalk-healthcheck.json'
      },
      {
        path: 'server.pluginConfig.venus.enabled',
        value: false,
        file: 'plugin-config-data/venus.json'
      }
    ])
  })

  it('does not fire on a plugin-id watch whose plugin has no enabled key', () => {
    const snapshot = fixture('healthcheck-provider-present')
    const plugins = snapshot.server.pluginConfig as Record<
      string,
      { enabled?: unknown }
    >
    delete plugins['venus']!.enabled
    expect(rule.evaluate(snapshot)).toEqual([])
  })

  it('does not fire on a watch of a websocket or server source', () => {
    const snapshot = fixture('healthcheck-provider-present')
    const providers = healthcheckOf(snapshot).configuration.providers
    providers['ws'] = { enabled: true }
    providers['ws.chartplotter'] = { enabled: true }
    providers['signalk-server'] = { enabled: true }
    expect(rule.evaluate(snapshot)).toEqual([])
  })

  it('does not fire on a disabled watch of a missing connection', () => {
    const snapshot = fixture('healthcheck-provider-present')
    expect(
      healthcheckOf(snapshot).configuration.providers['retired-gps']?.enabled
    ).toBe(false)
    expect(rule.evaluate(snapshot)).toEqual([])
  })

  it('does not fire when the healthcheck plugin is disabled', () => {
    const snapshot = fixture('healthcheck-provider-dangling')
    healthcheckOf(snapshot).enabled = false
    expect(rule.evaluate(snapshot)).toEqual([])
  })

  it('does not fire without a healthcheck config', () => {
    expect(rule.evaluate(fixture('current-server'))).toEqual([])
  })

  it('reports that it cannot evaluate when settings.json is unreadable', () => {
    const findings = rule.evaluate(fixture('healthcheck-provider-no-settings'))
    expect(findings).toHaveLength(1)
    expect(findings[0]?.severity).toBe('info')
    expect(findings[0]?.evidence).toEqual([
      { path: 'server.settings', value: null },
      {
        path: watchPath('n2k-can0'),
        value: true,
        file: 'plugin-config-data/signalk-healthcheck.json'
      }
    ])
  })

  it('reports that it cannot evaluate when pipedProviders is malformed', () => {
    const snapshot = fixture('healthcheck-provider-dangling')
    snapshot.server.settings!.pipedProviders = 'n2k-can0'
    const findings = rule.evaluate(snapshot)
    expect(findings).toHaveLength(1)
    expect(findings[0]?.evidence[0]).toEqual({
      path: 'server.settings.pipedProviders',
      value: 'n2k-can0',
      file: 'settings.json'
    })
  })

  it('points at the unreadable entry and withholds an object found there', () => {
    const snapshot = fixture('healthcheck-provider-dangling')
    const list = snapshot.server.settings!.pipedProviders as unknown[]
    list.push(7, { id: 'x', pipeElements: { password: 'hunter2' } })
    expect(rule.evaluate(snapshot)[0]?.evidence[0]).toEqual({
      path: 'server.settings.pipedProviders.2',
      value: 7,
      file: 'settings.json'
    })
    list.splice(2, 1)
    expect(rule.evaluate(snapshot)[0]?.evidence[0]).toEqual({
      path: 'server.settings.pipedProviders.2',
      value: null,
      file: 'settings.json'
    })
  })

  it('stays silent when settings are unreadable and every watch needs no lookup', () => {
    const snapshot = fixture('healthcheck-provider-no-settings')
    const providers = healthcheckOf(snapshot).configuration.providers
    for (const id of Object.keys(providers)) delete providers[id]
    providers['ws.chartplotter'] = { enabled: true }
    expect(rule.evaluate(snapshot)).toEqual([])
  })

  it('treats a truthy but non-true watch flag as enabled', () => {
    const snapshot = fixture('healthcheck-provider-present')
    healthcheckOf(snapshot).configuration.providers['gone'] = { enabled: 1 }
    const findings = rule.evaluate(snapshot)
    expect(findings.map((f) => f.evidence[0])).toEqual([
      {
        path: watchPath('gone'),
        value: 1,
        file: 'plugin-config-data/signalk-healthcheck.json'
      }
    ])
  })

  it('does not report a duplicate id when any entry is enabled', () => {
    const snapshot = fixture('healthcheck-provider-present')
    const list = snapshot.server.settings!.pipedProviders as {
      id: string
      enabled?: boolean
    }[]
    const first = list[0]!
    list.unshift({ id: first.id, enabled: false })
    expect(rule.evaluate(snapshot)).toEqual([])
  })

  it('is pure', () => {
    for (const name of [
      'healthcheck-provider-dangling',
      'healthcheck-provider-present',
      'healthcheck-provider-no-settings'
    ]) {
      const snapshot = fixture(name)
      expect(rule.evaluate(snapshot)).toEqual(rule.evaluate(snapshot))
    }
  })
})
