# Green Button Connect

Importe dans Gladys la consommation d'électricité que votre fournisseur publie via **Green Button Connect My Data**, le standard nord-américain (NAESB ESPI) proposé par PG&E, SCE, SDG&E, Toronto Hydro, Hydro One et de nombreux autres fournisseurs aux États-Unis et au Canada.

Chaque compteur d'électricité de votre abonnement devient un appareil dans Gladys. Sa consommation est enregistrée par tranche de 30 minutes (ou par jour, pour les compteurs relevés une fois par jour), datée à l'heure du relevé : Gladys en calcule le coût avec votre contrat d'énergie et l'affiche dans les tableaux de bord énergie.

## Avant de commencer

Green Button Connect My Data fonctionne en **autorisant une application** chez votre fournisseur. Chaque fournisseur a son propre portail (le « Data Custodian ») :

1. Sur le portail Green Button / « Share My Data » de votre fournisseur, enregistrez une application tierce pour Gladys. Selon le fournisseur, c'est un formulaire en libre-service ou une demande à son équipe Green Button.
2. Le fournisseur vous donne : un **identifiant client**, un **secret client**, l'**URL d'autorisation** et l'**URL de jeton** de son serveur OAuth 2.0, et le **scope** des données (un texte du type `FB=1_3_4_5_13_14_39;IntervalDuration=900;...`).
3. Le fournisseur demande une **URI de redirection** : c'est l'adresse de Gladys vers laquelle il vous renvoie. Cliquez une fois sur **Connecter** (voir plus bas) : la page d'autorisation du fournisseur la montre dans le paramètre `redirect_uri` de son adresse. Déclarez celle-là.

Certains fournisseurs et agrégateurs Green Button donnent directement un **jeton d'accès** et une **URL d'abonnement** : vous pouvez alors vous passer du bouton Connecter (voir « Sans le bouton Connecter »).

## Installation

1. Dans Gladys, ouvrez **Intégrations**, puis le store des intégrations externes.
2. Cherchez **Green Button Connect** et cliquez sur **Installer**.
3. Attendez le démarrage du conteneur : l'intégration apparaît dans la liste.

## Configuration

Ouvrez l'onglet **Configuration** de l'intégration :

- **URL d'autorisation**, **URL de jeton**, **Identifiant client**, **Secret client**, **Scope** : les valeurs de votre enregistrement. Enregistrez.
- **Compte du fournisseur** : cliquez sur **Connecter**, identifiez-vous sur le site du fournisseur et autorisez Gladys. De retour dans Gladys, l'état passe à connecté et la première synchronisation démarre.
- **Sans le bouton Connecter** : renseignez plutôt l'**URL d'abonnement** (l'adresse ESPI `Batch/Subscription`) et le **jeton d'accès**. L'URL d'abonnement remplace aussi celle que le fournisseur renvoie à la connexion.
- **Historique à importer (jours)** : jusqu'où remonte la première synchronisation (30 jours par défaut, 365 au plus).
- **Intervalle de synchronisation (heures)** : les fournisseurs publient les relevés avec des heures ou des jours de retard, toutes les 6 heures suffit.
- **Seuil d'alerte journalier (kWh)** : un jour au-dessus déclenche « Consommation journalière au-dessus du seuil » (0 le désactive).

Le bouton **Synchroniser maintenant** lit le fournisseur tout de suite, sur le nombre de jours choisi : servez-vous-en pour importer un historique plus ancien.

## Utilisation

Après la première synchronisation, ouvrez l'onglet **Découverte** de l'intégration et ajoutez votre compteur. Son historique est alors publié, et chaque synchronisation ajoute les nouveaux relevés.

- Un compteur relevé toutes les 5, 15 ou 60 minutes porte une fonctionnalité **consommation 30 minutes** (un relevé horaire est partagé en deux moitiés égales).
- Un compteur relevé une fois par jour porte une fonctionnalité **consommation journalière**.
- Gladys en déduit le **coût** avec votre contrat d'énergie : créez-en un dans les réglages énergie et rattachez-le au compteur.

Seule l'électricité **livrée** au logement est importée : ni les compteurs de gaz, ni l'énergie injectée par une installation solaire.

## Scènes et tableaux de bord

**Déclencheurs**

- **Nouvelles données de consommation** : le fournisseur a publié de nouveaux relevés d'un compteur. Variables : nom du compteur, dernier jour complet, sa consommation (kWh) et son coût, fin du dernier relevé.
- **Consommation journalière au-dessus du seuil** : un jour complet a dépassé le seuil de la configuration. Variables : nom du compteur, jour, consommation, seuil.
- **Connexion au fournisseur perdue** : une synchronisation a échoué après une réussie, filtrable par raison (autorisation refusée, service indisponible).

**Actions**

- **Synchroniser Green Button** : lit le fournisseur maintenant. Sorties : compteurs trouvés, intervalles publiés, fin du dernier relevé.
- **Lire la consommation du dernier jour** : pour un compteur (le premier si le champ est vide). Sorties : jour, consommation (kWh), coût, 7 derniers jours (kWh), fin du dernier relevé — par exemple pour envoyer « Hier : 23,4 kWh » dans un message.

**Widget**

- **Consommation Green Button** : consommation du dernier jour et des 7 derniers jours, coût du jour quand le fournisseur le donne, barres journalières des deux dernières semaines, dernier relevé, état de la connexion et un bouton **Actualiser**. Choisissez le compteur dans les réglages du widget (le premier par défaut).

## Confidentialité

L'intégration ne parle qu'aux serveurs de votre fournisseur. Les jetons sont stockés dans la configuration de Gladys et jamais écrits dans les logs.

## Aide

Une question ou un problème ? Posez-la sur le [forum de la communauté Gladys](https://community.gladysassistant.com) ou ouvrez une issue sur le [dépôt GitHub](https://github.com/prohand/gladys-green-button-connect/issues).
