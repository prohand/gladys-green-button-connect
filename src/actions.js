// -----------------------------------------------------------------------------
// Manifest actions: the buttons of the Configuration screen, registered by
// index.js with `gladys.onAction(key, ...)`. The resolved message is shown
// under the button; a thrown error shows its message instead.
// -----------------------------------------------------------------------------

import { createLogger } from '@gladysassistant/integration-sdk';
import { isConfigured } from './config.js';

const logger = createLogger({ name: 'actions' });

const NOT_CONFIGURED = {
  en: 'Not connected yet: click "Connect", or fill in an access token, then save.',
  fr: 'Pas encore connecté : cliquez sur « Connecter », ou saisissez un jeton d’accès, puis enregistrez.',
  de: 'Noch nicht verbunden: Klicken Sie auf „Verbinden“ oder geben Sie ein Zugriffstoken ein und speichern Sie.',
  es: 'Aún no conectado: pulse «Conectar» o introduzca un token de acceso y guarde.',
};

function syncedMessage({ meters, intervals }) {
  return {
    en: `Synchronized: ${meters} meter(s) found, ${intervals} interval(s) published.`,
    fr: `Synchronisé : ${meters} compteur(s) trouvé(s), ${intervals} intervalle(s) publié(s).`,
    de: `Synchronisiert: ${meters} Zähler gefunden, ${intervals} Intervall(e) veröffentlicht.`,
    es: `Sincronizado: ${meters} contador(es) encontrado(s), ${intervals} intervalo(s) publicado(s).`,
  };
}

export const ACTIONS = {
  // Read the utility now, over `days` days (backfill), and say what came.
  async sync_now(_gladys, { fields, service }) {
    logger.info(`Action sync_now (${fields.days ?? 'default'} days)`);
    if (!isConfigured(service.config)) {
      return NOT_CONFIGURED;
    }
    const days = Number(fields.days);
    const result = await service.sync({
      days: Number.isFinite(days) && days > 0 ? days : undefined,
    });
    if (result.meters === 0) {
      return {
        en: 'Connected, but the subscription holds no electricity meter.',
        fr: 'Connecté, mais l’abonnement ne contient aucun compteur d’électricité.',
        de: 'Verbunden, aber das Abonnement enthält keinen Stromzähler.',
        es: 'Conectado, pero la suscripción no contiene ningún contador de electricidad.',
      };
    }
    return syncedMessage(result);
  },
};
