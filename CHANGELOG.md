# Changelog

## [0.3.1](https://github.com/mark-brannan/signalk-lint/compare/v0.3.0...v0.3.1) (2026-12-10)


### Added

* **rules:** flag a journal that is not kept on disk ([#48](https://github.com/mark-brannan/signalk-lint/issues/48)) ([5fc297b](https://github.com/mark-brannan/signalk-lint/commit/5fc297b770793061c0962a58fbd9e82a9122606d))
* **rules:** flag Bluetooth sensors that connect but publish nothing ([#44](https://github.com/mark-brannan/signalk-lint/issues/44)) ([07642ee](https://github.com/mark-brannan/signalk-lint/commit/07642eee63ed85b90502c73f4aea16bfe38794df))
* **rules:** flag NMEA 2000 connections whose CAN interface is missing ([#45](https://github.com/mark-brannan/signalk-lint/issues/45)) ([2b160c7](https://github.com/mark-brannan/signalk-lint/commit/2b160c7790011c1aecb469b2b85d271353e93711))


### Fixed

* no rule throws on malformed snapshot fields; garbage-fixture test ([#31](https://github.com/mark-brannan/signalk-lint/issues/31)) ([6011996](https://github.com/mark-brannan/signalk-lint/commit/60119961c969b9c05d65eaca03953aaca611151e))
