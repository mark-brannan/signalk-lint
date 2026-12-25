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
    const findings = rule.evaluate(
      fixture('healthcheck-provider-plugin-disabled')
    )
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

  it('takes the rule severity when a dead watch is last and stops a working one', () => {
    // healthcheck's timers all check the last enabled watch in the file.
    const cases = [
      ['healthcheck-provider-off-connection-last', 'ais-usb', 'n2k-can1'],
      ['healthcheck-provider-off-plugin-last', 'venus', 'n2k-can0'],
      ['healthcheck-provider-missing-last', 'n2k-can0', 'n2k-can1']
    ] as const
    for (const [name, last, stopped] of cases) {
      const finding = rule
        .evaluate(fixture(name))
        .find((f) => f.evidence[0]?.path === watchPath(last))
      expect(finding, name).toBeDefined()
      expect(finding?.severity, name).toBeUndefined()
      expect(finding?.evidence[1], name).toEqual({
        path: watchPath(stopped),
        value: true,
        file: 'plugin-config-data/signalk-healthcheck.json'
      })
    }
  })

  it('keeps a switched-off watch in last place at info when it stops no working one', () => {
    const findings = rule.evaluate(
      fixture('healthcheck-provider-off-last-stops-none')
    )
    const off = findings.find(
      (f) => f.evidence[0]?.path === watchPath('ais-usb')
    )
    expect(off?.severity).toBe('info')
    expect(off?.evidence).toHaveLength(2)
  })

  it('does not fire on a plugin-id watch whose plugin has no enabled key', () => {
    expect(
      rule.evaluate(fixture('healthcheck-provider-plugin-no-enabled-key'))
    ).toEqual([])
  })

  it('does not fire on a watch of a websocket or server source', () => {
    const snapshot = fixture('healthcheck-provider-server-sources')
    const ids = Object.keys(healthcheckOf(snapshot).configuration.providers)
    expect(ids).toEqual(
      expect.arrayContaining(['ws', 'ws.chartplotter', 'tcp', 'courseApi'])
    )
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
    expect(rule.evaluate(fixture('healthcheck-provider-plugin-off'))).toEqual(
      []
    )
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
    const findings = rule.evaluate(
      fixture('healthcheck-provider-list-not-array')
    )
    expect(findings).toHaveLength(1)
    expect(findings[0]?.evidence[0]).toEqual({
      path: 'server.settings.pipedProviders',
      value: 'n2k-can0',
      file: 'settings.json'
    })
  })

  it('points at the unreadable entry and withholds an object found there', () => {
    expect(
      rule.evaluate(fixture('healthcheck-provider-entry-number'))[0]
        ?.evidence[0]
    ).toEqual({
      path: 'server.settings.pipedProviders.2',
      value: 7,
      file: 'settings.json'
    })
    expect(
      rule.evaluate(fixture('healthcheck-provider-entry-object'))[0]
        ?.evidence[0]
    ).toEqual({
      path: 'server.settings.pipedProviders.2',
      value: null,
      file: 'settings.json'
    })
  })

  it('withholds a connection id that is an object', () => {
    const findings = rule.evaluate(fixture('healthcheck-provider-id-object'))
    const missing = findings.filter(
      (f) => f.evidence[0]?.path === watchPath('n2k-can0')
    )
    expect(missing).toHaveLength(1)
    expect(missing[0]?.evidence.at(-1)).toEqual({
      path: 'server.settings.pipedProviders.2.id',
      value: null,
      file: 'settings.json'
    })
  })

  it('cites no connection list when settings.json has none', () => {
    const findings = rule.evaluate(fixture('healthcheck-provider-no-list'))
    expect(findings).toHaveLength(3)
    for (const finding of findings) {
      expect(finding.severity).toBeUndefined()
      expect(finding.evidence).toHaveLength(1)
    }
  })

  it('stays silent when settings are unreadable and every watch needs no lookup', () => {
    expect(
      rule.evaluate(fixture('healthcheck-provider-no-settings-server-source'))
    ).toEqual([])
  })

  it('still flags a watch on a disabled plugin when settings are unreadable', () => {
    const findings = rule.evaluate(
      fixture('healthcheck-provider-no-settings-plugin-disabled')
    )
    // Same finding as with a readable settings.json, then the unchecked rest.
    expect(findings).toHaveLength(2)
    expect(findings[0]).toEqual(
      rule.evaluate(fixture('healthcheck-provider-plugin-disabled'))[0]
    )
    expect(findings[1]?.evidence).toEqual([
      { path: 'server.settings', value: null },
      {
        path: watchPath('n2k-can0'),
        value: true,
        file: 'plugin-config-data/signalk-healthcheck.json'
      }
    ])
  })

  it('withholds a watch flag that is an object', () => {
    const findings = rule.evaluate(fixture('healthcheck-provider-flag-object'))
    expect(findings).toHaveLength(1)
    expect(findings[0]?.evidence[0]).toEqual({
      path: watchPath('gone'),
      value: null,
      file: 'plugin-config-data/signalk-healthcheck.json'
    })
  })

  it('treats a truthy but non-true watch flag as enabled', () => {
    const findings = rule.evaluate(fixture('healthcheck-provider-truthy-flag'))
    expect(findings.map((f) => f.evidence[0])).toEqual([
      {
        path: watchPath('gone'),
        value: 1,
        file: 'plugin-config-data/signalk-healthcheck.json'
      }
    ])
  })

  it('does not report a duplicate id when any entry is enabled', () => {
    expect(rule.evaluate(fixture('healthcheck-provider-duplicate-id'))).toEqual(
      []
    )
  })

  it('is pure', () => {
    for (const name of [
      'healthcheck-provider-dangling',
      'healthcheck-provider-present',
      'healthcheck-provider-no-settings',
      'healthcheck-provider-no-list'
    ]) {
      const snapshot = fixture(name)
      expect(rule.evaluate(snapshot)).toEqual(rule.evaluate(snapshot))
    }
  })
})
