import { describe, expect, it } from 'vitest'
import { mkdir, mkdtemp, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import {
  ARPHRD_CAN,
  ExecFn,
  collectHostFacts,
  parseTimespanSec
} from '../src/collect/host.js'

/** A fake machine: paths relative to a root, written as a fixture tree. */
async function fakeRoot(files: Record<string, string>): Promise<string> {
  const root = await mkdtemp(join(tmpdir(), 'sk-lint-host-'))
  for (const [rel, contents] of Object.entries(files)) {
    await mkdir(dirname(join(root, rel)), { recursive: true })
    await writeFile(join(root, rel), contents)
  }
  return root
}

const noExec: ExecFn = () => Promise.resolve(null)

function opts(root: string, exec: ExecFn = noExec) {
  return { root, home: null, platform: 'linux', exec }
}

describe('collectHostFacts()', () => {
  it('is null off Linux -- these paths are Linux conventions', async () => {
    const facts = await collectHostFacts({
      root: await fakeRoot({}),
      platform: 'darwin',
      exec: noExec
    })
    expect(facts).toBeNull()
  })

  it('degrades each group to null independently on an empty machine', async () => {
    const facts = await collectHostFacts(opts(await fakeRoot({})))
    expect(facts).not.toBeNull()
    expect(facts!.network).toBeNull()
    expect(facts!.gpsd).toBeNull()
    expect(facts!.systemdDropins).toBeNull()
    expect(facts!.drm).toBeNull()
    expect(facts!.time).toBeNull()
    expect(facts!.watchdog).toBeNull()
  })

  it('reads CAN interface state from /sys/class/net', async () => {
    const root = await fakeRoot({
      'sys/class/net/can0/type': `${ARPHRD_CAN}\n`,
      'sys/class/net/can0/flags': '0x1c1\n',
      'sys/class/net/can0/operstate': 'unknown\n',
      'sys/class/net/eth0/type': '1\n',
      'sys/class/net/eth0/flags': '0x1002\n',
      'sys/class/net/eth0/operstate': 'down\n'
    })
    const facts = await collectHostFacts(opts(root))
    expect(facts!.network).toEqual([
      { name: 'can0', type: ARPHRD_CAN, up: true, operstate: 'unknown' },
      { name: 'eth0', type: 1, up: false, operstate: 'down' }
    ])
  })

  it('captures gpsd devices with their existence at capture time', async () => {
    const root = await fakeRoot({
      'etc/default/gpsd':
        '# comment\nSTART_DAEMON="true"\nDEVICES="/dev/ttyACM0 /dev/gps0"\n',
      'dev/ttyACM0': ''
    })
    const facts = await collectHostFacts(opts(root))
    expect(facts!.gpsd).toEqual({
      file: '/etc/default/gpsd',
      devices: [
        { path: '/dev/ttyACM0', exists: true },
        { path: '/dev/gps0', exists: false }
      ]
    })
  })

  it('captures systemd drop-ins with their unit and lines', async () => {
    const root = await fakeRoot({
      'etc/systemd/system/signalk.service.d/override.conf':
        'Restart=always\n[Service]\nWatchdogSec=30\n'
    })
    const facts = await collectHostFacts(opts(root))
    expect(facts!.systemdDropins).toEqual([
      {
        unit: 'signalk.service',
        file: '/etc/systemd/system/signalk.service.d/override.conf',
        lines: ['Restart=always', '[Service]', 'WatchdogSec=30', '']
      }
    ])
  })

  it('redacts a credential nested in a quoted Environment= assignment', async () => {
    const root = await fakeRoot({
      'etc/systemd/system/signalk.service.d/override.conf':
        '[Service]\nEnvironment="MQTT_PASSWORD=hunter2"\n'
    })
    const facts = await collectHostFacts(opts(root))
    const lines = facts!.systemdDropins![0]!.lines
    expect(lines).toContain('Environment="MQTT_PASSWORD=[redacted]"')
    expect(JSON.stringify(lines)).not.toContain('hunter2')
  })

  it('redacts every credential in a multi-assignment Environment= line, keeping the rest', async () => {
    // systemd.exec(5): Environment= takes a space-separated list of
    // assignments, each independently quotable. A parser that only looked at
    // the first assignment either leaked a credential arriving second, or
    // dropped every assignment after the one it redacted.
    const root = await fakeRoot({
      'etc/systemd/system/signalk.service.d/override.conf':
        '[Service]\n' +
        'Environment="MQTT_PASSWORD=hunter2" MQTT_HOST=broker.local\n' +
        'Environment=MQTT_HOST=broker.local MQTT_PASSWORD=hunter2\n' +
        'Environment=MQTT_PASSWORD="hunter2 with spaces" MQTT_HOST=broker.local\n'
    })
    const facts = await collectHostFacts(opts(root))
    const lines = facts!.systemdDropins![0]!.lines
    expect(lines).toEqual([
      '[Service]',
      'Environment="MQTT_PASSWORD=[redacted]" MQTT_HOST=broker.local',
      'Environment=MQTT_HOST=broker.local MQTT_PASSWORD=[redacted]',
      'Environment=MQTT_PASSWORD="[redacted]" MQTT_HOST=broker.local',
      ''
    ])
    expect(JSON.stringify(lines)).not.toContain('hunter2')
  })

  it('does not let a systemd-escaped space or quote inside a value leak its tail', async () => {
    // systemd.syntax(7): a backslash escapes the next character, inside or
    // outside quotes -- an escaped space does not end the assignment, and an
    // escaped quote does not close it early. A tokenizer that didn't know
    // that treated the escape as the token's real boundary and left
    // everything after it -- the rest of the secret -- as a separate,
    // unredacted token.
    const root = await fakeRoot({
      'etc/systemd/system/signalk.service.d/override.conf':
        '[Service]\n' +
        'Environment=API_TOKEN=first\\ second\n' +
        'Environment=API_TOKEN="first\\"second"\n'
    })
    const facts = await collectHostFacts(opts(root))
    const lines = facts!.systemdDropins![0]!.lines
    expect(lines).toEqual([
      '[Service]',
      'Environment=API_TOKEN=[redacted]',
      'Environment=API_TOKEN="[redacted]"',
      ''
    ])
    expect(JSON.stringify(lines)).not.toContain('second')
  })

  it('collects cron tables and redacts credential-shaped assignments', async () => {
    const root = await fakeRoot({
      'etc/crontab': 'MQTT_PASSWORD=hunter2\n0 3 * * * root /sbin/reboot\n',
      'etc/cron.d/backup': '0 4 * * * pi /usr/local/bin/backup.sh\n'
    })
    const facts = await collectHostFacts(opts(root))
    expect(facts!.cron).toHaveLength(2)
    const serialized = JSON.stringify(facts!.cron)
    expect(serialized).not.toContain('hunter2')
    expect(facts!.cron![0]!.lines[1]).toBe('0 3 * * * root /sbin/reboot')
  })

  it('collects lxsession and user autostart files', async () => {
    const root = await fakeRoot({
      'etc/xdg/lxsession/LXDE-pi/autostart':
        '@lxpanel --profile LXDE-pi\n@chromium-browser --kiosk http://localhost:3000\n',
      'home/pi/.config/autostart/kiosk.desktop':
        '[Desktop Entry]\nExec=chromium-browser --kiosk\n'
    })
    const facts = await collectHostFacts({
      root,
      home: '/home/pi',
      platform: 'linux',
      exec: noExec
    })
    expect(facts!.autostart!.map((f) => f.file)).toEqual([
      '/etc/xdg/lxsession/LXDE-pi/autostart',
      '/home/pi/.config/autostart/kiosk.desktop'
    ])
  })

  it('reads DRM connector status, skipping the bare card devices', async () => {
    const root = await fakeRoot({
      'sys/class/drm/card1-HDMI-A-1/status': 'disconnected\n',
      'sys/class/drm/card1-HDMI-A-2/status': 'disconnected\n'
    })
    await mkdir(join(root, 'sys/class/drm/card1'), { recursive: true })
    const facts = await collectHostFacts(opts(root))
    expect(facts!.drm).toEqual([
      { connector: 'card1-HDMI-A-1', status: 'disconnected' },
      { connector: 'card1-HDMI-A-2', status: 'disconnected' }
    ])
  })

  it('parses timedatectl output into time sync facts', async () => {
    const exec: ExecFn = (cmd) =>
      Promise.resolve(
        cmd === 'timedatectl'
          ? 'Timezone=Etc/UTC\nNTP=yes\nNTPSynchronized=no\n'
          : null
      )
    const facts = await collectHostFacts(opts(await fakeRoot({}), exec))
    expect(facts!.time).toEqual({ ntp: true, ntpSynchronized: false })
  })

  it('combines systemd and /sys views of the watchdog, bare-microseconds form', async () => {
    const root = await fakeRoot({
      'sys/class/watchdog/watchdog0/timeout': '15\n'
    })
    const exec: ExecFn = (cmd) =>
      Promise.resolve(cmd === 'systemctl' ? '10000000\n' : null)
    const facts = await collectHostFacts(opts(root, exec))
    expect(facts!.watchdog).toEqual({
      runtimeWatchdogRaw: '10000000',
      runtimeWatchdogSec: 10,
      devices: [{ name: 'watchdog0', timeoutSec: 15 }]
    })
  })

  it('combines systemd and /sys views of the watchdog, pretty-timespan form', async () => {
    // Verified against symphony-pi's real systemctl: systemd 252 (Debian 12)
    // prints "30s" for RuntimeWatchdogUSec --value, not bare microseconds --
    // both forms are real, so both are covered.
    const root = await fakeRoot({
      'sys/class/watchdog/watchdog0/timeout': '30\n'
    })
    const exec: ExecFn = (cmd) =>
      Promise.resolve(cmd === 'systemctl' ? '30s\n' : null)
    const facts = await collectHostFacts(opts(root, exec))
    expect(facts!.watchdog).toEqual({
      runtimeWatchdogRaw: '30s',
      runtimeWatchdogSec: 30,
      devices: [{ name: 'watchdog0', timeoutSec: 30 }]
    })
  })

  it('keeps only explicit journald assignments, last file winning', async () => {
    const root = await fakeRoot({
      'etc/systemd/journald.conf': '[Journal]\n#SystemMaxUse=\nStorage=auto\n',
      'etc/systemd/journald.conf.d/size.conf': '[Journal]\nSystemMaxUse=200M\n',
      'var/log/journal/.keep': ''
    })
    const facts = await collectHostFacts(opts(root))
    expect(facts!.journald).toEqual({
      storage: 'auto',
      systemMaxUse: '200M',
      persistentJournalDir: true,
      files: [
        '/etc/systemd/journald.conf',
        '/etc/systemd/journald.conf.d/size.conf'
      ]
    })
  })

  it('treats a commented-out SystemMaxUse as not set', async () => {
    const root = await fakeRoot({
      'etc/systemd/journald.conf': '[Journal]\n#SystemMaxUse=4G\n'
    })
    const facts = await collectHostFacts(opts(root))
    expect(facts!.journald!.systemMaxUse).toBeNull()
    expect(facts!.journald!.persistentJournalDir).toBe(false)
  })

  it('sees a vendor journald drop-in under /usr/lib', async () => {
    const root = await fakeRoot({
      'etc/systemd/journald.conf': '[Journal]\n#Storage=auto\n',
      'usr/lib/systemd/journald.conf.d/40-rpi-volatile-storage.conf':
        '[Journal]\nStorage=volatile\n',
      'var/log/journal/.keep': ''
    })
    const facts = await collectHostFacts(opts(root))
    expect(facts!.journald!.storage).toBe('volatile')
    expect(facts!.journald!.files).toEqual([
      '/etc/systemd/journald.conf',
      '/usr/lib/systemd/journald.conf.d/40-rpi-volatile-storage.conf'
    ])
  })

  it('orders drop-ins by name across directories, /etc masking /usr/lib', async () => {
    const root = await fakeRoot({
      'usr/lib/systemd/journald.conf': '[Journal]\n',
      'usr/lib/systemd/journald.conf.d/40-volatile.conf':
        '[Journal]\nStorage=volatile\n',
      'usr/lib/systemd/journald.conf.d/70-size.conf':
        '[Journal]\nSystemMaxUse=4G\n',
      'etc/systemd/journald.conf.d/60-persistent.conf':
        '[Journal]\nStorage=persistent\n',
      'etc/systemd/journald.conf.d/70-size.conf':
        '[Journal]\nSystemMaxUse=200M\n'
    })
    const facts = await collectHostFacts(opts(root))
    expect(facts!.journald).toEqual({
      storage: 'persistent',
      systemMaxUse: '200M',
      persistentJournalDir: false,
      files: [
        '/usr/lib/systemd/journald.conf',
        '/usr/lib/systemd/journald.conf.d/40-volatile.conf',
        '/etc/systemd/journald.conf.d/60-persistent.conf',
        '/etc/systemd/journald.conf.d/70-size.conf'
      ]
    })
  })

  it('reads only the highest-priority main journald.conf', async () => {
    const root = await fakeRoot({
      'etc/systemd/journald.conf': '[Journal]\nStorage=persistent\n',
      'usr/lib/systemd/journald.conf': '[Journal]\nStorage=volatile\n'
    })
    const facts = await collectHostFacts(opts(root))
    expect(facts!.journald!.storage).toBe('persistent')
    expect(facts!.journald!.files).toEqual(['/etc/systemd/journald.conf'])
  })

  it('reads the Pi under-voltage alarm from the rpi_volt hwmon device', async () => {
    const root = await fakeRoot({
      'sys/firmware/devicetree/base/model': 'Raspberry Pi 4 Model B Rev 1.4\0',
      'sys/class/hwmon/hwmon0/name': 'cpu_thermal\n',
      'sys/class/hwmon/hwmon0/in0_lcrit_alarm': '1\n',
      'sys/class/hwmon/hwmon1/name': 'rpi_volt\n',
      'sys/class/hwmon/hwmon1/in0_lcrit_alarm': '1\n'
    })
    const facts = await collectHostFacts(opts(root))
    expect(facts!.rpiHealth).toEqual({
      model: 'Raspberry Pi 4 Model B Rev 1.4',
      hwmon: '/sys/class/hwmon/hwmon1',
      underVoltage: true,
      underVoltageEvents: null
    })
  })

  it('reads a clear alarm as a supply holding up', async () => {
    const root = await fakeRoot({
      'sys/class/hwmon/hwmon2/name': 'rpi_volt\n',
      'sys/class/hwmon/hwmon2/in0_lcrit_alarm': '0\n'
    })
    const facts = await collectHostFacts(opts(root))
    // No model: a container masks /sys/firmware, and rpi_volt alone marks a Pi.
    expect(facts!.rpiHealth).toEqual({
      model: null,
      hwmon: '/sys/class/hwmon/hwmon2',
      underVoltage: false,
      underVoltageEvents: null
    })
  })

  it('keeps a Pi with no rpi_volt sensor as a Pi it could not read', async () => {
    const root = await fakeRoot({
      'sys/firmware/devicetree/base/model': 'Raspberry Pi 5 Model B Rev 1.0\0',
      'sys/class/hwmon/hwmon0/name': 'cpu_thermal\n'
    })
    const facts = await collectHostFacts(opts(root))
    expect(facts!.rpiHealth).toEqual({
      model: 'Raspberry Pi 5 Model B Rev 1.0',
      hwmon: null,
      underVoltage: null,
      underVoltageEvents: null
    })
  })

  it('finds a Pi in a container with /sys masked, from /proc/cpuinfo', async () => {
    const root = await fakeRoot({
      'proc/cpuinfo':
        'processor\t: 0\nBogoMIPS\t: 108.00\n\n' +
        'Hardware\t: BCM2711\nModel\t\t: Raspberry Pi 4 Model B Rev 1.4\n'
    })
    const facts = await collectHostFacts(opts(root))
    expect(facts!.rpiHealth).toEqual({
      model: 'Raspberry Pi 4 Model B Rev 1.4',
      hwmon: null,
      underVoltage: null,
      underVoltageEvents: null
    })
  })

  const DIP = 'hwmon hwmon1: Undervoltage detected!\n'
  const OLD_DIP = '[   12.3] Under-voltage detected! (0x00050005)\n'
  const BOOT = 'Booting Linux on physical CPU 0x0\n'

  it.each<[string, Record<string, string | null>, number | null]>([
    ['journal with dips', { probe: BOOT, crit: DIP + DIP, dmesg: BOOT }, 2],
    ['journal with none', { probe: BOOT, crit: '', dmesg: null }, 0],
    ['journal hidden, dmesg with a dip', { probe: '', dmesg: BOOT + DIP }, 1],
    ['no journalctl, older wording', { dmesg: BOOT + OLD_DIP }, 1],
    ['no journalctl, clean dmesg', { dmesg: BOOT }, 0],
    ['priority query fails', { probe: BOOT, dmesg: BOOT + DIP }, 1],
    ['journal hidden, dmesg refused', { probe: '' }, null],
    ['journal hidden, dmesg empty', { probe: '', dmesg: '' }, null],
    ['neither command works', {}, null]
  ])('counts logged under-voltage: %s', async (_label, answers, expected) => {
    const root = await fakeRoot({
      'sys/class/hwmon/hwmon1/name': 'rpi_volt\n',
      'sys/class/hwmon/hwmon1/in0_lcrit_alarm': '0\n'
    })
    const exec: ExecFn = (cmd, args) => {
      if (cmd === 'dmesg') return Promise.resolve(answers.dmesg ?? null)
      if (cmd !== 'journalctl') return Promise.resolve(null)
      const key = args.includes('crit') ? 'crit' : 'probe'
      return Promise.resolve(answers[key] ?? null)
    }
    const facts = await collectHostFacts(opts(root, exec))
    expect(facts!.rpiHealth!.underVoltageEvents).toBe(expected)
  })

  it('does not read the kernel log off a Pi', async () => {
    const commands: string[] = []
    const exec: ExecFn = (cmd) => {
      commands.push(cmd)
      return Promise.resolve(null)
    }
    await collectHostFacts(opts(await fakeRoot({}), exec))
    expect(commands).not.toContain('journalctl')
    expect(commands).not.toContain('dmesg')
  })

  it.each([
    ['an empty machine', {}],
    [
      'an x86 cpuinfo',
      { 'proc/cpuinfo': 'processor\t: 0\nmodel name\t: Intel(R) Core(TM)\n' }
    ],
    [
      'a board that is not a Pi',
      {
        'sys/firmware/devicetree/base/model': 'Pine64 RockPro64 v2.1\0',
        'sys/class/hwmon/hwmon0/name': 'cpu_thermal\n'
      }
    ]
  ])('has no rpiHealth on %s', async (_label, files) => {
    const facts = await collectHostFacts(opts(await fakeRoot(files)))
    expect(facts!.rpiHealth).toBeNull()
  })
})

describe('parseTimespanSec()', () => {
  it('parses the forms systemctl actually prints', () => {
    expect(parseTimespanSec('0')).toBe(0)
    expect(parseTimespanSec('10s')).toBe(10)
    expect(parseTimespanSec('1min 30s')).toBe(90)
    expect(parseTimespanSec('2h')).toBe(7200)
    expect(parseTimespanSec('500ms')).toBe(0.5)
  })

  it('yields null rather than a wrong number for unknown forms', () => {
    expect(parseTimespanSec('infinity')).toBeNull()
    expect(parseTimespanSec('')).toBeNull()
    expect(parseTimespanSec('10 parsecs')).toBeNull()
  })

  it('yields null on an inherited Object.prototype name, not NaN', () => {
    // UNITS is a plain object literal; a naive `UNITS[unit]` lookup resolves
    // "constructor" to a function rather than undefined, and Number * that
    // function is NaN -- not the null this function promises.
    expect(parseTimespanSec('10constructor')).toBeNull()
  })
})
