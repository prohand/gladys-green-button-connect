# Green Button Connect

Importiert in Gladys den Stromverbrauch, den Ihr Versorger über **Green Button Connect My Data** veröffentlicht – den nordamerikanischen Standard (NAESB ESPI), den PG&E, SCE, SDG&E, Toronto Hydro, Hydro One und viele weitere Versorger in den USA und Kanada anbieten.

Jeder Stromzähler Ihres Abonnements wird zu einem Gerät in Gladys. Sein Verbrauch wird pro 30-Minuten-Intervall gespeichert (oder pro Tag bei täglich abgelesenen Zählern) und mit dem Zeitpunkt der Ablesung datiert: Gladys berechnet die Kosten mit Ihrem Energievertrag und zeigt sie in den Energie-Dashboards an.

## Bevor Sie beginnen

Green Button Connect My Data funktioniert, indem Sie bei Ihrem Versorger **eine Anwendung autorisieren**. Jeder Versorger betreibt sein eigenes Portal (den „Data Custodian“):

1. Registrieren Sie im Green-Button- bzw. „Share My Data“-Portal Ihres Versorgers eine Drittanwendung für Gladys. Je nach Versorger ist das ein Self-Service-Formular oder eine Anfrage an das Green-Button-Team.
2. Der Versorger gibt Ihnen: eine **Client-ID**, ein **Client-Secret**, die **Autorisierungs-URL** und die **Token-URL** seines OAuth-2.0-Servers sowie den **Scope** der Daten (ein Text wie `FB=1_3_4_5_13_14_39;IntervalDuration=900;...`).
3. Der Versorger verlangt eine **Redirect-URI**: die Adresse von Gladys, zu der er Sie zurückschickt. Klicken Sie einmal auf **Verbinden** (siehe unten): Die Autorisierungsseite des Versorgers zeigt sie im Parameter `redirect_uri` ihrer Adresse. Registrieren Sie genau diese.

Manche Versorger und Green-Button-Datendienste geben Ihnen direkt ein **Zugriffstoken** und eine **Abonnement-URL**: Dann brauchen Sie die Schaltfläche Verbinden nicht (siehe „Ohne die Schaltfläche Verbinden“).

## Installation

1. Öffnen Sie in Gladys **Integrationen** und dann den Store der externen Integrationen.
2. Suchen Sie **Green Button Connect** und klicken Sie auf **Installieren**.
3. Warten Sie, bis der Container gestartet ist: Die Integration erscheint in der Liste.

## Konfiguration

Öffnen Sie den Reiter **Konfiguration** der Integration:

- **Autorisierungs-URL**, **Token-URL**, **Client-ID**, **Client-Secret**, **Scope**: die Werte Ihrer Registrierung. Speichern.
- **Konto beim Versorger**: Klicken Sie auf **Verbinden**, melden Sie sich auf der Seite des Versorgers an und autorisieren Sie Gladys. Zurück in Gladys wechselt der Status auf verbunden und die erste Synchronisierung startet.
- **Ohne die Schaltfläche Verbinden**: Tragen Sie stattdessen die **Abonnement-URL** (die ESPI-Adresse `Batch/Subscription`) und das **Zugriffstoken** ein. Die Abonnement-URL ersetzt auch die, die der Versorger bei der Verbindung zurückgibt.
- **Zu importierende Historie (Tage)**: wie weit die erste Synchronisierung zurückliest (standardmäßig 30 Tage, höchstens 365).
- **Synchronisierungsintervall (Stunden)**: Versorger veröffentlichen die Ablesungen Stunden oder Tage später, alle 6 Stunden genügt.
- **Tägliche Alarmschwelle (kWh)**: Ein Tag darüber löst den Auslöser „Tagesverbrauch über der Schwelle“ aus (0 deaktiviert ihn).

Die Schaltfläche **Jetzt synchronisieren** liest den Versorger sofort über die gewählte Anzahl Tage: So importieren Sie eine ältere Historie.

## Verwendung

Öffnen Sie nach der ersten Synchronisierung den Reiter **Erkennung** der Integration und fügen Sie Ihren Zähler hinzu. Seine Historie wird dann veröffentlicht, und jede Synchronisierung fügt die neuen Ablesungen hinzu.

- Ein alle 5, 15 oder 60 Minuten abgelesener Zähler hat eine Funktion **30-Minuten-Verbrauch** (eine stündliche Ablesung wird in zwei gleiche Hälften geteilt).
- Ein täglich abgelesener Zähler hat eine Funktion **Tagesverbrauch**.
- Gladys leitet die **Kosten** aus Ihrem Energievertrag ab: Legen Sie einen in den Energie-Einstellungen an und verknüpfen Sie ihn mit dem Zähler.

Importiert wird nur der an die Wohnung **gelieferte** Strom: weder Gaszähler noch die von einer Solaranlage eingespeiste Energie.

## Szenen und Dashboards

**Auslöser**

- **Neue Verbrauchsdaten**: Der Versorger hat neue Ablesungen eines Zählers veröffentlicht. Variablen: Zählername, letzter vollständiger Tag, sein Verbrauch (kWh) und seine Kosten, Ende der letzten Ablesung.
- **Tagesverbrauch über der Schwelle**: Ein vollständiger Tag hat die Schwelle der Konfiguration überschritten. Variablen: Zählername, Tag, Verbrauch, Schwelle.
- **Verbindung zum Versorger verloren**: Eine Synchronisierung ist nach einer erfolgreichen fehlgeschlagen, filterbar nach Grund (Autorisierung abgelehnt, Dienst nicht erreichbar).

**Aktionen**

- **Green Button synchronisieren**: liest den Versorger jetzt. Ausgaben: gefundene Zähler, veröffentlichte Intervalle, Ende der letzten Ablesung.
- **Verbrauch des letzten Tages lesen**: für einen Zähler (der erste, wenn das Feld leer ist). Ausgaben: Tag, Verbrauch (kWh), Kosten, letzte 7 Tage (kWh), Ende der letzten Ablesung – zum Beispiel, um „Gestern: 23,4 kWh“ in einer Nachricht zu senden.

**Widget**

- **Green-Button-Verbrauch**: Verbrauch des letzten Tages und der letzten 7 Tage, Kosten des Tages, wenn der Versorger sie liefert, Tagesbalken der letzten zwei Wochen, letzte Ablesung, Verbindungsstatus und eine Schaltfläche **Aktualisieren**. Wählen Sie den Zähler in den Widget-Einstellungen (standardmäßig der erste).

## Datenschutz

Die Integration spricht nur mit den Servern Ihres Versorgers. Die Tokens werden in der Gladys-Konfiguration gespeichert und nie in die Logs geschrieben.

## Hilfe

Eine Frage oder ein Problem? Fragen Sie im [Gladys-Community-Forum](https://community.gladysassistant.com) oder eröffnen Sie ein Issue im [GitHub-Repository](https://github.com/prohand/gladys-green-button-connect/issues).
