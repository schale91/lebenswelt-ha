# Lebenswelt Datenbank

Speichert die Daten der Lebenswelt-App in Home Assistant. Technisch ist das [PocketBase](https://pocketbase.io) mit eigenen Routen.

- Erreichbar nur über den Ingress von Home Assistant. Anfragen von anderswo lehnt die App ab.
- Wer eine Anfrage stellt, weiß die App aus dem Ingress (die angemeldete Home-Assistant-Person). Eine eigene Anmeldung gibt es nicht.
- Die Daten liegen in `/data/pb_data` und sind Teil jedes Home-Assistant-Backups. Gesichert wird im gestoppten Zustand.

## Konfiguration

| Option | Bedeutung |
|---|---|
| `person` | HA-Benutzer-ID, für die Claude und Hintergrundaufgaben arbeiten. Leer = die einzige bekannte Person. |
| `vertraute_apps` | Hostnamen anderer Apps, die ohne Ingress zugreifen dürfen (Standard: der MCP-Server, über den Claude arbeitet). |
| `fitness_personen` | HA-Benutzer-IDs oder Anmeldenamen, die nur die Fitness-Welt bekommen (siehe unten). Leer = niemand. |
| `ais_schluessel` | API-Schlüssel von aisstream.io für den Schiffsverkehr auf der Elbe. Leer = kein Schiffsverkehr. |
| `ha_benachrichtigung` | notify-Dienst der Home-Assistant-App auf deinem Handy (z. B. `mobile_app_alex_handy`). Wünsche zur Freigabe, Nilo-Spaziergänge und LKA-Wiedervorlagen kommen dann auch ohne Firebase an. Leer = aus. |
| `claude_schluessel` | API-Schlüssel der Anthropic-API für den KI-Chat in TrainMe (siehe unten). Einfacher: direkt in TrainMe unter Profil eintragen, der hat Vorrang. Leer und nichts in TrainMe = Chat aus. |
| `ais_radius_km` | Umkreis um das Zuhause (`zone.home`) für den Schiffsverkehr in km, Standard 5. |
| `garmin_sensor` | Sensor mit den letzten Garmin-Aktivitäten. |
| `wetter_entitaet` | Wetter-Entität für das Einsatzspiel (Standard `weather.forecast_home`). |
| `warn_entitaet` | Sensor der Integration „DWD Weather Warnings“ (aktuelle Warnstufe) für echte Wetterwarnungen im Einsatzspiel. Leer: wird automatisch gesucht. |
| `pegel_entitaet` | Wasserstand der Integration PEGELONLINE (cm) für die Elbe im Einsatzspiel. Leer: der erste Sensor `…_wasserstand` in cm. |
| `abfall_kalender` | Kalender der Integration Waste Collection Schedule für die Müllabfuhr. Leer: wird automatisch gesucht. |
| `kalender_entitaet` | Dein Kalender (z. B. `calendar.<name>`), daraus Arbeit, frei und Termine je Tag. Andere Kalender werden nicht gelesen. |
| `kalender_weitere` | Weitere Kalender zum Mitlesen (z. B. Familie). Ihre Termine stehen unter `andere` und bestimmen nicht, ob du arbeitest. |
| `regelarbeitszeit` | Arbeitszeit an Tagen ohne Eintrag im Kalender: `HH:MM-HH:MM` für Montag bis Freitag oder je Tag, z. B. `Mo 06:00-15:00; Di-Do 06:00-15:30; Fr 06:00-12:00`. |
| `paperless_url` | Adresse von Paperless-ngx im Netz der Apps (Standard: die App Paperless-ngx). |
| `paperless_token` | API-Token aus Paperless (Profil → API-Token). Leer: keine Verbindung zu Paperless. |
| `paperless_link_basis` | Von außen erreichbare Adresse von Paperless für Links zu Dokumenten (Adresse, unter der Paperless im Browser aufgeht). Leer: Links mit `paperless_url`. |
| `app_quelle` | Woher neue Versionen der App kommen: `besitzer/repository@zweig` (Standard `schale91/Claude@app-paket`). |
| `app_token` | GitHub-Token nur zum Lesen dieses einen Repositorys. Ohne Token gibt es keine Updates per Knopf. |
| `fcm_dienstkonto` | Schlüssel eines Firebase-Dienstkontos (der ganze JSON-Inhalt) für Push-Nachrichten an die Android-App. Leer = keine Push-Nachrichten. |

## Vorgänge beim LKA

Steht ein Vorgang neu auf „Warten auf LKA (KTA PMK)“, setzt die Datenbank die `frist` auf heute plus zwei Monate (Wiedervorlage). Das gilt für Änderungen aus der App wie über Claude. Ist die Wiedervorlage fällig, kommt morgens eine Push-Nachricht ohne dienstliche Inhalte.

Neue Unteraufgaben (in einem Vorgang oder Projekt, unter einer Aufgabe) bekommen beim Anlegen zwei Wochen als Fälligkeit, sofern keine mitkommt.

## Fitness-Welt (zum Beispiel für Papa)

Eine zweite Person bekommt dieselbe Lebenswelt als Fitness-Welt: gleiche Karte, gleiches Einsatzspiel, gleicher Shop mit gleichen Preisen, und jede Änderung an der App kommt mit demselben Update auch bei ihr an. Statt Aufgaben, Smarthome und Kraftbuch zählt dort nur Bewegung (Schritte am Deich, Heim-Physio im Elternhaus, Physio in der Praxis, Nilo schieben am Haus). Die Daten liegen getrennt je Person in dieser Datenbank.

Einrichtung:

1. In Home Assistant unter Einstellungen → Personen einen eigenen Benutzer anlegen, **ohne** Administratorrechte.
2. Hier unter Konfiguration den Anmeldenamen (oder die Benutzer-ID) bei `fitness_personen` eintragen, speichern, App neu starten.
3. Er öffnet dieselbe Adresse wie du (`/local/lebenswelt-…/index.html`) oder installiert die eigene Android-App „Lebenswelt Fit“ und meldet sich mit seinem Konto an.

Die App schaltet in der Fitness-Welt nichts in Home Assistant und liest nur die Wetter-Entität. Wichtig: Home Assistant selbst kennt keine Rechte je Gerät. Wer ein HA-Konto hat, kann die normale HA-Oberfläche öffnen und dort Geräte bedienen. Deshalb das Konto ohne Adminrechte anlegen und ihm keine Dashboards mit Geräten zeigen.

Wünsche aus der Fitness-Welt gehen in die Vorschlagsliste. Samstagabend bereitet eine Claude-Routine sie auf und legt je Wunsch ein Dokument `freigabe` bei der Person mit voller Lebenswelt an; das Add-on schickt dann eine Push-Nachricht. Freigegebenes setzt die Sonntags-Routine für beide gleich um.

Push-Nachrichten (mit eingerichtetem `fcm_dienstkonto`): an die Familie, wenn „Nilo schieben“ eingetragen wird, und um 19 Uhr an die Fitness-Welt, wenn heute noch nichts eingetragen ist.

Routen: `GET /api/lebenswelt/familie` (Bewegung der Familie für den Buggy und die Wochenübersicht, dazu der Stand der Wünsche).

**Partnerstadt (ab 0.51.0):** An der Bushaltestelle „Partnergemeinde“ in Elbe Springs besuchen sich die Personen des Haushalts gegenseitig, nur zum Ansehen. `GET /api/lebenswelt/partnerstadt` nennt die anderen Personen mit Spielstand (Vorname, Level, Einwohnerzahl; erst die andere Welt, höchstens 12), `GET /api/lebenswelt/partnerstadt/{id}` die Stadt einer Person: Stadtplan, Tiere, Gebäude, Häuser, Einwohner, Fahrzeuge und Baustellen des Einsatzspiels. Nur diese Felder (Whitelist in `pb_hooks/partnerstadt.js`), nie Aufgaben, Vorgänge, Routinen, Pomodoro, Münzen, Kalender, Paperless, Notizen, Kraftbuch, Bewegung oder Einsätze. Die eigene Stadt kommt dort nie (404).

### Lebenswelt Fit lokal auf dem Handy (ab 0.43.0)

Die Android-App „Lebenswelt Fit“ bringt die Lebenswelt mit und läuft auch ohne Netz: Bewegung eintragen, Karte, Einsatzspiel. Sobald das Handy Netz hat, gleicht sie mit dieser Datenbank ab (Spielstand, Buggy auf deiner Karte, Wünsche, Freigaben, Updates der App). Dafür braucht sie keine Home-Assistant-Anmeldung, nur eine einmalige Kopplung:

1. Einmalig: Home Assistant neu starten (das Add-on legt die Weiterleitung nach `custom_components/lebenswelt_fit`), dann unter Einstellungen → Geräte & Dienste → Integration hinzufügen „Lebenswelt Fit“ wählen und bestätigen. Alternativ die Zeile `lebenswelt_fit:` in `configuration.yaml`. Home Assistant muss von außen erreichbar sein (z. B. Tailscale Funnel oder Nabu Casa).
2. In deiner Lebenswelt unter Ich → „Handy koppeln“ die Person wählen. Es erscheint ein QR-Code, 15 Minuten gültig.
3. In Lebenswelt Fit „QR-Code scannen“ tippen. Fertig.

Das Einsatzspiel rechnet danach auf dem Handy, mit denselben Regeln wie hier (die App lädt die Dateien der Simulation von dieser Datenbank). Die Datenbank hebt eine Sicherung auf; bei einem neuen Handy einfach neu koppeln, dann geht es dort weiter. Einsatz-Benachrichtigungen gibt es auf dem Handy nur bei offener App, die Erinnerung um 19 Uhr kommt weiter. Widerrufen geht in deiner Lebenswelt unter „Handy koppeln“.

## TrainMe statt Kraftbuch (ab 0.44.0)

Der Trainingsplaner [TrainMe](https://github.com/schale91/TrainMe) läuft in der Lebenswelt an der Stelle des Kraftbuchs und speichert hier, je Person. Dieselben Daten sieht die TrainMe-APK auf dem Handy, wenn sie gekoppelt ist: in deiner Lebenswelt unter „Handy koppeln“ die App TrainMe und die Person wählen, dann in TrainMe unter Profil „Mit Lebenswelt koppeln“ den QR-Code scannen oder Adresse und Code eingeben. Ungekoppelt arbeitet die APK wie für alle anderen nur auf dem Handy.

Beim ersten Start übernimmt TrainMe einmal Plan, Protokoll, Maxima, Verletzungen, Geräte und Bandfarben aus dem Kraftbuch. Die alten Dokumente bleiben unverändert als Archiv. XP für Training vergibt weiter die Lebenswelt.

Routen: `GET`/`PUT /api/lebenswelt/trainme`, `GET /api/lebenswelt/trainme/kraftbuch`, `GET /api/lebenswelt/trainme/gesundheit`.

## KI-Chat in TrainMe

Im Training hat TrainMe ein Chat-Fenster: Fragen zur Übung beantworten, die laufende Einheit sofort ändern (Übung tauschen, Sätze, Wiederholungen, Sekunden oder Reserve anpassen, eine Übung weglassen oder hinzufügen; in der App rückgängig zu machen) und Wünsche an die App oder den Plan aufnehmen. Nur für die Hauptperson (Option `person`), nicht in der Fitness-Welt. An künftigen Tagen und an der App ändert der Chat nichts: Wünsche landen als Dokumente `trainme_wunsch` und werden abends von Claude Code gesichtet; Planwünsche erst nach wissenschaftlicher Prüfung.

Einrichtung:

1. In der [Claude Console](https://platform.claude.com) einen API-Schlüssel anlegen (Abrechnung nach Verbrauch über das eigene Konto).
2. In TrainMe unter Profil, Gruppe App, „Chat mit Claude“ einfügen und speichern. Die Datenbank prüft ihn bei Anthropic und speichert ihn beim Inhaber (Dokument `trainme_geheim`/`claude`); die App bekommt ihn nie zurück. Alternativ hier unter Konfiguration als `claude_schluessel`; ein Schlüssel aus TrainMe hat Vorrang.
3. Für die TrainMe-APK auf dem Handy: Home Assistant einmal neu starten, damit die Weiterleitung `lebenswelt_fit` auf den Chat länger als 30 Sekunden wartet.

Die Datenbank schickt je Nachricht den Text, den Verlauf des Tages und eine Lage aus der App (Datum, Einheit, aktuelle Übung, Satz, heutiger Plan, die Übungen des Tages mit Vorgaben und die an diesem Ort möglichen Übungen) an die Anthropic-API, Modell Claude Opus 5.5. Höchstens 40 Nachrichten am Tag.

Routen: `GET /api/lebenswelt/trainme/chat?tag=JJJJ-MM-TT` (`verfuegbar`, `eingerichtet`, `quelle`: `app`/`konfiguration`, `nachrichten`, `wuensche`), `POST /api/lebenswelt/trainme/chat` `{tag, text, kontext}` (`antwort`, `aenderungen`, `wuensche`, `nachrichten`), `PUT`/`DELETE /api/lebenswelt/trainme/chat/schluessel` `{schluessel}`, `GET /api/lebenswelt/trainme/wuensche?offen=1`, `PUT /api/lebenswelt/trainme/wuensche/{id}` `{stand: offen|erledigt|abgelehnt, antwort}`.

## Schiffsverkehr auf der Elbe

Die App zeigt die echten Schiffe vor dem Deich (Binnenschiffe, Tanker, Fahrgastschiffe, Sportboote) nach ihren AIS-Daten. Freigeschaltet wird das im Shop der App.

Einrichtung:

1. Auf [aisstream.io](https://aisstream.io) kostenlos anmelden und einen API-Schlüssel anlegen.
2. Hier unter Konfiguration als `ais_schluessel` eintragen, speichern, App neu starten.

Das Programm `ais/ais.py` liest die Lage von `zone.home` aus Home Assistant, abonniert bei aisstream.io ein Rechteck von `ais_radius_km` um diesen Punkt und legt die Schiffe mit Lage relativ zum Zuhause (Meter nach Osten und Norden) in `/data/ais.json` ab. Dabei erfährt aisstream.io das Rechteck, also ungefähr, wo das Zuhause liegt. Die App bekommt keine Koordinaten.

Route: `GET /api/lebenswelt/schiffe` (`eingerichtet`, `fehler`, `schiffe` mit Name, AIS-Typ, Länge, Lage, Fahrt, Kurs und Ziel).

## Erledigte Vorgänge

Wird ein Vorgang erledigt, schließt die Datenbank seine offenen Aufgaben, Teilaufgaben und Unteraufgaben mit ab (`xp_offen: true`). Die App bucht dafür die XP.

## Sonntagsprüfung XP

Sonntags um 17 Uhr (Winterzeit) bzw. 18 Uhr (Sommerzeit) prüft die Datenbank je Person, ob die XP der Woche zu dem passen, was erledigt oder eingetragen wurde. Wer mehr XP hat, weil er mehr geschafft hat, gilt als fleißig. Passt es nicht, bekommt die Person mit voller Lebenswelt eine Nachricht, und Claude spricht sie darauf an (Dokument `xp_pruefung`). `POST /api/lebenswelt/xp-pruefung` startet die Prüfung von Hand.

## Updates der App per Knopf

Bei jedem Push baut eine GitHub Action die App (nur wenn Typprüfung und Tests bestehen) und legt das fertige Paket auf den Zweig `app-paket`. Das Add-on sieht beim Start und danach alle 10 Minuten nach und lädt eine neue Version herunter, spielt sie aber nicht ein. In der App erscheint dann „Update verfügbar · Installieren“. Erst dieser Tipp schreibt die Version in jeden Ordner `www/lebenswelt-*/`, in dem eine `server.json` liegt: erst die Programmdateien, zuletzt `stand.json` und `index.html`, danach werden alte Dateien früherer Versionen gelöscht. `server.json` und andere Ordner bleiben unberührt.

Einrichtung:

1. Auf GitHub unter Settings → Developer settings → Personal access tokens → Fine-grained tokens einen Token anlegen: Repository access „Only select repositories“ mit dem App-Repository, Repository permissions → Contents „Read-only“, sonst nichts.
2. Den Token hier unter Konfiguration als `app_token` eintragen, speichern und das Add-on neu starten.

Enthält das Paket die Android-App (`lebenswelt.apk`, `android.json`), legt das Add-on sie mit in den Ordner; die App bietet sie dann zum Herunterladen an.

Routen: `GET /api/lebenswelt/app-paket` (bereitliegende und installierte Version, letzter Fehler, Aufträge), `POST /api/lebenswelt/app-paket` (sofort nachsehen), `POST /api/lebenswelt/app-paket/installieren` (bereitliegende Version einspielen), `POST` und `DELETE /api/lebenswelt/app-paket/auftrag` (siehe unten). Alle `POST` und `DELETE` brauchen eine Person (sonst 401) und sind für die Fitness-Welt gesperrt (403).

### Ohne Warten: Hintergrund und Auftrag (ab 0.46.2)

Eine neue Version hat mehrere hundert Dateien, Nachsehen und Herunterladen dauern dann länger als 30 Sekunden. Aufrufer mit kurzer Zeitgrenze (Claude über den Proxy von Home Assistant) nutzen deshalb die zwei Aufrufe, die sofort mit 202 antworten. Abgearbeitet wird im Minutentakt im Hintergrund.

| Aufruf | Wirkung |
|---|---|
| `POST /api/lebenswelt/app-paket?hintergrund=1` (oder Body `{"hintergrund": true}`) | In der nächsten Minute nachsehen und eine neue Version herunterladen, nicht installieren. Mehrfach aufgerufen bleibt es eine Anforderung. Ohne `hintergrund` wartet der Aufruf wie bisher. |
| `POST /api/lebenswelt/app-paket/auftrag` mit `{"neuer_als": "…", "minuten": 30}` | Auftrag: installieren, sobald eine Version bereitliegt, die neuer ist als `neuer_als`. |
| `DELETE /api/lebenswelt/app-paket/auftrag` | Laufenden Auftrag abbrechen. |

Parameter des Auftrags:

- `neuer_als`: Zeitpunkt nach ISO 8601 (z. B. `2026-11-11T09:30:00Z`), verglichen mit `erstellt` aus dem Paket (Zeitpunkt des Baus in der GitHub Action). `"jetzt"` nimmt die Uhrzeit des Add-ons. Ohne Angabe: neuer als die installierte Version.
- `minuten`: Frist, Standard 30, erlaubt 5 bis 120. Danach erledigt sich der Auftrag von selbst (`abgelaufen`).

Es gibt höchstens einen Auftrag. Ein neuer ersetzt einen wartenden (`ersetzt` nennt dessen `seit`). Der letzte Auftrag bleibt im `GET` sichtbar, bis ein neuer kommt:

```json
"auftrag": { "seit": "2026-11-11T09:31:02.000Z", "neuer_als": "2026-11-11T09:30:00.000Z", "bis": "2026-11-11T10:01:02.000Z",
             "stand": "erledigt", "versuche": 0, "fehler": "", "ende": "2026-11-11T09:36:00.000Z",
             "installiert": "2026-11-11T09:34:40.000Z", "geschrieben": 412, "geloescht": 9 }
```

- `stand`: `wartet`, `erledigt` (installiert, oder die verlangte Version war schon installiert, dann mit `hinweis`), `abgelaufen`, `fehler` (nach 3 gescheiterten Versuchen, Grund in `fehler`) oder `abgebrochen`.
- `nachsehen_angefordert`: Zeitpunkt einer noch offenen Anforderung, sonst leer.
- Installiert wird mit demselben Code wie über „Installieren“ in der App, `server.json` bleibt unberührt. Ein Download, der scheitert, lässt die bereitliegende Version, wie sie war; eine unvollständige Version wird neu geladen und nie eingespielt.
- Der Zustand liegt in `/data/app_paket/zustand.json`. Nach einem Neustart des Add-ons geht ein wartender Auftrag einfach weiter.

GitHub wird geschont: Jeder Blick kostet eine Anfrage an die GitHub-API, eine neue Version eine je Datei. Deshalb bleibt es beim Takt von 10 Minuten, und es lädt immer nur ein Abruf zur Zeit (Sperre). Ein Auftrag sieht zusätzlich höchstens alle 2 Minuten nach, nur bis zu seiner Frist, und gibt nach 3 gescheiterten Versuchen auf. Ohne Anforderung und Auftrag liest der Minutentakt nur `zustand.json`.

Beispiel: Nach dem Zusammenführen eines Pull Requests im App-Repository reicht ein Aufruf. Als `neuer_als` dient der Zeitpunkt des Zusammenführens (`merged_at` auf GitHub), denn das Paket wird erst danach gebaut:

```
POST /api/lebenswelt/app-paket/auftrag
{"neuer_als": "2026-11-11T09:30:00Z"}
```

Die Action baut etwa drei Minuten, danach ist die neue Version nach höchstens etwa drei Minuten installiert (Takt des Auftrags). Wer will, sieht mit `GET /api/lebenswelt/app-paket` unter `auftrag.stand` nach. `"jetzt"` statt `merged_at` geht nur, wenn der Aufruf vor dem Ende des Baus kommt; ist das Paket schon gebaut, wäre es älter als „jetzt“, und der Auftrag liefe ab.

## Push-Nachrichten an die Android-App

Die Android-App meldet ihren Firebase-Token beim Add-on an (`POST /api/lebenswelt/push/geraet`). Das Add-on schickt dann Nachrichten bei neuen Einsätzen, neuen Garmin-Aktivitäten (XP zum Abholen) und wenn ein Update bereitliegt. Gesendet wird über Firebase Cloud Messaging (HTTP v1); die Anmeldung bei Google signiert das Add-on mit `openssl`, der Schlüssel liegt dafür nur kurz in `/data` und wird sofort gelöscht.

Einrichtung:

1. In der Firebase-Konsole ein Projekt anlegen und darin eine Android-App mit dem Paketnamen `de.lebenswelt.app` hinzufügen. Die `google-services.json` gehört als Secret `GOOGLE_SERVICES_JSON` ins App-Repository (für den Bau der APK).
2. Projekteinstellungen → Dienstkonten → „Neuen privaten Schlüssel generieren“. Den Inhalt der JSON-Datei hier als `fcm_dienstkonto` eintragen, speichern, Add-on neu starten.
3. In der App unter Persönlich → Android-App „Test-Benachrichtigung“ tippen.

Routen: `GET /api/lebenswelt/push` (eingerichtet, Zahl der Geräte), `POST /api/lebenswelt/push/test`.

## Daten aus Home Assistant

Konzept und Hintergründe: `docs/integrationen/KONZEPT.md` im Repository.

- **Elbpegel:** alle 10 Minuten mit dem Wetter. Die Elbe im Spiel folgt der Tide; bei echter Sturmflut kommen Deichverteidigung, Evakuierung und ab Level 30 die Großlage. `stand.pegel` im Einsatzstand.
- **Müllabfuhr:** Termine stündlich aus dem Abfallkalender. Am Vorabend deine Tonne in der App an die Straße stellen, am Abholtag fahren die Müllautos. Erinnerung per Push um 18 Uhr. Die Deponie kaufst du im Store.
- **Garmin:** Tageswerte für die Anzeige. Gute Werte (Schlaf, Schrittziel, HRV, Body Battery) bringen bis zu 20 XP am Tag, schlechte kosten nichts. Keine Wirkung auf die Einsatzwelt.
- **Kalender:** je Tag Arbeit, Homeoffice, Dienst, Urlaub, Feiertag oder Wochenende, damit Claude weiß, wann du arbeitest.
- **Paperless-ngx:** Posteingang alle 15 Minuten in den Eingang. Claude sucht, liest und bearbeitet Dokumente über die Routen unten (über den Connector „Homeassistent MCP“). Einrichtung: in Paperless unter Profil einen API-Token erzeugen und hier als `paperless_token` eintragen, App neu starten. Paperless lehnt Aufrufe über den Ingress anderer Apps ab, deshalb geht die Verbindung direkt über das Netz der Apps.

## Gmail im Posteingang (ab 0.46.0)

Die Datenbank-App liest Gmail nicht selbst. Eine Claude-Routine (Text in `docs/integrationen/GMAIL_ROUTINE.md`) legt jeden Werktag morgens neue Mails und Mails mit Handlungsbedarf als Einträge im Posteingang an: `typ: eingang`, `quelle: gmail`, Schlüssel `gmail:<threadId>`, mit Absender, Betreff, Datum, Auszug (höchstens 300 Zeichen), Link zur Mail, einer vorgeschlagenen Kategorie und 2 bis 4 Vorschlägen (`optionen: [{id, text, aktion, daten}]`, Aktionen `labeln`, `archivieren`, `to_do`, `antwort_entwurf`, `newsletter`, `papierkorb_vorschlagen`). In der App wählst du einen Vorschlag oder schreibst eine eigene Eingabe; der nächste Lauf führt das in Gmail aus und setzt den Eintrag auf `verarbeitet` mit dem Ergebnis. Ist deine Eingabe mehrdeutig, kommt der Eintrag mit einer Rückfrage zurück.

- Status: `offen`, `entschieden`, `verarbeitet`. Eine entschiedene Mail gilt im Posteingang als sortiert (`verarbeitet: true`), auch bevor der Lauf sie erledigt hat.
- Kommt derselbe Thread noch einmal, wird ein offener Eintrag aktualisiert; eine entschiedene oder verarbeitete Mail bleibt, wie sie ist. Gelöschte Einträge kommen nicht wieder.
- XP: je entschiedener Mail einmal `POSTEINGANG_XP.gmail_entscheidung` (3), höchstens `tag_max` (30) am Tag, Skill Organisator. Werte im Regelwerk. Die App holt sie mit `POST /api/lebenswelt/gmail/abholen` ab und legt sie an der Poststation zum Einsammeln bereit. Die Sonntagsprüfung zählt entschiedene Mails als Nachweis.
- Push-Nachricht bei neuen Mails, nur mit der Anzahl, ohne Inhalte.
- Dienstliche Mails kommen nicht in die Lebenswelt.

## Schnittstelle

| Methode | Pfad | Zweck |
|---|---|---|
| GET | `/api/lebenswelt/ich` | angemeldete Person mit `profil` (`voll` oder `fitness`) |
| GET | `/api/lebenswelt/familie` | Bewegung der letzten 14 Tage aus der Fitness-Welt (alle Personen) und Stand der Wünsche |
| GET | `/api/lebenswelt/schiffe` | Schiffe auf der Elbe (AIS), Lage relativ zum Zuhause |
| GET | `/api/lebenswelt/spielstand` | Spielstand der Person |
| PUT | `/api/lebenswelt/spielstand` | Spielstand speichern (`{zeit, daten, basis?}`). Mit `basis` (Zeit des Serverstands, auf dem die App aufbaut) 409, wenn inzwischen ein anderer Stand gespeichert wurde; ohne `basis` 409, wenn der gespeicherte neuer ist. 409 enthält den gespeicherten Stand, 200 `{zeit}` die gespeicherte Zeit |
| GET | `/api/lebenswelt/dokumente?typ=a,b&seit=…` | Dokumente der Person, optional nur Änderungen seit `jetzt` der letzten Antwort |
| POST | `/api/lebenswelt/dokumente` | `{dokumente:[{id?, typ, schluessel?, daten, ersetzen?}]}` anlegen oder zusammenführen |
| PATCH | `/api/lebenswelt/dokumente/{id}` | `{daten:{…}}` zusammenführen; Punkt im Schlüssel ändert verschachtelte Werte, `null` löscht |
| DELETE | `/api/lebenswelt/dokumente/{id}` | als gelöscht markieren |
| GET | `/api/lebenswelt/suche?q=…&typ=…&offen=1` | Suche im Titel und in der Nummer |
| POST | `/api/lebenswelt/erledigt` | `{titel, aufwand?, energie?, bereich?, erledigt_am?, quelle?, schluessel?}` Erledigtes aus einer Claude-Sitzung melden (nur volle Lebenswelt, Anleitung `ERLEDIGT_MELDEN.md`) |
| GET | `/api/lebenswelt/personen` | bekannte Personen |
| GET | `/api/lebenswelt/einsatz/regelwerk` | Regelwerk des Einsatzspiels |
| GET | `/api/lebenswelt/einsatz/stand` | bis jetzt fortgeschriebener Stand mit laufenden Einsätzen und Wetter |
| GET | `/api/lebenswelt/einsatz/protokoll?seit=…` | abgeschlossene Einsätze mit Sternen und Abzügen |
| POST | `/api/lebenswelt/einsatz/kaufen` | `{art, id, ziel?, anzahl?, stufe?, org?, bewohner?}`; bucht Münzen im Spielstand ab. `art` auch `mitgliedschaft` (Feuerwehr für Polizei im Dorf, Sportverein); `bewohner: {org, beruf, arbeitgeber}` beim Bauplatz |
| POST | `/api/lebenswelt/einsatz/verkaufen` | `{fahrzeug}`; verkauft ein Fahrzeug der Wache für 80 % des bezahlten Preises (höchstens Katalogpreis) und schreibt die Münzen im Spielstand gut. Gesperrt im Einsatz, beim letzten Fahrzeug, als Zugfahrzeug eines Anhängers und wenn sonst die Mindestausstattung fehlt |
| POST | `/api/lebenswelt/einsatz/einraeumen` | `{fahrzeug, geraet, anzahl, richtung: "ein"\|"aus"}` |
| POST | `/api/lebenswelt/einsatz/personal` | `{ziel, name?, anrede?}` |
| GET | `/api/lebenswelt/muell` | Müllabfuhr: Termine mit Tonnen und Müllautos, Serie, Deponie, Farben der Abfallarten |
| POST | `/api/lebenswelt/muell/tonne` | `{haus?: "zuhause" \| Wohnhaus, art, rein?}` Tonne an die Straße stellen oder reinholen |
| POST | `/api/lebenswelt/muell/abholen` | `{termin?}` XP einer erledigten Abfuhr abholen (ohne `termin` alle) |
| POST | `/api/lebenswelt/muell/abgleich` | Abfallkalender sofort neu lesen |
| GET | `/api/lebenswelt/garmin/heute` | Garmin-Tageswerte mit `xp_vorschau` |
| POST | `/api/lebenswelt/garmin/abholen` | XP der gebuchten Garmin-Tage abholen (`{xp, tage}`) |
| GET | `/api/lebenswelt/kalender?tage=14` | Tage mit Art (dienst, homeoffice, urlaub, feiertag, wochenende, arbeit), Zeiten und Terminen |
| GET | `/api/lebenswelt/paperless` | eingerichtet, Adresse, letzter Abgleich |
| GET | `/api/lebenswelt/paperless/suche?q=…&posteingang=1&seite=1` | Volltextsuche in Paperless |
| GET | `/api/lebenswelt/paperless/dokument/{id}` | Dokument mit vollem Text und Notizen |
| PATCH | `/api/lebenswelt/paperless/dokument/{id}` | `{titel, korrespondent, dokumenttyp, tags_dazu, tags_weg, datum, aus_posteingang, neu_anlegen}` |
| POST | `/api/lebenswelt/paperless/dokument/{id}/notiz` | `{text}` |
| POST | `/api/lebenswelt/paperless/dokument/{id}/aufgabe` | `{titel, faellig, sphaere, kontext}` Aufgabe mit Verweis auf das Dokument |
| POST | `/api/lebenswelt/paperless/dokument/{id}/frage` | `{text}` Rückfrage zum Dokument (typ `frage`, Status `offen`), erscheint in der App im Posteingang mit Antwortfeld; Push-Nachricht |
| GET | `/api/lebenswelt/fragen?status=beantwortet` | Rückfragen, optional nach Status (`offen`, `beantwortet`, `verarbeitet`) |
| PATCH | `/api/lebenswelt/fragen/{id}` | `{status: "verarbeitet"}`, optional `{antwort}` |
| POST | `/api/lebenswelt/paperless/abgleich` | Posteingang sofort übernehmen |
| GET | `/api/lebenswelt/gmail?status=entschieden` | Mails im Posteingang, optional nach Status (`offen`, `entschieden`, `verarbeitet`) |
| POST | `/api/lebenswelt/gmail/eingang` | Routine: `{mails: [{thread_id, titel, absender, datum, auszug, link, kategorie_vorschlag, optionen}]}` anlegen oder zusammenführen (`{neu, aktualisiert, unveraendert, fehler}`), Push mit der Anzahl |
| POST | `/api/lebenswelt/gmail/{id}/entscheidung` | App: `{auswahl?, eigene_eingabe?}`, Status `entschieden`, bucht einmal XP zum Abholen |
| PATCH | `/api/lebenswelt/gmail/{id}` | Routine: `{status: "verarbeitet", ergebnis?}` oder `{status: "offen", rueckfrage, optionen?}` |
| POST | `/api/lebenswelt/gmail/abholen` | App: XP der Entscheidungen abholen (`{xp, skill, eintraege}`) |
| POST | `/api/lebenswelt/routinen/lauf` | Fällige Aufgaben aus Routinen (typ `routine`) sofort anlegen, sonst stündlich ab 4 Uhr (`{angelegt, verfallen, tag}`) |

Das Einsatzspiel schaltet nach jedem 5-Sterne-Tag (Tagesdurchschnitt ab 4,9) die nächste Einsatzart der Freischaltreihe frei, aber erst, wenn die zuletzt freigeschaltete einmal gelaufen ist (ab 0.52.0; Einzelheiten in `docs/einsatzspiel/FREISCHALTREIHE.md`). Das Einsatzspiel rechnet jede Minute im Hintergrund weiter. Es nutzt keine KI und verbraucht kein Guthaben. Die Dokumente `einsatzwelt` und `einsatz` sind über die allgemeinen Dokument-Routen nur lesbar.
