/**
 * The rule registry.
 *
 * Adding a rule means adding a file here and an entry below. Each rule is a
 * pure function over a Snapshot with fixtures in test/fixtures -- which is
 * deliberately the smallest possible unit of contribution, because rules are
 * where community knowledge about boats will come from, not from us.
 *
 * Convention: no rule may throw on malformed input. A snapshot field the rule
 * reads may be null, the wrong type, or the wrong shape (plugin config is
 * hand-edited JSON); the rule then reports it or says nothing. A throw aborts
 * the whole lint run on exactly the broken machine being diagnosed.
 * test/rules-never-throw.test.ts enforces this for every rule listed below by
 * mutating each field of every fixture to garbage, so a new rule is covered
 * on registration.
 */
import { Rule } from '../types.js'
import { serverVersionAdvisories } from './server-version-advisories.js'
import { allowReadonlyNonLoopback } from './allow-readonly-non-loopback.js'
import { unstableSerialDevicePath } from './unstable-serial-device-path.js'
import { noRealtimeClock } from './no-realtime-clock.js'
import { venusRawDeviceInstance } from './venus-raw-device-instance.js'
import { btSensorsScanStarvation } from './bt-sensors-scan-starvation.js'
import { btSensorsPeripheralMute } from './bt-sensors-peripheral-mute.js'
import { alarmPathDead } from './alarm-path-dead.js'
import { noDataConnections } from './no-data-connections.js'
import { fallbackIsPrimary } from './fallback-is-primary.js'
import { notificationConsumerDisabled } from './notification-consumer-disabled.js'
import { canBusWithoutProvider } from './can-bus-without-provider.js'
import { noRtcNoTimeSync } from './no-rtc-no-time-sync.js'
import { gpsdMissingDevice } from './gpsd-missing-device.js'
import { systemdDropinOutsideSection } from './systemd-dropin-outside-section.js'
import { cronRebootUnguarded } from './cron-reboot-unguarded.js'
import { kioskBrowserNoDisplay } from './kiosk-browser-no-display.js'
import { watchdogTimeoutMismatch } from './watchdog-timeout-mismatch.js'
import { journaldNoMaxUse } from './journald-no-max-use.js'
import { canInterfaceMissing } from './can-interface-missing.js'
import { journalVolatileNoPersistence } from './journal-volatile-no-persistence.js'
import { danglingProviderReference } from './dangling-provider-reference.js'
import { undervoltageLatched } from './undervoltage-latched.js'
import { healthcheckLastWatchOnly } from './healthcheck-last-watch-only.js'

export const rules: readonly Rule[] = [
  serverVersionAdvisories,
  allowReadonlyNonLoopback,
  unstableSerialDevicePath,
  noRealtimeClock,
  venusRawDeviceInstance,
  btSensorsScanStarvation,
  btSensorsPeripheralMute,
  alarmPathDead,
  noDataConnections,
  fallbackIsPrimary,
  notificationConsumerDisabled,
  canBusWithoutProvider,
  noRtcNoTimeSync,
  gpsdMissingDevice,
  systemdDropinOutsideSection,
  cronRebootUnguarded,
  kioskBrowserNoDisplay,
  watchdogTimeoutMismatch,
  journaldNoMaxUse,
  canInterfaceMissing,
  journalVolatileNoPersistence,
  danglingProviderReference,
  undervoltageLatched,
  healthcheckLastWatchOnly
]

export {
  serverVersionAdvisories,
  allowReadonlyNonLoopback,
  unstableSerialDevicePath,
  noRealtimeClock,
  venusRawDeviceInstance,
  btSensorsScanStarvation,
  btSensorsPeripheralMute,
  alarmPathDead,
  noDataConnections,
  fallbackIsPrimary,
  notificationConsumerDisabled,
  canBusWithoutProvider,
  noRtcNoTimeSync,
  gpsdMissingDevice,
  systemdDropinOutsideSection,
  cronRebootUnguarded,
  kioskBrowserNoDisplay,
  watchdogTimeoutMismatch,
  journaldNoMaxUse,
  canInterfaceMissing,
  journalVolatileNoPersistence,
  danglingProviderReference,
  undervoltageLatched,
  healthcheckLastWatchOnly
}
