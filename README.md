# Green Button Connect

Imports into [Gladys Assistant](https://gladysassistant.com) the electricity consumption that utilities publish through **Green Button Connect My Data** (NAESB ESPI): PG&E, SCE, SDG&E, Toronto Hydro, Hydro One…

_Intégration Green Button Connect pour Gladys Assistant : importe la consommation d'électricité des fournisseurs nord-américains compatibles Green Button._

Built with the official SDK [`@gladysassistant/integration-sdk`](https://github.com/GladysAssistant/integration-sdk-js) (`^0.16.1`), from the [official JavaScript template](https://github.com/GladysAssistant/integration-template-js).

## What it does

- OAuth 2.0 "Connect" button to authorize Gladys at the utility (or a manual access token and subscription URL).
- One Gladys device per electricity meter, with a 30-minute (or daily) consumption feature fed with dated readings: Gladys prices it with your energy contract.
- Scheduled synchronization, history import, scene triggers (new data, daily threshold, connection lost), scene actions (synchronize, last day's consumption) and a dashboard widget.

## Install

From Gladys: **Integrations** → external integrations store → **Green Button Connect** → **Install**.

User documentation: [English](docs/en.md) · [Français](docs/fr.md) · [Deutsch](docs/de.md) · [Español](docs/es.md).

## Develop

```bash
npm install
npm test
npm run lint
npm run format:check
```

```
index.js            SDK wiring
src/sync.js         synchronization service (feed → devices → consumption → triggers)
src/client.js       OAuth 2.0 and ESPI HTTP client
src/espi.js         Green Button feed reader (src/xml.js: dependency-free XML reader)
src/consumption.js  readings → 30-minute slots, daily totals, summaries
src/devices/        the meter device
src/actions.js      Configuration screen action
src/scenes.js       scene actions
src/widgets.js      dashboard widget
src/state.js        small persistent state in /data
```

The tests run against the SDK's fake Gladys and generated ESPI feeds, without network.

Edit in the browser: https://github.dev/prohand/gladys-green-button-connect · Open in a codespace: https://codespaces.new/prohand/gladys-green-button-connect

The Docker image is published by the **Release** workflow as `ghcr.io/prohand/gladys-green-button-connect:1.0.0`. SDK reference: [SDK README](https://github.com/GladysAssistant/integration-sdk-js#readme). Manifest and release process: [template README](https://github.com/GladysAssistant/integration-template-js#readme).

## License

[Apache-2.0](https://www.apache.org/licenses/LICENSE-2.0)
