# Changelog

## [0.3.2](https://github.com/mark-brannan/signalk-lint/compare/v0.3.1...v0.3.2) (2026-12-26)


### Added

* **rules:** flag healthcheck watches on missing data connections ([#47](https://github.com/mark-brannan/signalk-lint/issues/47)) ([daf1f7f](https://github.com/mark-brannan/signalk-lint/commit/daf1f7f98868f9b8f7a7181ae010ae7d8a567c57))

## [0.3.1](https://github.com/mark-brannan/signalk-lint/compare/v0.3.0...v0.3.1) (2026-12-20)


### Added

* **rules:** flag a journal that is not kept on disk ([#48](https://github.com/mark-brannan/signalk-lint/issues/48)) ([5fc297b](https://github.com/mark-brannan/signalk-lint/commit/5fc297b770793061c0962a58fbd9e82a9122606d))
* **rules:** flag a Raspberry Pi short of power ([#49](https://github.com/mark-brannan/signalk-lint/issues/49)) ([c2d471b](https://github.com/mark-brannan/signalk-lint/commit/c2d471b2ee4381ee54139f3d2e4b487ce0633a72))
* **rules:** flag Bluetooth sensors that connect but publish nothing ([#44](https://github.com/mark-brannan/signalk-lint/issues/44)) ([07642ee](https://github.com/mark-brannan/signalk-lint/commit/07642eee63ed85b90502c73f4aea16bfe38794df))
* **rules:** flag NMEA 2000 connections whose CAN interface is missing ([#45](https://github.com/mark-brannan/signalk-lint/issues/45)) ([2b160c7](https://github.com/mark-brannan/signalk-lint/commit/2b160c7790011c1aecb469b2b85d271353e93711))


### Fixed

* no rule throws on malformed snapshot fields; garbage-fixture test ([#31](https://github.com/mark-brannan/signalk-lint/issues/31)) ([6011996](https://github.com/mark-brannan/signalk-lint/commit/60119961c969b9c05d65eaca03953aaca611151e))
