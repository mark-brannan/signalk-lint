/**
 * Rule: host/undervoltage-latched
 *
 * A Raspberry Pi on a supply that sags under load does not say so where
 * anyone is looking. The installs this rule comes from had a bench supply
 * with no USB-PD negotiation and a Pi run straight off the NMEA 2000 bus: the
 * board dropped off the network mid-download at almost no load, with no OOM
 * and no panic, and the journal simply stopped. The firmware had seen it
 * coming -- it latches an under-voltage bit whenever the supply dips.
 *
 * The bit is read from the kernel's rpi_volt sensor (see the rpiHealth
 * collector for why not get_throttled or vcgencmd). The kernel polls the
 * firmware every two seconds and clears the latch as it reads, so a set bit
 * means "under-voltage in the last few seconds of this capture", and a clear
 * one says nothing about earlier in this boot. The kernel log covers that: the
 * driver writes a line each time the supply dips, and the collector counts
 * them. A log that could not be read, or has lost its early lines, can only
 * make the check miss a sag; it cannot accuse a good supply.
 *
 * Off a Pi -- including a capture too old to have looked -- the rule is
 * silent: no reading is not evidence of a good supply, but there is also no
 * Pi supply to warn about. On a Pi whose kernel has no rpi_volt sensor and no
 * logged dip, it says at info that the check did not run. An unreadable log
 * beside a working sensor is not reported: most containers look like that.
 *
 * Provenance: documented. What the under-voltage bit means is the Raspberry
 * Pi firmware's own definition, and the kernel driver's.
 */
import { Remediation, Rule, RuleFinding, Snapshot } from '../types.js'
import { rpiHealthOf } from './host-facts.js'

const REFERENCES = [
  'https://www.raspberrypi.com/documentation/computers/raspberry-pi.html#power-supply-warnings',
  'https://www.raspberrypi.com/documentation/computers/os.html#vcgencmd'
]

const REMEDIATION: Remediation = {
  kind: 'manual',
  description:
    'Feed the Pi from a supply rated for the model and everything ' +
    'plugged into its USB ports, over a short, heavy cable. On a ' +
    'boat, use a dedicated 12 V to 5 V converter rather than a ' +
    'socket adapter or the NMEA 2000 bus. After a reboot and a ' +
    'spell under load, journalctl -k should show no ' +
    '"Undervoltage detected!" line.'
}

const CONSEQUENCE =
  ' Under load it gets worse. A short-powered Pi can corrupt its SD card, ' +
  'or reset or drop off the network with no OOM, no panic and a journal ' +
  'that just stops, so the failure looks like anything but the power supply.'

export const undervoltageLatched: Rule = {
  id: 'host/undervoltage-latched',
  description:
    'The Raspberry Pi reports under-voltage, now or earlier this boot: the power supply sags below what the board needs',
  defaultSeverity: 'warn',
  provenance: 'documented',

  evaluate(snapshot: Snapshot): RuleFinding[] {
    const rpi = rpiHealthOf(snapshot)
    if (rpi === null) return []

    const evidence = [{ path: 'host.rpiHealth', value: rpi }]
    const events = rpi.underVoltageEvents ?? 0

    if (rpi.underVoltage !== true && events > 0) {
      return [
        {
          title: 'The Raspberry Pi has been short of power since it booted',
          detail:
            'The kernel log on this Raspberry Pi' +
            (rpi.model === null ? '' : ` (${rpi.model})`) +
            ` records under-voltage ${events === 1 ? 'once' : `${events} times`}` +
            ' this boot: the supply dropped below about 4.63 V.' +
            CONSEQUENCE,
          evidence,
          remediation: REMEDIATION,
          references: REFERENCES
        }
      ]
    }

    if (rpi.underVoltage === false) return []

    if (rpi.underVoltage === null) {
      return [
        {
          severity: 'info',
          title: 'Could not read the Raspberry Pi under-voltage sensor',
          detail:
            'This is a Raspberry Pi' +
            (rpi.model === null ? '' : ` (${rpi.model})`) +
            ', but the kernel exposes no readable rpi_volt sensor, so this ' +
            'capture cannot say whether the supply is holding up. A Pi on a ' +
            'weak supply resets or drops off the network under load with ' +
            'nothing in the log to say why.',
          evidence,
          remediation: {
            kind: 'manual',
            description:
              'Run vcgencmd get_throttled on the Pi itself, under load. ' +
              'Bit 0x1 or 0x10000 set means the supply has sagged. A clear ' +
              'reading is not proof of a good supply: whether something ' +
              'else on the Pi resets those bits has not been checked.'
          },
          references: REFERENCES
        }
      ]
    }

    return [
      {
        title: 'The Raspberry Pi is short of power',
        detail:
          'The firmware on this Raspberry Pi' +
          (rpi.model === null ? '' : ` (${rpi.model})`) +
          ' flagged under-voltage within the few seconds before this ' +
          'capture: the supply dropped below about 4.63 V.' +
          CONSEQUENCE,
        evidence,
        remediation: REMEDIATION,
        references: REFERENCES
      }
    ]
  }
}
