/**
 * Rule: plugin/dangling-provider-reference
 *
 * A watch on a data connection that does not exist never fires. Plugins name
 * a `pipedProviders` connection by its id string, and nothing on the server
 * cross-checks that string against settings.json: rename or delete the
 * connection and the watch stays configured, enabled and silent. On the boat
 * this rule comes from, signalk-healthcheck watched `n2k-can0`, which was not
 * in settings.json, and had never once acted.
 *
 * One plugin is read, because one has been verified. signalk-healthcheck
 * (plugin id "signalk-healthcheck"), index.js at 1.1.1:
 *
 *   plugin.start: for (var providerId in options.providers)
 *                   if (providers[providerId].enabled) {
 *                     var provider = providers[providerId]
 *                     providerCheck(provider)
 *                     setInterval(function() { providerCheck(provider) }) }
 *   providerCheck: let pvStats = app.providerStatistics[provider.id]
 *                  if (!pvStats) { app.error('Could not get statisics ...');
 *                                  return }
 *
 * So a watched id with no statistics is logged and skipped whenever it is
 * checked: no notification, no email, no failure count. Its config UI
 * (`updateProviderSchema`) only ever offers the ids in
 * `settings.pipedProviders`, so a key that names none of them is almost
 * always a connection renamed or removed after the watch was set up.
 *
 * `var provider` is one variable for the whole function, so every timer checks
 * whatever the loop left in it: the last enabled watch in the file. Each watch
 * is checked once at start-up, and from then on only the last one is. A dead
 * watch in last place therefore stops every other watch as well. That is why a
 * finding this rule rates `info` takes the rule's own severity when its watch
 * is last and another watch could have worked, and why the finding names the
 * watches it stops.
 *
 * Not every statistics key is a connection, though. signalk-server
 * (dist/index.js, `app.handleMessage`, at 2.38.0) counts deltas under
 * whatever id handed them in: a connection's id, a plugin's id, `ws` or
 * `ws.<client>` for websocket clients, and a handful of the server's own
 * sources. A hand-edited watch on any of those works, so the rule stays
 * silent on them -- the failure direction here has to be silence. A
 * websocket client's own identifier can be anything; the `ws.` prefix the
 * server gives it is what this rule keys on.
 *
 * A watch keyed by a plugin whose saved config says `enabled: false` is the
 * same softer finding as a switched-off connection: a plugin that is not
 * started hands the server no deltas, so the id has no statistics. Only an
 * explicit `false` counts; a plugin file without the key may be on by
 * default, so that case stays silent.
 *
 * A watch on a connection that exists but is `enabled: false` is a separate,
 * softer finding: the server never starts that connection, so it has no
 * statistics and the watch is skipped exactly as above -- but switching a
 * connection off is a deliberate act, and the watch may simply be waiting
 * for it to come back. In last place it is not harmless, as above.
 *
 * A watched id that is neither a connection nor a plugin with a saved config
 * is reported as a missing connection. A plugin that ships enabled by default
 * is not caught by this: the server saves its config when it first enables it
 * (dist/interfaces/plugins.js at 2.38.0, `isEnabledByPackageEnableDefault`),
 * so it has a file. Only a plugin switched on through the
 * DEFAULTENABLEDPLUGINS environment variable runs with none; that case cannot
 * be told from a renamed connection here, and the renamed connection is the
 * failure this rule exists for, so it takes the warn.
 *
 * settings.json unreadable: reported, not passed. An unread connection list
 * is not an empty one, and a watch whose target cannot be checked is the
 * thing this rule exists to surface. A watch on a switched-off plugin is
 * still reported as that: it is read from the plugin's own config file.
 *
 * Provenance: convention. The id namespace is the server's own; the
 * consequence is verified in one plugin's source.
 */
import { Evidence, Rule, RuleFinding, Snapshot } from '../types.js'
import { isObject } from '../is-object.js'
import {
  isEnabled,
  isPipedProvider,
  PipedProvider,
  pipedProvidersOf
} from './piped-providers.js'

const PLUGIN_ID = 'signalk-healthcheck'
const CONFIG_FILE = `plugin-config-data/${PLUGIN_ID}.json`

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

function isServerSource(id: string): boolean {
  return SERVER_SOURCE_IDS.has(id) || id.startsWith('ws.')
}

/**
 * The ids of enabled provider watches, in config order. Enabled is a truthy
 * test, as in healthcheck's own `if (providers[id].enabled)`: a watch saved as
 * `1` or "true" is live there, so it must be live here.
 */
function enabledWatchesOf(plugin: unknown): Map<string, unknown> {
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
function withheldUnlessScalar(value: unknown): unknown {
  return typeof value === 'object' ? null : value
}

/** A watch's `enabled` flag as saved: `1` or "true" stays what it is. */
function watchEvidence(id: string, enabled: unknown): Evidence {
  return {
    path: `server.pluginConfig.${PLUGIN_ID}.configuration.providers.${id}.enabled`,
    value: withheldUnlessScalar(enabled),
    file: CONFIG_FILE
  }
}

/**
 * Where settings.json's connection list stops being readable, and what is
 * there: the list itself when it is not an array, else its first unreadable
 * entry. settings.json is captured unredacted and an entry can hold another
 * service's credentials, so an object or array found there is withheld
 * (null), never copied into the finding.
 */
function malformedListEvidence(raw: unknown): Evidence {
  let path = 'server.settings.pipedProviders'
  let value = raw
  if (Array.isArray(raw)) {
    const at = raw.findIndex((entry) => !isPipedProvider(entry))
    path += `.${at}`
    value = raw[at]
  }
  return {
    path,
    value: withheldUnlessScalar(value),
    file: 'settings.json'
  }
}

/**
 * One evidence entry per connection id, each at its own path, so every value
 * is the one observed there. An empty list is shown as itself; an absent list
 * has no path to show, nor does an entry with no id, so both are left out.
 * An id that is an object or array is withheld (null), for the reason
 * `malformedListEvidence` gives.
 */
function connectionIdsEvidence(
  providers: PipedProvider[],
  raw: unknown
): Evidence[] {
  if (raw === undefined) return []
  if (providers.length === 0) {
    return [
      {
        path: 'server.settings.pipedProviders',
        value: [],
        file: 'settings.json'
      }
    ]
  }
  return providers.flatMap((provider, at) =>
    provider.id === undefined
      ? []
      : [
          {
            path: `server.settings.pipedProviders.${at}.id`,
            value: withheldUnlessScalar(provider.id),
            file: 'settings.json'
          }
        ]
  )
}

/** Only an explicit `false`: without the key a plugin may be on by default. */
function isPluginOff(plugin: unknown): boolean {
  return isObject(plugin) && plugin.enabled === false
}

/** `info`, or the rule's own severity when the watch stops others. */
function softUnlessStopping(stopped: string[]): { severity?: 'info' } {
  return stopped.length === 0 ? { severity: 'info' } : {}
}

/** What a dead watch in last place does to the others; '' when it stops none. */
function stoppedDetail(stopped: string[]): string {
  if (stopped.length === 0) return ''
  const names = stopped.map((id) => `"${id}"`).join(', ')
  return (
    ' It also stops other watches: once started, healthcheck 1.1.1 keeps ' +
    'checking only the last enabled watch in its config file, and this is ' +
    `the last one. So ${names} got one check at start-up and none since, ` +
    'and will raise no alarm if the data stops. With this watch gone, the ' +
    'checks move to the last one left, and only to that one.'
  )
}

function pluginOffFinding(
  id: string,
  stopped: string[],
  watchEvidenceOf: (id: string) => Evidence
): RuleFinding {
  return {
    title: `Healthcheck watches "${id}", a plugin that is switched off`,
    detail:
      `signalk-healthcheck is set to watch "${id}", which is a ` +
      'plugin, not a data connection, and that plugin is disabled. ' +
      'The server does not start a disabled plugin, so it sends no ' +
      'data and has no statistics, and healthcheck skips the watch ' +
      'without raising anything. If the plugin is off on purpose, the ' +
      'watch can never fire; if it was meant to be on, nothing is ' +
      'watching it.' +
      stoppedDetail(stopped),
    evidence: [
      watchEvidenceOf(id),
      ...stopped.map(watchEvidenceOf),
      {
        path: `server.pluginConfig.${id}.enabled`,
        value: false,
        file: `plugin-config-data/${id}.json`
      }
    ],
    ...softUnlessStopping(stopped),
    remediation: {
      kind: 'manual',
      description:
        `Either turn the "${id}" plugin back on under Server → ` +
        'Plugin Config, or remove its watch. The Providers form in ' +
        'SignalK Healthcheck lists only data connections, so delete ' +
        `the "${id}" entry from ${CONFIG_FILE} by hand.`
    }
  }
}

export const danglingProviderReference: Rule = {
  id: 'plugin/dangling-provider-reference',
  description:
    'signalk-healthcheck watches a data connection that is not in settings.json, so the watch never fires',
  defaultSeverity: 'warn',
  provenance: 'convention',

  evaluate(snapshot: Snapshot): RuleFinding[] {
    const plugins = snapshot.server.pluginConfig
    if (!isObject(plugins)) return []

    const watchFlags = enabledWatchesOf(plugins[PLUGIN_ID])
    const watches = [...watchFlags.keys()]
    if (watches.length === 0) return []
    const watchEvidenceOf = (id: string): Evidence =>
      watchEvidence(id, watchFlags.get(id))

    const providers = pipedProvidersOf(snapshot)
    // Duplicate ids: prefer an enabled entry, so a disabled first one
    // does not hide a live second one.
    const connectionOf = (id: string) => {
      const matches = (providers ?? [])
        .map((entry, at) => ({ entry, at }))
        .filter(({ entry }) => entry.id === id)
      return matches.find(({ entry }) => isEnabled(entry)) ?? matches[0]
    }
    const couldWork = (id: string): boolean => {
      const connection = connectionOf(id)
      if (connection !== undefined) return isEnabled(connection.entry)
      return (
        isServerSource(id) ||
        (Object.hasOwn(plugins, id) && !isPluginOff(plugins[id]))
      )
    }
    // Only for a dead id: the working watches it stops by being last. With
    // settings.json unreadable, a watch that cannot be checked is not counted.
    const stoppedBy = (id: string): string[] =>
      id === watches.at(-1) ? watches.filter(couldWork) : []

    if (providers === null) {
      const settings = snapshot.server.settings
      // Ids that need no connection lookup are not unchecked.
      const unchecked = watches.filter(
        (id) => !isServerSource(id) && !Object.hasOwn(plugins, id)
      )
      const pluginsOff = watches
        .filter((id) => !isServerSource(id) && isPluginOff(plugins[id]))
        .map((id) => pluginOffFinding(id, stoppedBy(id), watchEvidenceOf))
      if (unchecked.length === 0) return pluginsOff
      return [
        ...pluginsOff,
        {
          title: 'Cannot check which data connections healthcheck watches',
          detail:
            'signalk-healthcheck is watching data connections ' +
            `(${unchecked.join(', ')}), but settings.json is missing or its ` +
            'connection list is unreadable, so this check cannot tell ' +
            'whether those connections exist. A watch on a connection that ' +
            'is not there never raises an alarm, and nothing else will say so.',
          evidence: [
            settings === null
              ? { path: 'server.settings', value: null }
              : malformedListEvidence(settings.pipedProviders),
            ...unchecked.map(watchEvidenceOf)
          ],
          severity: 'info'
        }
      ]
    }

    const findings: RuleFinding[] = []
    for (const id of watches) {
      const connection = connectionOf(id)
      const stopped = stoppedBy(id)

      if (connection === undefined) {
        if (isServerSource(id)) continue
        if (Object.hasOwn(plugins, id)) {
          if (isPluginOff(plugins[id])) {
            findings.push(pluginOffFinding(id, stopped, watchEvidenceOf))
          }
          continue
        }
        findings.push({
          title: `Healthcheck watches "${id}", which is not a data connection`,
          detail:
            `signalk-healthcheck is set to watch the data connection "${id}", ` +
            'but no connection with that id exists in settings.json. The ' +
            'plugin finds no statistics for it, writes an error to the ' +
            'server log and moves on: it never counts a failure, never ' +
            'raises a notification and never sends an email. ' +
            'The watch looks configured and will stay silent however dead ' +
            'the instruments behind it are. This usually means the ' +
            'connection was renamed or removed after the watch was set up.' +
            stoppedDetail(stopped),
          evidence: [
            watchEvidenceOf(id),
            ...stopped.map(watchEvidenceOf),
            ...connectionIdsEvidence(
              providers,
              snapshot.server.settings?.pipedProviders
            )
          ],
          remediation: {
            kind: 'manual',
            description:
              'In Server → Plugin Config → SignalK Healthcheck, open ' +
              'Providers, which lists only the connections that exist, and ' +
              'enable the watch on the one you meant. The stale ' +
              `"${id}" entry is not listed there; if it is still in ` +
              `${CONFIG_FILE} after saving, remove it by hand.`
          }
        })
        continue
      }

      if (!isEnabled(connection.entry)) {
        findings.push({
          title: `Healthcheck watches "${id}", a data connection that is switched off`,
          detail:
            `signalk-healthcheck is set to watch "${id}", but that ` +
            'connection is disabled in settings.json. The server does not ' +
            'start a disabled connection, so it has no statistics, and the ' +
            'plugin skips the watch without raising anything. If the ' +
            'connection is off on purpose, the watch can never fire; if it ' +
            'was meant to be on, nothing is watching it.' +
            stoppedDetail(stopped),
          evidence: [
            watchEvidenceOf(id),
            ...stopped.map(watchEvidenceOf),
            {
              path: `server.settings.pipedProviders.${connection.at}.enabled`,
              value: false,
              file: 'settings.json'
            }
          ],
          ...softUnlessStopping(stopped),
          remediation: {
            kind: 'manual',
            description:
              `Either turn "${id}" back on under Server → Data Connections, ` +
              'or turn its watch off in Server → Plugin Config → SignalK ' +
              'Healthcheck → Providers.'
          }
        })
      }
    }
    return findings
  }
}
