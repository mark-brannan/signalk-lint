/**
 * Rule: plugin/healthcheck-last-watch-only
 *
 * signalk-healthcheck keeps checking only one data connection, however many
 * it is set to watch. index.js at 1.1.1, in plugin.start:
 *
 *   for (var providerId in providers) {
 *     if (providers[providerId].enabled) {
 *       var provider = providers[providerId]
 *       providerCheck(provider)
 *       providerTimers.push(setInterval(function() {
 *         providerCheck(provider) }, ...)) } }
 *
 * `var provider` is one variable for the whole function, so every timer checks
 * whatever the loop left in it: the last enabled watch in the config file. The
 * others are checked once at start-up and never again, with no message.
 *
 * A dead watch in last place is plugin/dangling-provider-reference's finding,
 * and it names the watches that one stops; this rule stays silent then, and
 * takes the case where the last watch works and so nothing else looks wrong.
 *
 * With settings.json unreadable a connection watch cannot be told live from
 * dead. It is named all the same: no watch but the last is checked either way.
 *
 * Retire this rule once a signalk-healthcheck release fixes the bug.
 *
 * Provenance: convention, as for the sibling rule: verified in one plugin's
 * source, stated in no specification.
 */
import { Rule, RuleFinding, Snapshot } from '../types.js'
import { isObject } from '../is-object.js'
import { pipedProvidersOf } from './piped-providers.js'
import {
  couldWork,
  enabledWatchesOf,
  isPluginOff,
  PLUGIN_ID,
  watchEvidence
} from './healthcheck-watches.js'

export const healthcheckLastWatchOnly: Rule = {
  id: 'plugin/healthcheck-last-watch-only',
  description:
    'signalk-healthcheck has two or more watches and keeps checking only the last one',
  defaultSeverity: 'warn',
  provenance: 'convention',

  evaluate(snapshot: Snapshot): RuleFinding[] {
    const plugins = snapshot.server.pluginConfig
    if (!isObject(plugins)) return []

    const watches = enabledWatchesOf(plugins[PLUGIN_ID])
    const providers = pipedProvidersOf(snapshot)
    // Unreadable settings leave only a switched-off plugin known to be dead.
    const isLive = (id: string): boolean =>
      providers === null
        ? !isPluginOff(plugins[id])
        : couldWork(providers, plugins, id)

    const ids = [...watches.keys()]
    const last = ids.at(-1)
    if (last === undefined || !isLive(last)) return []

    const unchecked = ids.slice(0, -1).filter(isLive)
    if (unchecked.length === 0) return []
    const names = unchecked.map((id) => `"${id}"`).join(', ')

    return [
      {
        title: `Healthcheck keeps checking only "${last}", not ${names}`,
        detail:
          'signalk-healthcheck has a bug (verified at 1.1.1, the latest ' +
          'release): after start-up it keeps ' +
          'checking only the last enabled watch in its config file, which ' +
          `here is "${last}". ${names} got one check at start-up and none ` +
          'since. If that data stops, no alarm is raised and nothing says ' +
          'the watch is not running.',
        evidence: [...unchecked, last].map((id) =>
          watchEvidence(id, watches.get(id))
        ),
        remediation: {
          kind: 'manual',
          description:
            'To have every watch checked, open index.js of the ' +
            'signalk-healthcheck package (under node_modules in the Signal K ' +
            'config directory), change "var provider = ' +
            'providers[providerId]" to "let provider = ' +
            'providers[providerId]", and restart the server. An update or ' +
            'reinstall of the plugin undoes the edit, and this check cannot ' +
            'see the edit: set plugin/healthcheck-last-watch-only to off ' +
            'once it is made, and back on after every update or reinstall. ' +
            'Without the edit only one watch can work: turn the others ' +
            'off, so the config shows what is really checked.'
        }
      }
    ]
  }
}
