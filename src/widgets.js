// -----------------------------------------------------------------------------
// Dashboard widget (manifest `widgets`): `consumption_overview`.
//
// What a Green Button user looks for: the consumption of the last complete
// day, of the last 7 days, its cost when the utility gives it, the daily bars
// of the last two weeks, and whether the data is fresh. The content is
// computed from the last synchronization, served from the core cache, and
// nudged after every synchronization (see refreshWidgets).
// -----------------------------------------------------------------------------

import { createLogger, WIDGET_COLORS } from '@gladysassistant/integration-sdk';
import { resolveMeter } from './scenes.js';
import { CONNECTION } from './sync.js';
import { dateFormatter } from './dateFormatter.js';

const logger = createLogger({ name: 'widgets' });

export const CONSUMPTION_WIDGET = 'consumption_overview';

const WIDGET_ACTIONS = { SYNC: 'sync' };

const LABELS = {
  lastDay: { en: 'Last day', fr: 'Dernier jour', de: 'Letzter Tag', es: 'Último día' },
  week: { en: 'Last 7 days', fr: '7 derniers jours', de: 'Letzte 7 Tage', es: 'Últimos 7 días' },
  cost: { en: 'Last day cost', fr: 'Coût du jour', de: 'Kosten des Tages', es: 'Coste del día' },
  chart: {
    en: 'Daily consumption',
    fr: 'Consommation journalière',
    de: 'Täglicher Verbrauch',
    es: 'Consumo diario',
  },
  meter: { en: 'Meter', fr: 'Compteur', de: 'Zähler', es: 'Contador' },
  day: { en: 'Day shown', fr: 'Jour affiché', de: 'Angezeigter Tag', es: 'Día mostrado' },
  lastReading: {
    en: 'Last reading',
    fr: 'Dernier relevé',
    de: 'Letzte Ablesung',
    es: 'Última lectura',
  },
  connection: { en: 'Connection', fr: 'Connexion', de: 'Verbindung', es: 'Conexión' },
  refresh: { en: 'Refresh', fr: 'Actualiser', de: 'Aktualisieren', es: 'Actualizar' },
  noData: {
    en: 'No consumption yet: connect the integration, then add the meter from the Discovery tab.',
    fr: 'Pas encore de consommation : connectez l’intégration, puis ajoutez le compteur depuis l’onglet Découverte.',
    de: 'Noch kein Verbrauch: Verbinden Sie die Integration und fügen Sie den Zähler im Reiter Erkennung hinzu.',
    es: 'Aún no hay consumo: conecte la integración y añada el contador desde la pestaña Descubrimiento.',
  },
  none: { en: 'None', fr: 'Aucun', de: 'Keine', es: 'Ninguna' },
};

const CONNECTION_STATUS = {
  [CONNECTION.CONNECTED]: {
    value: { en: 'Connected', fr: 'Connecté', de: 'Verbunden', es: 'Conectado' },
    color: WIDGET_COLORS.SUCCESS,
  },
  [CONNECTION.NOT_CONFIGURED]: {
    value: { en: 'Not connected', fr: 'Non connecté', de: 'Nicht verbunden', es: 'No conectado' },
    color: WIDGET_COLORS.WARNING,
  },
  [CONNECTION.ERROR]: {
    value: { en: 'Error', fr: 'Erreur', de: 'Fehler', es: 'Error' },
    color: WIDGET_COLORS.DANGER,
  },
};

function formatDate(isoOrMs, language, withTime = false) {
  const date = new Date(isoOrMs);
  const options = withTime
    ? { dateStyle: 'medium', timeStyle: 'short', timeZone: 'UTC' }
    : { dateStyle: 'medium', timeZone: 'UTC' };
  try {
    return dateFormatter(language || 'en', options).format(date);
  } catch {
    return date.toISOString().slice(0, withTime ? 16 : 10);
  }
}

const shortNumber = (value) => (value >= 100 ? Math.round(value) : Math.round(value * 10) / 10);

export const WIDGETS = {
  [CONSUMPTION_WIDGET]: {
    async get(gladys, { settings = {}, language, service }) {
      logger.debug(`onWidgetGet <- ${CONSUMPTION_WIDGET}`);
      const connection = service.connection();
      const connectionItem = {
        label: LABELS.connection,
        icon: 'cloud',
        ...CONNECTION_STATUS[connection.state],
      };

      let meter;
      try {
        meter = resolveMeter(gladys, service, settings.device);
      } catch {
        meter = undefined;
      }
      const summary = meter ? service.summary(meter.id) : null;
      if (!meter || !summary?.lastDay) {
        return {
          ttl_seconds: 600,
          components: [
            { type: 'text', variant: 'body', text: LABELS.noData },
            { type: 'status', items: [connectionItem] },
            {
              type: 'button',
              label: LABELS.refresh,
              icon: 'refresh-cw',
              style: 'secondary',
              action: { key: WIDGET_ACTIONS.SYNC },
            },
          ],
        };
      }

      const components = [
        {
          type: 'value',
          label: LABELS.lastDay,
          icon: 'zap',
          value: shortNumber(summary.lastDay.kwh),
          unit: 'kWh',
          color: WIDGET_COLORS.PRIMARY,
        },
        {
          type: 'value',
          label: LABELS.week,
          icon: 'calendar',
          value: shortNumber(summary.lastWeekKwh ?? 0),
          unit: 'kWh',
        },
      ];
      if (summary.lastDay.cost !== null) {
        components.push({
          type: 'value',
          label: LABELS.cost,
          icon: 'dollar-sign',
          value: Math.round(summary.lastDay.cost * 100) / 100,
          unit: summary.currency ?? '',
        });
      }
      components.push(
        {
          type: 'chart',
          chart_type: 'bar',
          title: LABELS.chart,
          unit: 'kWh',
          series: [
            {
              name: meter.name.slice(0, 40),
              points: summary.days.map((day) => ({ t: `${day.date}T00:00:00.000Z`, v: day.kwh })),
            },
          ],
        },
        {
          type: 'status',
          items: [
            {
              label: LABELS.meter,
              icon: 'activity',
              value: meter.name.slice(0, 40),
              color: WIDGET_COLORS.NEUTRAL,
            },
            {
              label: LABELS.day,
              icon: 'calendar',
              value: formatDate(`${summary.lastDay.date}T00:00:00Z`, language),
              color: WIDGET_COLORS.NEUTRAL,
            },
            {
              label: LABELS.lastReading,
              icon: 'clock',
              value: summary.lastReadingEnd
                ? formatDate(summary.lastReadingEnd * 1000, language, true)
                : LABELS.none,
              color: WIDGET_COLORS.INFO,
            },
            connectionItem,
          ],
        },
        {
          type: 'button',
          label: LABELS.refresh,
          icon: 'refresh-cw',
          style: 'secondary',
          action: { key: WIDGET_ACTIONS.SYNC },
        },
      );
      // The data moves a few times a day; every synchronization nudges.
      return { ttl_seconds: 1800, components };
    },

    async action(_gladys, { actionKey, service }) {
      logger.info(`onWidgetAction <- ${CONSUMPTION_WIDGET}.${actionKey}`);
      if (actionKey !== WIDGET_ACTIONS.SYNC) {
        throw new Error(`Unknown widget action: ${actionKey}`);
      }
      const { configured, meters } = await service.sync();
      if (!configured) {
        return CONNECTION_STATUS[CONNECTION.NOT_CONFIGURED].value;
      }
      return {
        en: `Synchronized, ${meters} meter(s).`,
        fr: `Synchronisé, ${meters} compteur(s).`,
        de: `Synchronisiert, ${meters} Zähler.`,
        es: `Sincronizado, ${meters} contador(es).`,
      };
    },
  },
};

/** Ask the core to re-pull every widget now (fire-and-forget, rate-limited). */
export function refreshWidgets(gladys) {
  for (const key of Object.keys(WIDGETS)) {
    gladys.requestWidgetRefresh(key);
  }
}
