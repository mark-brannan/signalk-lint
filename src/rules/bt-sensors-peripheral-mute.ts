/**
 * Rule: plugin/bt-sensors-peripheral-mute
 *
 * bt-sensors-plugin-sk (plugin id "bt-sensors-plugin-sk") can connect to a
 * peripheral, decode it, and still publish nothing, with no error anywhere.
 * Two configurations do it. Verified against the plugin's source at 1.3.7:
 *
 * 1. No paths. `BTSensor.activate` subscribes through `initPaths`, which walks
 *    the class's known tags and wires up only those with an entry in the
 *    peripheral's `paths`. Nothing fills in defaults at runtime -- the
 *    `.default` paths a class declares live in its config schema, so they reach
 *    the file only if the config form saved them. An empty or absent `paths`
 *    leaves every decoded value with no listener.
 *
 * 2. A poll-only class with no poll frequency. `activateGATT` runs
 *    `initGATTInterval` when `this.pollFreq` is truthy and
 *    `initGATTNotifications` otherwise. For the classes in POLL_ONLY_CLASSES the
 *    latter is an empty method: the GATT connection opens and nothing ever asks
 *    the device for data. Both listed classes override `usingGATT()` to return
 *    true, so `useGATT: false` does not route them around this. `pollFreq`
 *    reaches the sensor by `Object.assign(this, params)` then
 *    `Object.assign(this, gattParams)` in the BTSensor constructor, so either
 *    object can carry it, gattParams last. Classes that declare `pollFreq` as a
 *    class field (JikongBMS, SensorPush, the Renogy family) are not listed: that
 *    field initialises after the constructor's assign and always wins, so they
 *    poll at their own default whatever the config says.
 *
 * The list is an allowlist of verified poll-only classes, not a denylist of
 * notification ones, so a class this rule has not read is never accused.
 *
 * Only `active: true` peripherals are checked; the plugin treats anything
 * falsy as dormant and never activates it. A peripheral with no `sensorClass`
 * is skipped too: its class is identified at runtime and cannot be known here.
 *
 * Provenance: convention. Not in the Signal K spec -- specific, verified
 * knowledge of one plugin's activation path, like
 * plugin/bt-sensors-scan-starvation beside it.
 */
import { isObject } from '../is-object.js'
import { Evidence, Rule, RuleFinding, Snapshot } from '../types.js'

const PLUGIN_ID = 'bt-sensors-plugin-sk'
const CONFIG_FILE = `plugin-config-data/${PLUGIN_ID}.json`
const BASE = `server.pluginConfig.${PLUGIN_ID}.configuration.peripherals`

/** Classes whose initGATTNotifications is empty and that declare no pollFreq. */
const POLL_ONLY_CLASSES: ReadonlySet<string> = new Set([
  'JBDBMS',
  'HumsienkBMS'
])

function hasPaths(paths: unknown): boolean {
  return (
    isObject(paths) &&
    Object.values(paths).some((p) => typeof p === 'string' && p !== '')
  )
}

/** Where the effective pollFreq came from, and what it is. */
function pollFreqOf(peripheral: Record<string, unknown>): Evidence {
  const gatt = peripheral.gattParams
  if (isObject(gatt) && 'pollFreq' in gatt) {
    return { path: 'gattParams.pollFreq', value: gatt.pollFreq ?? null }
  }
  const params = peripheral.params
  if (isObject(params) && 'pollFreq' in params) {
    return { path: 'params.pollFreq', value: params.pollFreq ?? null }
  }
  // Absent: point at where the plugin's config form puts it, or at the
  // deepest part of that which exists, so the evidence path resolves.
  return isObject(gatt)
    ? { path: 'gattParams.pollFreq', value: null }
    : { path: 'gattParams', value: null }
}

export const btSensorsPeripheralMute: Rule = {
  id: 'plugin/bt-sensors-peripheral-mute',
  description:
    'An active bt-sensors-plugin-sk peripheral is configured so that it publishes nothing',
  defaultSeverity: 'warn',
  provenance: 'convention',

  evaluate(snapshot: Snapshot): RuleFinding[] {
    const plugins = snapshot.server.pluginConfig
    if (!isObject(plugins)) return []

    const plugin = plugins[PLUGIN_ID]
    if (!isObject(plugin) || plugin.enabled !== true) return []
    if (!isObject(plugin.configuration)) return []

    const peripherals = plugin.configuration.peripherals
    if (!Array.isArray(peripherals)) return []

    const findings: RuleFinding[] = []
    peripherals.forEach((peripheral: unknown, i) => {
      if (!isObject(peripheral) || peripheral.active !== true) return
      const params = isObject(peripheral.params) ? peripheral.params : {}
      const sensorClass = params.sensorClass
      if (typeof sensorClass !== 'string' || sensorClass === '') return

      const name =
        typeof params.name === 'string' && params.name !== ''
          ? params.name
          : typeof peripheral.mac_address === 'string'
            ? peripheral.mac_address
            : `peripheral ${i}`

      const evidence: Evidence[] = []
      const causes: string[] = []
      const fixes: string[] = []

      if (!hasPaths(peripheral.paths)) {
        evidence.push({
          path: `${BASE}.${i}.paths`,
          value: peripheral.paths ?? null,
          file: CONFIG_FILE
        })
        causes.push(
          'it has no Signal K paths filled in, and the plugin only publishes ' +
            'a value that has a path to go to'
        )
        fixes.push(
          'Fill in the Signal K paths for the values you want; the form ' +
            'offers a default for each.'
        )
      }

      const pollFreq = pollFreqOf(peripheral)
      // Truthiness, as the plugin tests it: 0, '' and null all mean "notify".
      if (POLL_ONLY_CLASSES.has(sensorClass) && !pollFreq.value) {
        evidence.push({
          path: `${BASE}.${i}.${pollFreq.path}`,
          value: pollFreq.value,
          file: CONFIG_FILE
        })
        causes.push(
          `its ${sensorClass} driver only reads the device when polled, and ` +
            'no polling frequency is set, so the plugin connects and never asks'
        )
        fixes.push(
          'Under the GATT parameters, set "Polling frequency in seconds" to a ' +
            'non-zero value, such as 30.'
        )
      }

      if (evidence.length === 0) return

      findings.push({
        title: `Bluetooth sensor "${name}" is set up to publish nothing`,
        detail:
          `bt-sensors-plugin-sk has "${name}" (${sensorClass}) switched on, ` +
          `but ${causes.join('; and ')}. Even when the plugin connects to it, ` +
          'no value reaches Signal K and nothing reports an error -- on a ' +
          'battery monitor, an empty electrical.batteries with nothing to ' +
          'say why.',
        evidence,
        remediation: {
          kind: 'manual',
          description:
            `In Server → Plugin Config → BT Sensors, open "${name}". ` +
            fixes.join(' ')
        }
      })
    })
    return findings
  }
}
