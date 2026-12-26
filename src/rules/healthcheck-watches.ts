/**
 * signalk-healthcheck's provider watches, shared by the rules that read them.
 */
import { Evidence } from '../types.js'
import { isObject } from '../is-object.js'
import { isEnabled, PipedProvider } from './piped-providers.js'

export const PLUGIN_ID = 'signalk-healthcheck'
export const CONFIG_FILE = `plugin-config-data/${PLUGIN_ID}.json`

/**
 * Ids signalk-server 2.38.0 itself feeds statistics under, from every
 * literal or constant `app.handleMessage(<id>, ...)` call in its dist/:
 * defaults, the PUT handler, the stats publisher, staleness, token security,
 * the input playground, the zones notification handler, the TCP interface,
 * and the notifications, history, course and GNSS offset APIs. Calls keyed
 * by a plugin, provider or connection id are covered elsewhere.
 */
const SERVER_SOURCE_IDS = new Set([
  'defaults',
  'server',
  'signalk-server',
  'staleness',
  'sk-simple-token-security-config',
  'input-test',
  'self.notificationhandler',
  'ws',
  'tcp',
  'notificationApi',
  'historyApi',
  'courseApi',
  'gnssOffsetCorrector'
])

export function isServerSource(id: string): boolean {
  return SERVER_SOURCE_IDS.has(id) || id.startsWith('ws.')
}

/**
 * The ids of enabled provider watches, in config order. Enabled is a truthy
 * test, as in healthcheck's own `if (providers[id].enabled)`: a watch saved as
 * `1` or "true" is live there, so it must be live here.
 */
export function enabledWatchesOf(plugin: unknown): Map<string, unknown> {
  const watches = new Map<string, unknown>()
  if (!isObject(plugin) || !plugin.enabled) return watches
  const configuration = plugin.configuration
  if (!isObject(configuration)) return watches
  const providers = configuration.providers
  if (!isObject(providers)) return watches
  for (const [id, watch] of Object.entries(providers)) {
    if (isObject(watch) && Boolean(watch.enabled))
      watches.set(id, watch.enabled)
  }
  return watches
}

/**
 * A config value fit to show in a finding: an object or array is withheld
 * (null), since it can hold another service's credentials.
 */
export function withheldUnlessScalar(value: unknown): unknown {
  return typeof value === 'object' ? null : value
}

/** A watch's `enabled` flag as saved: `1` or "true" stays what it is. */
export function watchEvidence(id: string, enabled: unknown): Evidence {
  return {
    path: `server.pluginConfig.${PLUGIN_ID}.configuration.providers.${id}.enabled`,
    value: withheldUnlessScalar(enabled),
    file: CONFIG_FILE
  }
}

/** Only an explicit `false`: without the key a plugin may be on by default. */
export function isPluginOff(plugin: unknown): boolean {
  return isObject(plugin) && plugin.enabled === false
}

/** Duplicate ids: prefer an enabled entry, so a disabled first one does not
 * hide a live second one. */
export function connectionOf(providers: PipedProvider[] | null, id: string) {
  const matches = (providers ?? [])
    .map((entry, at) => ({ entry, at }))
    .filter(({ entry }) => entry.id === id)
  return matches.find(({ entry }) => isEnabled(entry)) ?? matches[0]
}

/** Whether the watched id can have statistics, so the watch can act. */
export function couldWork(
  providers: PipedProvider[] | null,
  plugins: Record<string, unknown>,
  id: string
): boolean {
  const connection = connectionOf(providers, id)
  if (connection !== undefined) return isEnabled(connection.entry)
  return (
    isServerSource(id) ||
    (Object.hasOwn(plugins, id) && !isPluginOff(plugins[id]))
  )
}
