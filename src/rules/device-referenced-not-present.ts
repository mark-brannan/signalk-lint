/**
 * Rule: host/device-referenced-not-present
 *
 * An enabled NMEA 2000 connection names a CAN interface this machine does
 * not have. Signal K retries the open every few seconds and logs an error
 * each time, and from the dashboard an absent interface fails exactly like a
 * broken instrument: no data, a red connection, every symptom pointing at
 * the bus. The usual causes are a CAN HAT that is not fitted, its device-tree
 * overlay or kernel module not loaded, or the interface renamed.
 *
 * This is the inverse of host/can-bus-without-provider: that rule has a bus
 * and no reader, this one has a reader and no bus.
 *
 * What legitimately looks like this and must not fire:
 *   - a bench or CI box running a `vcan` shim under the same name. The shim
 *     shows in /sys/class/net like any interface, so it counts as present.
 *   - a disabled connection: saved config that is not running opens nothing.
 *   - an interface that exists but is down. That is a different fault, and
 *     not this rule's claim.
 *   - a machine with no CAN hardware on purpose. There is no declaration for
 *     that in the snapshot; the rule's own `off` setting is it.
 *
 * Only CAN interfaces are checked: serial and i2c devices need a device
 * inventory the collector does not capture yet. Telling "no hardware fitted"
 * from "misconfigured" needs the boot overlay and module list too, so the
 * finding names both rather than guessing.
 *
 * Signal K inside a container without host networking sees its own network
 * namespace, not the boat's interfaces. The rule cannot tell, so the finding
 * says so.
 *
 * Transport names and the can0 default verified in signalk-server
 * packages/streams/src/simple.ts and canboatjs lib/canbus.ts.
 */
import { Rule, RuleFinding, Snapshot } from '../types.js'
import { networkInterfacesOf } from './host-facts.js'
import {
  PipedProvider,
  isEnabled,
  pipedProvidersOf
} from './piped-providers.js'

/**
 * canboatjs opens `options.canDevice || 'can0'`, so an empty or absent
 * interface on this transport is can0, not "any".
 */
const CANBOATJS = 'canbus-canboatjs'
/** `candump <interface>`; with no interface the command is broken anyway. */
const CANDUMP = 'canbus'

/** The CAN interfaces an enabled provider will try to open. */
function canInterfacesOf(provider: PipedProvider): string[] {
  if (!isEnabled(provider)) return []
  const names: string[] = []
  for (const element of provider.pipeElements ?? []) {
    if (element.options?.type !== 'NMEA2000') continue
    const sub = element.options.subOptions
    if (typeof sub !== 'object' || sub === null) continue
    const name = typeof sub.interface === 'string' ? sub.interface : ''
    if (sub.type === CANBOATJS) names.push(name === '' ? 'can0' : name)
    else if (sub.type === CANDUMP && name !== '') names.push(name)
  }
  return names
}

export const deviceReferencedNotPresent: Rule = {
  id: 'host/device-referenced-not-present',
  description:
    'An enabled NMEA 2000 connection names a CAN interface this machine does not have',
  defaultSeverity: 'warn',
  provenance: 'convention',
  hostFacts: ['network'],

  evaluate(snapshot: Snapshot): RuleFinding[] {
    const interfaces = networkInterfacesOf(snapshot)
    if (interfaces === null) return []
    // Unreadable settings.json means no connection can be said to name
    // anything; absence here is not itself suspicious.
    const providers = pipedProvidersOf(snapshot)
    if (providers === null) return []

    const present = interfaces.map((iface) => iface.name)
    const findings: RuleFinding[] = []
    for (const provider of providers) {
      const id =
        typeof provider.id === 'string' ? provider.id : '(unnamed connection)'
      for (const name of new Set(canInterfacesOf(provider))) {
        if (present.includes(name)) continue
        findings.push({
          title: `Connection ${id} reads ${name}, which this machine does not have`,
          detail:
            `The NMEA 2000 connection ${id} is enabled and reads the CAN ` +
            `interface ${name}, but no interface by that name existed when ` +
            'this snapshot was captured. Signal K keeps retrying and logging ' +
            'errors, and the dashboard shows what a dead bus would: no data ' +
            'from anything on it. Either the CAN hardware is not fitted, or ' +
            'it is fitted and the system is not bringing it up (overlay not ' +
            'enabled in config.txt, module not loaded, interface renamed). ' +
            'If this machine deliberately has no CAN bus, disable the ' +
            'connection or turn this rule off. If Signal K runs in a ' +
            'container without host networking, the interface may exist on ' +
            'the host and simply be invisible from inside.',
          evidence: [
            {
              path: 'server.settings.pipedProviders',
              value: { id, interface: name },
              file: 'settings.json'
            },
            { path: 'host.network', value: present }
          ],
          remediation: {
            kind: 'manual',
            description:
              `Run \`ip link show ${name}\`. If it is missing, check the CAN ` +
              'HAT is seated, its dtoverlay line is in /boot/firmware/' +
              'config.txt, and `dmesg | grep -i can` shows the driver; then ' +
              'bring the interface up. If there is no CAN hardware here, ' +
              `disable ${id} under Server → Data Connections.`
          }
        })
      }
    }
    return findings
  }
}
