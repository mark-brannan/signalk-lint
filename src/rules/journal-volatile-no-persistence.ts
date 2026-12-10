/**
 * Rule: host/journal-volatile-no-persistence
 *
 * A boat computer that hangs gets power-cycled, and the first question
 * afterwards is what it was doing -- `journalctl -b -1`. With a volatile
 * journal the answer is nothing: the log lived in RAM and died with the
 * boot. Raspberry Pi OS ships exactly that, a vendor drop-in setting
 * Storage=volatile to spare the SD card. The boat this rule comes from sat
 * hung for 3.5 hours and had no log of any of it; a persistence drop-in had
 * been written, but journald only acts on it after a restart and flush.
 *
 * So the rule checks the outcome -- is this boot's journal reaching disk --
 * rather than any one setting (journald.conf(5) for the semantics):
 *   - Storage=volatile keeps it in RAM whatever /var/log/journal holds.
 *   - Any other value with /var/log/journal absent means nothing is on disk:
 *     auto stays volatile without the directory, and persistent creates it
 *     at the first flush, so its absence is a setting not yet acted on.
 *     That holds whatever the compiled default is, so none is assumed.
 *   - Storage=none is someone deciding to keep no journal at all; silent.
 * A hand-made /var/log/journal that journald has not flushed into yet reads
 * as fine -- a miss, never a false accusation.
 *
 * No journald config read at all is reported as not evaluated: the files
 * that decide this were invisible to the capture.
 *
 * Provenance: opinion. What each Storage= value does is documented; that a
 * boat should keep its journal across reboots, against the SD-card wear
 * Pi OS is guarding, is our judgement.
 */
import { Rule, RuleFinding, Snapshot } from '../types.js'
import { journaldOf } from './host-facts.js'

const REFERENCES = [
  'https://www.freedesktop.org/software/systemd/man/latest/journald.conf.html#Storage='
]

export const journalVolatileNoPersistence: Rule = {
  id: 'host/journal-volatile-no-persistence',
  description:
    'The journal is not kept on disk, so a hang leaves no log once the boat computer is restarted',
  defaultSeverity: 'warn',
  provenance: 'opinion',
  hostFacts: ['journald'],

  evaluate(snapshot: Snapshot): RuleFinding[] {
    const journald = journaldOf(snapshot)
    if (journald === null) return []

    if (journald.files.length === 0) {
      return [
        {
          title: 'Could not read any journald configuration',
          detail:
            'No journald.conf or conf.d drop-in was readable in this capture, ' +
            'so whether the journal survives a reboot was not checked. ' +
            'Treat this as unknown, not as a pass.',
          evidence: [{ path: 'host.journald.files', value: [] }],
          severity: 'info',
          remediation: {
            kind: 'manual',
            description:
              'Run journalctl --list-boots on the boat computer. One boot ' +
              'listed after a reboot means earlier boots were not kept.'
          },
          references: REFERENCES
        }
      ]
    }

    if (journald.storage === 'none') return []
    const volatile = journald.storage === 'volatile'
    if (!volatile && journald.persistentJournalDir) return []

    return [
      {
        title: 'The journal is not kept across reboots',
        detail:
          (volatile
            ? 'The journald configuration (' +
              journald.files.join(', ') +
              ') ends up at Storage=volatile, so the journal lives in RAM ' +
              'only. '
            : '/var/log/journal does not exist, so the journal is not ' +
              'being written to disk. If Storage=persistent was set ' +
              'recently, journald has not been restarted since. ') +
          'When the boat computer hangs and is power-cycled, the log of ' +
          'what it was doing goes with it: journalctl -b -1 comes back ' +
          'empty, and the hang cannot be diagnosed afterwards.',
        evidence: [
          {
            path: 'host.journald',
            value: {
              storage: journald.storage,
              persistentJournalDir: journald.persistentJournalDir
            }
          }
        ],
        remediation: {
          kind: 'manual',
          description:
            'Create /etc/systemd/journald.conf.d/60-persistent.conf with ' +
            '[Journal] and Storage=persistent -- a name sorting after any ' +
            'vendor drop-in, such as Pi OS 40-rpi-volatile-storage.conf -- ' +
            'then run systemctl restart systemd-journald. /var/log/journal ' +
            'should then exist. Set SystemMaxUse there too, so the journal ' +
            'cannot crowd the SD card.'
        },
        references: REFERENCES
      }
    ]
  }
}
