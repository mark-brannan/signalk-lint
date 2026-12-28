# Agent decisions

Append-only. Each entry is a call an agent made in pencil: a default it took
under the one-way-door test, with its undo. Written by `agent-decision`; the
heading is the UTC stamp, so `agent_decisions.md#<stamp>` links one entry.

### 20261104t112234z
- Conflict with main, which already passes the agent App secrets: kept main's lines plus this PR's two-line comment Undo: drop the comment in a follow-up commit ([#36](https://github.com/mark-brannan/signalk-lint/pull/36))

### 20261201t082921z
- bt-sensors-peripheral-mute: poll-only classes are an allowlist (JBDBMS, HumsienkBMS); pollFreq read gattParams then params; RSSI-only paths count as filled Undo: add the notification classes as an explicit denylist instead ([#44](https://github.com/mark-brannan/signalk-lint/pull/44))

### 20261201t091231z
- No hardware-less tier declaration exists; a box with no CAN turns host/device-referenced-not-present off Undo: add a tier field to LintConfig ([#45](https://github.com/mark-brannan/signalk-lint/pull/45))

### 20261201t091235z
- An absent interface on canbus-canboatjs is read as can0, matching canboatjs lib/canbus.ts Undo: treat absent interface as any ([#45](https://github.com/mark-brannan/signalk-lint/pull/45))

### 20261210t060935z
- rule id config/dangling-provider-reference as the card names it, though it also reads pluginConfig Undo: rename rule id ([#47](https://github.com/mark-brannan/signalk-lint/pull/47))

### 20261210t060938z
- disabled-connection watch and cannot-evaluate findings are info; missing connection is warn; README unchanged (no rule table); server-source exclusion list from signalk-server 2.38.0 handleMessage ids Undo: change severity literal ([#47](https://github.com/mark-brannan/signalk-lint/pull/47))

### 20261210t063852z
- provenance opinion, not the card default documented: journald.conf(5) documents Storage= semantics, not that a boat should persist its journal Undo: one word in the rule ([#48](https://github.com/mark-brannan/signalk-lint/pull/48))

### 20261210t063857z
- no bootsOnDisk field: storage plus persistentJournalDir show whether the journal reaches disk, erring silent Undo: add the field with a schema bump ([#48](https://github.com/mark-brannan/signalk-lint/pull/48))

### 20261210t063900z
- no-journald-config case reports at info, not warn Undo: one word ([#48](https://github.com/mark-brannan/signalk-lint/pull/48))

### 20261210t064831z
- no journald config anywhere is silent rather than a cannot-see info finding: a host without systemd captures the same Undo: revert e158faa ([#48](https://github.com/mark-brannan/signalk-lint/pull/48#discussion_r4868541683)) ([#48](https://github.com/mark-brannan/signalk-lint/pull/48))

### 20261210t070030z
- host/undervoltage-latched reads the Pi under-voltage bit from hwmon rpi_volt in0_lcrit_alarm, not the deprecated get_throttled, whose first read logs a kernel WARN with a stack trace. Undo: read get_throttled instead ([#49](https://github.com/mark-brannan/signalk-lint/pull/49))

### 20261210t070034z
- host/undervoltage-latched fires at warn like its host siblings; the could-not-read case is info. Undo: change the two severities ([#49](https://github.com/mark-brannan/signalk-lint/pull/49))

### 20261210t070038z
- host/undervoltage-latched is silent off a Pi rather than unevaluated, so non-Pi hosts get no did-not-run note every run. Undo: declare rpiHealth in hostFacts ([#49](https://github.com/mark-brannan/signalk-lint/pull/49))

### 20261210t070041z
- host/undervoltage-latched keeps its planned id although sysfs gives a two-second latch, not since-boot history. Undo: rename the id before release ([#49](https://github.com/mark-brannan/signalk-lint/pull/49))

### 20261215t061047z
- malformed pipedProviders evidence withholds an object or array value as null (settings.json is unredacted) Undo: show the raw value ([#47](https://github.com/mark-brannan/signalk-lint/pull/47#discussion_r4924374944)) ([#47](https://github.com/mark-brannan/signalk-lint/pull/47))

### 20261225t013545z
- dangling-provider-reference: a switched-off watch that is last in the file and stops a working one is rated warn, not info Undo: softUnlessStopping returns info always ([#47](https://github.com/mark-brannan/signalk-lint/pull/47#discussion_r5029515728)) ([#47](https://github.com/mark-brannan/signalk-lint/pull/47))

### 20261226t180946z
- signalk-lint: new rule id plugin/healthcheck-last-watch-only; watch helpers shared in healthcheck-watches.ts; warns with settings.json unreadable; silent when the last watch is dead Undo: rename in the new rule file and its test ([#56](https://github.com/mark-brannan/signalk-lint/pull/56))

### 20261228t000259z
- A single logged under-voltage dip this boot warns, with the count in the text Undo: raise the threshold in the rule ([#58](https://github.com/mark-brannan/signalk-lint/pull/58))

### 20261228t000315z
- The kernel-log check extends host/undervoltage-latched; the rule id is unchanged Undo: split the log branch into its own rule ([#58](https://github.com/mark-brannan/signalk-lint/pull/58))

### 20261228t000328z
- Snapshot schema goes 4 to 5 for the additive underVoltageEvents field, as 3 to 4 was Undo: set SNAPSHOT_SCHEMA_VERSION back to 4 ([#58](https://github.com/mark-brannan/signalk-lint/pull/58))
