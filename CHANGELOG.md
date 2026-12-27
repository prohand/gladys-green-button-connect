# Changelog

All notable changes to this integration are documented in this file. The format
follows [Keep a Changelog](https://keepachangelog.com/en/1.1.0/) and the project
uses [semantic versioning](https://semver.org/).

Describe each change under `## [Unreleased]` as you make it. The Release
workflow moves that section under the version it ships, and the section becomes
the notes of the version's GitHub Release.

## [Unreleased]

## [1.1.2] - 2026-12-27

### Fixed

- Memory growth: the date formatters are now reused instead of being created again for every date, which could fill the memory of the container over time.

## [1.1.1] - 2026-12-22

- Maintenance release, no functional change.

## [1.1.0] - 2026-11-30

### Added

- First version of the Green Button Connect integration, created from the Gladys JavaScript template.
- Green Button Connect My Data: OAuth 2.0 "Connect" button (authorization code, token refresh), or a manual access token and subscription URL.
- Reading of the ESPI (NAESB REQ.21) Atom feed: one device per electricity meter, with a 30-minute or daily consumption feature fed with dated intervals (`publishEnergyConsumption`), priced by Gladys with the user's energy contract.
- Scheduled synchronization (every 6 hours by default) with a configurable history import, and a "Synchronize now" button with a backfill window.
- Scene triggers `new_consumption_data`, `daily_threshold_exceeded` and `connection_lost`.
- Scene actions `sync_now` and `get_consumption`.
- Dashboard widget `consumption_overview`: last day, last 7 days, cost, daily bars, freshness and a refresh button.
- Documentation in English, French, German and Spanish, and a dedicated cover image.

### Changed

- `@gladysassistant/integration-sdk` checked at its latest version (0.16.1).
- The manifest targets the United States and Canada (`countries`), the cloud transport only, and requires Gladys 5.3.0.

### Removed

- The example devices, the Open-Meteo weather driver and the demo scene trigger, scene action and widget of the template.

[Unreleased]: https://github.com/prohand/gladys-green-button-connect/compare/v1.1.2...HEAD
[1.1.2]: https://github.com/prohand/gladys-green-button-connect/compare/v1.1.1...v1.1.2
[1.1.1]: https://github.com/prohand/gladys-green-button-connect/compare/v1.1.0...v1.1.1
[1.1.0]: https://github.com/prohand/gladys-green-button-connect/releases/tag/v1.1.0
