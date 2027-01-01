# Änderungen

## 0.63.0

- TrainMe-Chat, dauerhaft tauschen (Wunsch vom 31.12.2026): Änderungen der Art `tauschen` haben das Pflichtfeld `dauerhaft` (Schema). Bei `true` merkt sich die App den Tausch wie „Immer tauschen“, er gilt dann auch an künftigen Tagen. Der Server lässt `dauerhaft` nur bei `tauschen` und nur bei `true` durch, sonst `false`.
- Prompt: Claude markiert einen Tausch als dauerhaft, wenn eine Übung generell nicht geht (Material, auf absehbare Zeit zu schwer, Schmerz), und hält sich an die neuen Kontextfelder „Dauerhaft getauscht“ und „Seine Notizen“ (`dauerhaft`, `notizen`), die TrainMe ab 0.61 mitschickt.
- Keine neue Route, keine Migration. Ältere Apps schicken die neuen Felder nicht und lesen `dauerhaft` nicht, für sie bleibt alles wie bisher.

## 0.62.0

- Einsatzspiel, Wegenetz für Trassen (Elbe Springs, Lageplan AP 3, 15.12.2026): `netz()` in `simulation.js` rechnet die kürzesten Wege nicht mehr alle auf einmal (Floyd-Warshall, n³), sondern je Startknoten, wenn er gebraucht wird (Dijkstra mit Halde), und merkt sich die Zeile. Gleiche Längen wie bisher; bei zwei gleich langen Wegen kann die gezeichnete Route jetzt die andere sein. Gemessen in Node (erste Anfrage, die bisher das ganze Netz rechnete): Karte „voll“ mit 147 Knoten 2 bis 3 ms statt 37 ms, Raster mit 600 Knoten 1,4 ms statt 431 ms, mit 1200 Knoten 7 ms statt 4,0 s.
- Kanten der Karte dürfen gerichtet sein (`einweg: true`, nur von `von` nach `nach`, für Richtungsfahrbahnen) und für Fußgänger gesperrt (`fuss: false`, für die Autobahn). Zu Fuß und mit dem Rad gilt `einweg` nicht (Gehweg in beide Richtungen, `gehroute`), Kanten mit `fuss: false` fehlen dort. Gibt es in Fahrtrichtung keinen Weg, wird notfalls wie zu Fuß gerechnet. Ohne diese Angaben (ältere App) bleibt alles wie bisher.
- `projektion` (nächste Kante zu einem Punkt) sucht ab 200 Kanten über ein Raster statt über alle Kanten; Fußwege auf großen Karten damit etwa zehnmal schneller.
- Keine neue Route; die Fitness-Welt rechnet auf dem Handy mit derselben `simulation.js`.
- `test/daten/elbe_karte.json` ist neu erzeugt: Die Sperrfläche der Aue reicht jetzt bis z 60 (die App rechnet sie aus demselben Bach wie die Kulisse, statt aus einer eigenen Kopie).
- Neuer Test `test/wegenetz.test.js`.

## 0.61.0

- Einsatzspiel, Tankstelle am Deich (15.12.2026): drei neue Einsatzarten, die es nur gibt, solange die Tankstelle in Elbe Springs steht.
  - `b_zapfsaeule` „Fahrzeugbrand an der Zapfsäule“ (Feuerwehr, B PKW, nach `b_pkw`): Atemschutz, Schaummittel, Pulverlöscher, Wärmebildkamera, Löschgruppe; die Säule ist per Not-Aus stromlos, der Tankwart hat angelöscht. Folge `p_absperrung`.
  - `th_kraftstoff` „Kraftstoff ausgelaufen an der Tankstelle“ (Feuerwehr, TH Öl, nach `th_oelspur`): Bindemittel, Besen und Schaufel, Brandschutz sicherstellen, Messgerät und Leitkegel als Optimum.
  - `p_ueberfall` „Überfall auf die Tankstelle“ (Polizei, Raub, nach `p_einbruch`, nachts häufiger): Eigensicherung zu zweit, Spurensicherung; nur Polizei.
  - Neue Orte `tankstelle_zapfsaeule`, `tankstelle_abfuellplatz`, `tankstelle_shop` im Viertel Gewerbe.
- Neues Feld `stadtbau` an Einsatzarten: Die Art kommt nur, wenn dieser Bau aus dem Katalog in der Stadt fertig steht. Die App schickt die fertigen Bauten in der Karte (`stadtbauten`), `karte.js` liest sie als `R.STADTBAUTEN` (ohne Angabe, im Dorf und bei älteren Apps: keine). Solche Arten stehen nicht in der Freischaltreihe (die Reihe bleibt unverändert, Spielstände gelten weiter): Sie werden freigeschaltet, sobald der Bau steht und der Vorgänger übernommen ist, und lassen sich dann im Einsatz-Shop übernehmen; ohne den Bau lehnt der Kauf mit Hinweis ab und der Taktgeber erzeugt keine. Gilt genauso in der Fitness-Welt (dieselbe `simulation.js` auf dem Handy), keine neue Route.
- `test/daten/elbe_karte.json` neu erzeugt (Feld `stadtbauten`). Tests in `test/tankstelle.test.js`, `test/reihe.test.js` angepasst.

## 0.60.0

- KI-Chat in TrainMe ändert die laufende Einheit (Wunsch von Alex, 15.12.2026): Die Antwort hat zusätzlich `aenderungen` (höchstens 8) mit `art` (`tauschen`, `vorgabe`, `weglassen`, `hinzufuegen`), `stelle` (Nummer in der Übungsliste des Tages), `uebung` (ID aus der Liste der App) und den Vorgaben `saetze`, `wdh_von`, `wdh_bis`, `sekunden`, `rir`. Der Server prüft Arten und Grenzen (`aenderungenGueltig`), ob Stelle und Übung existieren prüft die App. Neue Regeln im Systemtext: nur heute, nur trainingswissenschaftlich vertretbar, dauerhafte Planänderungen bleiben Wünsche. Kontext der App um `uebungen` und `auswahl` erweitert (`KONTEXT_MAX` 12000), Aufwand jetzt `medium`.
- Claude-Schlüssel aus TrainMe: `PUT /api/lebenswelt/trainme/chat/schluessel` `{schluessel}` prüft die Form (`sk-ant-…`) und bei Anthropic (`GET /v1/models`, 401/403 lehnt ab), speichert ihn als Dokument `trainme_geheim`/`claude` beim Inhaber und gibt ihn nie zurück. `DELETE` entfernt ihn. Er hat Vorrang vor der Option `claude_schluessel`; `GET /api/lebenswelt/trainme/chat` meldet `quelle`.
- Tests in `test/trainme_chat.test.js`, Startprobe um Schlüssel und Änderung erweitert.

## 0.59.0

- KI-Chat in TrainMe (Wunsch von Alex, 14.12.2026), nur für die Hauptperson, nicht in der Fitness-Welt. Neue Option `claude_schluessel` (API-Schlüssel der Anthropic-API). `pb_hooks/trainme_chat.js`: eine Anfrage je Nachricht an Claude Opus 5.5 (adaptives Denken, Aufwand niedrig, Antwort als festes JSON mit `antwort` und `wuensche`, Ausweichmodell bei Ablehnung durch die Sicherheitsfilter). Verlauf je Tag als Dokument `trainme_chat`/`JJJJ-MM-TT` (Nachrichten der API unverändert, nur angehängt), Wünsche als `trainme_wunsch` mit `stand` und `antwort` für die abendliche Durchsicht durch Claude Code. Der Chat ändert nichts am Plan oder an der App.
  - Routen: `GET`/`POST /api/lebenswelt/trainme/chat`, `GET /api/lebenswelt/trainme/wuensche?offen=1`, `PUT /api/lebenswelt/trainme/wuensche/{id}`. Die TrainMe-APK erreicht sie über die Weiterleitung `lebenswelt_fit`, die für `trainme/chat` jetzt bis zu 90 statt 30 Sekunden wartet (wirkt nach einem Neustart von Home Assistant).
- TrainMe-Tage zusammenführen: Dieselbe Übung zweimal am Tag (z. B. Kniebeuge schwer und leichter im Ganzjahresplan) ging bisher bis auf einen Eintrag verloren. Jetzt bleiben alle Einträge des neueren Stands; vom älteren kommt nur dazu, was der neuere unter diesem Schlüssel nicht hat.
- Tests in `test/trainme_chat.test.js` und `test/trainme.test.js`.

## 0.58.0

- Elbe Springs, Ortsmitte (Wunsch von Alex, 11.12.2026): Der Supermarkt heißt jetzt überall „Deichkorb“ (erfundener Vollsortimenter statt „Marsch Mart“). Geändert sind nur die Anzeigenamen von `ORTE.arbeit_laden`, `ARBEITGEBER.markt` und `ARBEITGEBER.lieferfahrer`; alle IDs bleiben, Spielstände gelten weiter.
- Einsatzspiel: Läden haben sonn- und feiertags zu (Ladenöffnung in Niedersachsen). Neu in `bedingung`: `laden_offen`, dann kommt eine Einsatzart sonntags und an gesetzlichen Feiertagen in Niedersachsen nie (Faktor 0). Gesetzt für `p_ladendiebstahl`; Brand, BMA, Rettungsdienst und alles andere am Marktplatz kommen weiter. Neu in der Simulation: `feiertag(z)` und `ladenZu(t)` (in `_intern`), `ortszeit` liefert zusätzlich `jahr`. Gilt genauso in der Fitness-Welt, weil das Handy mit derselben `simulation.js` rechnet; keine neue Route.
- Die Turnhalle der Grundschule ist größer, das Schulgrundstück wächst auf 5 x 4 Felder: `test/daten/elbe_karte.json` ist neu erzeugt (Ort der Schule und ihre Sperrfläche).
- Test in `test/gemeinsam.test.js`.

## 0.57.0

- Spielstand: optimistische Sperre gegen das Überschreiben durch ein zweites Gerät. `PUT /api/lebenswelt/spielstand` nimmt zusätzlich `basis` an, die `zeit` des Serverstands, auf dem die App aufbaut (0 ohne Serverstand). Passt sie nicht zum gespeicherten Stand, antwortet der Server mit 409 und `{zeit, daten, konflikt: "basis"}`; die App übernimmt diesen Stand. Mit passender `basis` wird gespeichert, die gespeicherte Zeit steigt dabei immer (`max(zeit, alt + 1)`), auch wenn die Uhr des Geräts nachgeht. Antwort 200 ist jetzt `{zeit}` mit der gespeicherten Zeit. Ohne `basis` (ältere Apps) gilt die bisherige Regel nach `zeit`. Das Kaufbuch zieht weiter nach (409 mit `nachgezogen`). Regeln in `pb_hooks/spielstand.js`, Test `test/spielstand.test.js`.
- Einsatzspiel: Kaufen, Verkaufen und Neustart antworten zusätzlich mit `spielstandZeit {vorher, neu}`, wenn sie den Spielstand geschrieben haben. Die App zieht damit ihre Basis nach, damit ihr nächstes Speichern nicht am eigenen Kauf scheitert. In der Fitness-Welt auf dem Handy rechnet `lokal.ts` ohne Serverspielstand, dort braucht es das Feld nicht.

## 0.56.0

- Einsatzspiel: Die Feuerwehr hat eine Mitglieder-Grenze je Gerätehaus-Stufe (Wunsch von Alex, 11.12.2026). Neu im Regelwerk: `GEBAEUDE.geraetehaus[].mitglieder_max` (Spinde im Umkleidebereich) mit 12, 18, 36, 72 und 126 Plätzen, dazu `MITGLIEDER_PLATZ` und die Quellen `dguv_205_008` und `din_14092_2024`. Belegt ist je Einsatzkraft ein Umkleideplatz mit Spind (DIN 14092-1, DGUV Information 205-008); die Zahl der Spinde ist nicht genormt. Spielannahme (Entscheidung von Alex): zwei Spinde je Sitzplatz der Fahrzeuge auf den Stellplätzen (Unterstand ein Staffelfahrzeug 1/5, sonst je Stellplatz ein Gruppenfahrzeug 1/8), weil echte Wehren mehr Mitglieder als Sitzplätze haben.
  - Ist die Feuerwehr voll (Mitglieder samt Bewohnern von Häusern im Bau), lehnen Eintritt (`mitgliedschaft:feuerwehr`) und Wohnhaus mit Feuerwehrmitglied ab: „Die Feuerwehr ist voll … Erst das Gerätehaus ausbauen (…: Platz für N Mitglieder).“ Ein laufender Ausbau zählt erst, wenn er fertig ist. Wer schon Mitglied ist, bleibt immer, auch in älteren Ständen über der Grenze.
  - Nur in Elbe Springs (wie die Einwohnerzahl), also auch in der Fitness-Welt; das alte Dorf bleibt unbegrenzt. Keine neue Route, die App rechnet lokal mit derselben `simulation.js`.
  - Keine Sackgasse in der Freischaltreihe: `naechster_schritt` hat bei Kräfte-Meilensteinen der Feuerwehr `platz` und, wenn die Spinde nicht reichen, `erst_ausbauen` (`{gebaeude, stufe, name, platz}`). Bis 9 Kräfte reicht der Unterstand, für 20 braucht es das Gerätehaus Grundausstattungsfeuerwehr.
- Neuer Test `test/mitglieder_grenze.test.js` (Grenze, Altstände, Durchlauf der ganzen Reihe).

## 0.54.0

- Einsatzspiel: Fahrzeug verkaufen (Wunsch von Alex, 10.12.2026). Neue Route `POST /api/lebenswelt/einsatz/verkaufen` mit `{fahrzeug: <id>}`, Antwort wie beim Kaufen `{ok, erloes, name, muenzen, zeit, bekannt, stand}`. Gilt genauso in der Fitness-Welt, die App rechnet dort mit derselben `simulation.js`.
  - Erlös: 80 % (`VERKAUF_ANTEIL` im Regelwerk) des bezahlten Preises, abgerundet. Neu gekaufte Fahrzeuge merken ihn in `kaufpreis`; ältere: der kleinste Kauf dieses Typs im Kaufbuch, sonst der Katalogpreis. Immer höchstens der heutige Katalogpreis, deshalb bringt Verkaufen und Zurückkaufen nie Gewinn. Geschenkt (Preis 0): 0 Münzen.
  - Gebucht über das Kaufbuch als Gegenstück zum Kauf (`kaufbuch.gutschrift`, negative Ausgabe `verkauf:fahrzeug:<id>:<typ>`), damit der Abgleich mit älteren Spielständen stimmt.
  - Die Grundbeladung geht mit dem Fahrzeug; was davon im Lager liegt, wird mitgenommen, was auf anderen Fahrzeugen liegt, wird vom Erlös abgezogen. Zusätzlich Aufgeladenes kommt ins Lager (Pflege wandert mit), Packarbeit des Gerätewarts an dem Fahrzeug endet, die Leute bleiben in der Wache.
  - Sperren mit Grund: kein gekauftes Fahrzeug der Wache; im Einsatz oder auf dem Rückweg (auch Aufrüsten); letztes Fahrzeug der Wache; Zugfahrzeug eines Anhängers ohne Ersatz; ohne das Fahrzeug fehlte einer übernommenen Einsatzart (oder der, die die Freischaltreihe gerade laufen sehen will) die Mindestausstattung.
  - Neu im Stand für die App: `verkauf` (`{<id>: {erloes, sperre}}`, Sperre ohne den Einsatz, den sieht die App selbst), gesetzt beim Fortschreiben, Kaufen, Einräumen und Verkaufen.
- Neuer Test `test/verkaufen.test.js`; die Startprobe fragt die neue Route ab.

## 0.53.2

- Elbe Springs: Bauhof und THW-Unterkunft ziehen ans Südende der Oststraße, die Kfz-Werkstatt bekommt einen eigenen Hof; die Stadtkarte in `test/daten/elbe_karte.json` ist neu erzeugt (Orte und Sperrflächen). Das Viertel Gewerbe heißt im Text jetzt „Betriebe, Werkstatt, Bauhof und THW“. Gilt genauso in der Fitness-Welt, keine neue Route.

## 0.53.1

- Einsatzspiel: Einsätze passen zur Jahreszeit (Freigabe KW 49). Neu in `bedingung`: `nur_monate`, außerhalb dieser Monate kommt eine Einsatzart nie (Faktor 0). Der Hitzenotfall kommt nur noch Juni bis August, vorher auch im Dezember mit Faktor 0,3. In der Heizperiode (Oktober bis März) kommen Wohnungsbrand und Rauchmelder mit Faktor 1,3, die Panne von Dezember bis Februar mit 1,5 (leere Batterien bei Frost), der Sturz bei Glätte oder Schnee mit 2. Gilt auch in der Fitness-Welt, weil das Handy mit denselben Dateien rechnet; keine neue Route.
- Test in `test/gemeinsam.test.js`.


## 0.53.0

- Einsatzspiel: „Beschwerde über Baulärm“ nur noch bei großen Baustellen (Erdarbeiten, Rohbau). Kleine Ausbauten wie Spinde im Gerätehaus haben nur eine kurze Anlieferung, darüber beschwert sich niemand (Frage von Alex, 08.12.2026). Gilt genauso in der Fitness-Welt.

## 0.52.0

- Einsatzspiel: Erst laufen, dann weiter (Wunsch von Alex, 07.12.2026). Die nächste Einsatzart der Freischaltreihe kommt erst, wenn die neueste freigeschaltete mindestens einmal gelaufen ist, also ein Einsatz dieser Art abgeschlossen wurde (Sterne egal, verfallen zählt nicht). Gilt genauso in der Fitness-Welt, weil das Handy mit denselben Dateien rechnet; keine neue Route.
  - Neu im Stand: `neueste_freigabe` (`{art, zeit, gelaufen}` oder `null`), gesetzt beim Freischalten im Tagesabschluss und beim Einlösen gemerkter Tage; `abschliessen()` setzt `gelaufen`. Startarten zählen nicht. `wartet_auf_lauf`: Einsatzart, die erst laufen muss (sonst `null`), für die App.
  - Ein 5-Sterne-Tag schaltet dann nichts frei und wird auch nicht gemerkt; der Tag bekommt `tage[tag].wartet_auf_lauf`. Gemerkte Tage (Guthaben) werden einer nach dem anderen eingelöst, jeweils nach einem Lauf der zuletzt eingelösten Art. Großlagen gehören dazu, weil sie in der Reihe stehen.
  - Ältere Stände: `neueste_freigabe` wird einmal aus den Tagesabschlüssen (`tage[*].freigeschaltet`) und `eingeloest` abgeleitet, gelaufen ist sie, wenn es schon einen geschafften Einsatz dieser Art gibt. Ist die neueste Art weder übernommen noch freigeschaltet, hält sie nichts auf.
  - Neue Tests in `test/reihe.test.js`; die Testhilfe `gelaufen()` (`test/reihe_hilfe.js`) lässt die neueste Art als gelaufen gelten, wo Tests nur die Reihe prüfen.

## 0.51.0

- Partnerstadt besuchen (Wunsch von Alex, 07.12.2026: „wie ich mit Papa im Spiel interagieren kann, also sein Dorf mit meinem“). Zwei neue Routen, nur lesend, für alle angemeldeten Personen des Haushalts; gekoppelte Handys (Lebenswelt Fit) wie bei den anderen Routen über den Geräteschlüssel, TrainMe-Geräte erreichen sie nicht.
  - `GET /api/lebenswelt/partnerstadt`: die anderen Personen mit Spielstand mit Vornamen, Level (aus der Summe der Skill-XP) und Einwohnerzahl (Personal plus Einzug im Bau, wie `einwohnerZahl` in der App). Erst die Personen der anderen Welt, dann wer zuletzt gespielt hat, höchstens 12.
  - `GET /api/lebenswelt/partnerstadt/{id}`: die Stadt zum Ansehen. Stadtplan (Straßen, Gebäude, Deko, Boden, Parzellen, Viertelstufen, ohne Lager), Tiere, aus dem Einsatzspiel (`einsatzwelt/stand`, auf dem Handy `stand_geraet`) Gebäudestufen, Häuser, Einwohner (Name, Aussehen, Wohnung, Job), Fahrzeuge an der Wache, Baustellen, erschlossene Viertel. Die eigene Stadt und Unbekannte: 404.
  - Datenschutz: Whitelist in `pb_hooks/partnerstadt.js`. Nie Aufgaben, Gewohnheiten, Vorgänge, Alex OS, Routinen, Pomodoro, Münzen und Belohnungskonto, Kalender, Paperless, Schreibtrainer, Notizen, Kraftbuch, Bewegung, Geschichten, einzelne Skills, laufende Einsätze, Ausgaben, Müllabfuhr, Lehrgänge oder Beladung. Der Name nur als Vorname.
- Neuer Test `test/partnerstadt.test.js` mit einem vollen Spielstand und Einsatzstand voller Felder, die nicht hinausgehen dürfen; die Startprobe fragt die neuen Routen ab.

## 0.50.0

- Erledigt melden (Wunsch von Alex, 07.12.2026): Neue Route `POST /api/lebenswelt/erledigt` für Claude-Sitzungen aus anderen Projekten (über `ha_manage_app` im Proxy-Modus). Body `{titel, aufwand?, energie?, bereich?, erledigt_am?, quelle?, schluessel?}`, Antwort `{ok, id, schluessel, aufgabe, xp_erwartet, hinweis}`. Nur die volle Lebenswelt (403 für die Fitness-Welt und gekoppelte Geräte).
  - Eine offene Aufgabe mit gleichem Schlüssel oder sehr ähnlichem Titel wird abgeschlossen, sonst entsteht eine neue, erledigte Aufgabe (`quelle`, `gemeldet_von`, `xp_offen`). Dieselbe Meldung noch einmal oder eine am selben Tag schon erledigte ähnliche Aufgabe ändert nichts (`aufgabe: "schon erledigt"`).
  - Die XP bucht die App (ab dem passenden App-Stand) einmal je Aufgabe; die Aufgabe zählt als Nachweis der Sonntagsprüfung.
  - `xp_erwartet` rechnet mit `pb_hooks/aufgaben_xp.js`, einer Abschrift der Formel der App (`regeln.ts`, `einschaetzung.ts`) samt Tagesgrenze aus dem Spielstand; ein vitest-Test der App vergleicht beide.
  - Anleitung für andere Sitzungen: `ERLEDIGT_MELDEN.md`. Neue Tests `test/erledigt.test.js`, Startprobe ruft die Route auf.

## 0.48.1

- Einsatzspiel: Der Eintritt in die Freiwillige Feuerwehr ist kostenlos, samt Grundausbildung (Wunsch von Alex, 04.12.2026): `MITGLIEDSCHAFTEN.feuerwehr.eintritt` 0 statt 150. Gilt für Einwohner ohne Dienst (`org: "buerger"`) genauso wie für Polizei und Rettungsdienst aus dem Dorf; die Grundausbildung (Truppmann 1, 16 h) bleibt, ebenso Haus, Lehrgang und höchstens zwei Organisationen als Bedingung. DRK, DLRG, THW und Sportverein kosten wie bisher. Der Kauf mit Preis 0 läuft durch (`preis()` gibt 0, das Kaufbuch bucht 0 Münzen), auch in der Fitness-Welt, weil das Handy mit denselben Dateien rechnet; keine neue Route. `werkzeuge/pruefe-regelwerk.js` lässt einen Eintritt von 0 zu.
- Einsatzspiel: Austreten (Wunsch von Alex, 04.12.2026: „man muss auch austreten können, damit man das Personal später bei 50 Einwohnern gut zuweisen kann“). Neuer Kauf mit Preis 0 `{ art: "austritt", id: <org>, ziel: <Person> }` über dieselbe Kauf-Logik und Transaktion wie alle Käufe, keine neue Route; auf dem Handy rechnet `lokal.ts` mit denselben Dateien.
  - Geht für die Feuerwehr (Mitgliedschaft oder Hauptorganisation; dann wird die Person Einwohnerin oder Einwohner mit `org: "buerger"` und wohnt weiter im Haus) und für DRK, DLRG und THW. Polizei und Rettungsdienst bleiben als Hauptorganisation (Dienststellen), ihre Feuerwehr- oder Ehrenamtsmitgliedschaft lässt sich beenden.
  - Gesperrt mit Grund, solange die Person im Einsatz gebunden ist (`belegt_bis` oder im Plan eines laufenden Einsatzes bis zur Einsatzbereitschaft) oder einen anderen Lehrgang dieser Organisation macht. Bereitschaft am Gerätehaus sperrt nicht und endet.
  - Eine laufende Grundausbildung dieser Organisation endet. Lehrgänge, Schutzausrüstung und Erfahrung bleiben gespeichert. Beim Eintritt beginnt die Grundausbildung nur noch, wenn die Person sie nicht schon hat (vorher immer).
  - Jobs, die die Mitgliedschaft brauchen (`ARBEITGEBER.*.nur_org`, Gerätewart), enden mit Job „ohne“; laufende Packarbeit des Gerätewarts an Fahrzeugen endet (`gwAbbrechen`), der Gerätewart wird neu geweckt. Personen sind sonst nirgends fest Fahrzeugen, Funktionen oder Reservesätzen zugeordnet (Leitstelle und Gerätewart rechnen jedes Mal neu), deshalb zeigt danach nichts mehr auf die alte Mitgliedschaft.
- Neuer Test `test/mitgliedschaft.test.js`: Bürger mit Haus tritt kostenlos ein, Grundausbildung läuft 16 h, zweite Organisation geht für Bürger, dritte nicht; ohne Haus und im Lehrgang abgelehnt; DRK kostet weiter. Austritt mit Wiedereintritt ohne neue Grundausbildung, Abbruch der Grundausbildung, Sperre im Einsatz, Gerätewart verliert den Job, Hauptorganisation Feuerwehr wird Bürger, Polizei und Rettungsdienst bleiben, DRK, DLRG und THW.

## 0.48.0

- Einsatzspiel: Stadtumbau Elbe Springs (Wunsch von Alex, 02.12.2026): Die Fahrzeuge der Einsatzkräfte haben jetzt einen messbaren Einfluss auf die Zeit. Gilt genauso in der Fitness-Welt, weil das Handy mit denselben Dateien rechnet; keine neue Route. Konzept: `docs/einsatzspiel/STADTUMBAU.md`.
  - Neue Lage (Karte der App mit `lage: 2`): links der Aue von oben Wache, Mein Alltag, Ortsmitte, Wohnviertel. Uferstraße an der Ortsmitte und Mittelstraßenbrücke sind Dauerbaustellen, gesperrt für alle (auch Blaulicht, Rad und Fuß); `sperrflaechen` der Karte enthalten sie, dazu Aue, Hafenbecken, Teich, Gebäude und die Innenflächen der Viertel.
  - Abkürzungsfehler behoben: `ZEITEN.abkuerzung_max_m` (90 m) statt 30 Karteneinheiten (in Elbe Springs 300 m), und nur, wo die gerade Linie keine Sperrfläche quert. Vorher ging es zu Fuß gerade über die Aue.
  - Weg vom Wohnviertel zur Wache knapp 1 km statt gut 200 m. Alarm bis umgezogen (ungünstigstes Haus): zu Fuß 11:28 (vorher 3:04), Fahrrad 4:51 (1:46), E-Bike 3:57 (1:34), Auto 3:10 (1:51). Das Auto fährt 50 statt 40 km/h (`HAUS_AUSBAU.auto.tempo_ms` 14) und braucht 30 statt 35 Sekunden zum Einsteigen und Parken; es liegt bei jedem Haus des Wohnviertels mehr als 30 Sekunden vor dem E-Bike.
  - Zielzeiten: Anfahrtszuschlag der Feuerwehr in Elbe Springs nach der Stufe, in der eine Einsatzart dazukommt (`ANFAHRT_ELBE`: +10 Minuten bis Fortschritt 5, +3,5 bis 15, +1,5 danach), auf Eintreffen und Einsatzende; der Schaden wächst erst danach (`art.anfahrt_zuschlag_min`). Spielanfang zu Fuß: Katze im Baum 5 Sterne (vorher tagsüber 4); voll ausgebaut sechs gleichzeitige Einsätze (0.47.0) mit Tagesschnitt 5,0.
  - Polizei (Entscheidung von Alex, 03.12.2026): Die Dienststelle sitzt mit an der Wache oben links, die Streife fährt außen herum (zu Fuß zur Hauptstraße Ost 6,7 statt 2,6 Minuten, zum Wohnviertel 11,5 statt 3,4; mit Streifenwagen höchstens 0,5 Minuten mehr). Eigener Zuschlag nach dem Fahrzeug, das sie an der Stelle der Reihe hat (`ANFAHRT_ELBE.polizei`: +4 Minuten bis Fortschritt 3 für die Fußstreife, +1,5 bis 15 für die Fahrradstreife, +0,5 danach), Folgeeinsätze wie ihr frühester Auslöser. In 970 gerechneten Fällen vor und nach dem Umbau kein Stern weniger und keiner mehr. Rettungsdienst, die anderen Organisationen und das Dorf bleiben unverändert.
  - Die Dauerbaustellen bleiben für immer (Entscheidung von Alex).
  - Umzug: `stadtumbau()` verschiebt alle gespeicherten Punkte eines Stands von Elbe Springs einmal in die neue Lage (Einsatzorte, Baustellen, Wege laufender Einsätze, Ereignisse, Müllabfuhr) und setzt `s.lage = 2`; ein zweiter Aufruf ändert nichts. Neue Stände beginnen mit `lage: 2`. Das Dorf rechnet unverändert.
  - Neue Tests `test/stadtumbau.test.js` mit der echten Karte aus der App (`test/daten/elbe_karte.json`).

## 0.47.0

- Einsatzspiel: Gleichzeitige Einsätze (Wunsch von Alex, 02.12.2026). Gilt genauso in der Fitness-Welt, weil das Handy mit denselben Dateien rechnet; keine neue Route. Konzept: `docs/einsatzspiel/GLEICHZEITIG.md`.
  - Bereitschaft: Wer zum Alarm ans Gerätehaus kommt und nicht mitfährt, bleibt dort umgezogen, bis die Fahrzeuge zurück sind (10 bis 30 Minuten), und sitzt beim nächsten Alarm nach 20 Sekunden auf. Bisher war er zehn Minuten gebunden und fehlte dem zweiten Einsatz. Neues Feld `p.am_fw`, im Plan `personen[].bereitschaft`.
  - Zweitalarm: Ein Einsatz, während eigene Kräfte noch in einem anderen sind, bekommt `e.gleichzeitig` (`nr`, `mit`, `gebunden`, `bereitschaft`); alarmiert werden die nächsten freien Kräfte mit freiem Fahrzeug, sonst zu Fuß. Wartet er, nennt der Grund die Einsätze, in denen die Kräfte gebunden sind; beim Nachalarmieren merkt er sich `nachalarm`, `grund` und `warten_s`.
  - Sterne: Für gleichzeitige Einsätze gilt die Zielzeit der zweiten Einheit (Eintreffzeit +50 %, wie in Bedarfsplänen nach AGBF), Wartezeit auf gebundene Kräfte zählt zur Hälfte. Die Grenze für den 5-Sterne-Tag bleibt 4,9.
  - Leitstelle disponiert sparsam: Was mit Fahrzeug genauso früh da und bis 80 % der Zielzeit fertig ist, ohne schlechtere Ausstattung, gilt als gleich gut; dann wenige Fahrzeuge.
  - Gerätewart: belädt mit übrigem Gerät bis zu drei weitere Fahrzeuge mit der Pflicht einer Einsatzart (Reservesätze) und lässt beim Alarm anderen den Vortritt, wenn genug da sind, damit er für den nächsten Alarm umpacken kann.
  - Voll ausgebaut (30 Kräfte, sieben Fahrzeuge, Gerät viermal) schafft sechs gleichzeitige Einsätze mit Tagesschnitt 5,0; bis 0.46.11 waren es 4,67. Kleiner Stand, zwei gleichzeitig: 4 statt 1 Stern für den zweiten Einsatz.
  - Übernahme: Wer in einem älteren Stand nach vergeblichem Ausrücken noch gebunden ist, ist ab dem ersten Fortschreiben in Bereitschaft (Merker `s.gleichzeitig = 1`). Ohne `GLEICHZEITIG` im Regelwerk rechnet alles Bit für Bit wie 0.46.11 (Test).

## 0.46.11

- Einsatzspiel: Käufe und andere Änderungen gehen nicht mehr verloren, wenn gleichzeitig der Stand abgefragt wird (gefunden am 02.12.2026 im Ende-zu-Ende-Test: „Gewerbe erschließen“ war bezahlt, das Viertel fehlte). Jede Route las den Stand, schrieb ihn bis jetzt fort und speicherte ihn wieder, ohne Sperre; eine Abfrage oder der Minutentakt, die vor dem Kauf gelesen hatten, überschrieben ihn danach mit dem alten Stand. Jetzt laufen Lesen, Rechnen und Speichern je Aufruf in einer Transaktion (`gesperrt` und `antworte` in `einsatz/dienst.js`); das gilt für alle Routen unter `/api/lebenswelt/einsatz/*` und `/api/lebenswelt/muell*`, den Minutentakt und den Umzug der Welt aufs Handy (`GET /api/lebenswelt/fit/einsatz`). Push-Nachrichten gehen erst nach dem Speichern hinaus. Antworten und Regeln bleiben gleich.
- Neue Probe `werkzeuge/pruefe-wettlauf.js` in der Aktion „Tests“: 60 Änderungen bei je sechs gleichzeitigen Abfragen, keine darf fehlen (vorher gingen dabei 39 von 60 verloren).

## 0.46.10

- Einsatzspiel: Der Gerätewart belädt und entlädt die Feuerwehrfahrzeuge selbst (Wunsch von Alex, 30.11.2026). Gilt genauso in der Fitness-Welt, weil das Handy mit denselben Dateien rechnet. Konzept: `docs/einsatzspiel/GERAETEWART.md`.
  - Job `geraetewart` nur für Mitglieder der Feuerwehr; Stellen nach dem Gerätehaus (bis Stufe 2 eine, Stützpunkt zwei, Schwerpunkt drei). Wer den Job schon hatte, ohne in der Feuerwehr zu sein, behält ihn und packt nach dem Eintritt.
  - Er hält die Beladung auf dem Stand, den die Einsatzarten brauchen (Pflicht, dann optimal, Ladeplätze, Lager), packt nur, wenn es besser wird, Fahrzeug für Fahrzeug mit Packzeit ((90 s + 40 s je Ladeplatz) × Erfahrung × Lehrgänge), und tauscht benutzte Geräte aus der Pflege gegen frische. Neues Feld `s.geraetewart`, Erfahrung `p.packen`, Ereignis `geraetewart`.
  - Beim Alarm gibt die Leitstelle das passend beladene Fahrzeug heraus; fehlt etwas, packt er um (aus dem Lager oder von einem anderen Fahrzeug). Verzögert das die Abfahrt, steht es als Faktor `umpacken` im Einsatz, Einzelheiten in `plan.umgepackt`.
  - Neue Lehrgänge: Gerätewart, Gerätewart Fortbildung (zwei Fahrzeuge gleichzeitig), Atemschutzgerätewart, Schlauchwart; sie wirken nur für den Gerätewart.
  - `einraeumen` mit `{fahrzeug, automatisch: false}` hält ein Fahrzeug fest (`true` gibt es frei); von Hand beladen hält mit Gerätewart ebenfalls fest. Bisherige Aufrufe bleiben gleich.
  - Ohne Gerätewart ändert sich nichts (Test gegen 0.46.9, Bit für Bit). Mit derselben Beladung von Hand gibt es dieselben Sterne: bequemer, nicht leichter.

## 0.46.9

- Gekoppelte TrainMe-App (Wunsch von Alex, 30.11.2026): Sie darf jetzt ins App-Protokoll schreiben (`POST /api/lebenswelt/app-protokoll`, Lesen bleibt der vollen Lebenswelt vorbehalten) und die Uhrwerte der eigenen Person für den Fitness-Check holen (`GET /api/lebenswelt/garmin/heute`). Bisher lehnte die Freigabe für TrainMe-Geräte beides mit 403 ab, deshalb kamen weder die Einträge des Pausentimers noch VO2max und Fitnessalter an. Die TrainMe-App hält abgelehnte Einträge auf dem Gerät und schickt sie jetzt nach. In der Fitness-Welt liefert `garmin/heute` wie bisher 403.

## 0.46.8

- Neue Einsatzart „Adventskranz in Brand“ (`b_adventskranz`, Freigabe KW 47): Kleinbrand B 1 im Nachbarhaus, nur vom 1. Dezember bis 6. Januar. Mindestens zwei Kräfte mit Kleinlöschgerät, optimal Staffel mit Lüfter, Wärmebildkamera und Rauchverschluss. Ohne Preis: Sie kommt in der Freischaltreihe nach dem Wespenstich an einem 5-Sterne-Tag dran, wie alle Einsatzarten. Gilt genauso in der Fitness-Welt, weil das Handy mit demselben Regelwerk rechnet.

## 0.46.7

- Einsatzspiel ohne Level, mit fester Reihenfolge und Gebäuden als Hürden (Wunsch von Alex, 17.11.2026). Gilt genauso in der Fitness-Welt.
  - Neue feste `FREISCHALTREIHE` im Regelwerk: 97 Schritte über alle Dienste im Wechsel (Feuerwehr, Polizei, Bauhof, Werkstatt, Rettungsdienst, DRK, DLRG, THW), Vorgänger immer vorher, Wasser-Einsätze der Feuerwehr erst nach der DLRG-Wachstation, Sport-Einsätze nach dem Sportplatz, Großlagen am Ende. Jeder 5-Sterne-Tag schaltet genau den nächsten Schritt frei, nichts wird übersprungen.
  - Meilensteine: Bauhof, Werkstatt, Rettungswache, DRK-Unterkunft, DLRG-Wachstation, THW-Unterkunft, Wertstoffhof, Deponie und Sportplatz müssen gebaut werden, um weiterzukommen. Gute Tage davor werden als Guthaben gemerkt (höchstens 3) und eingelöst, sobald das Gebäude steht.
  - Großlagen werden am Ende der Reihe je an einem 5-Sterne-Tag aktiv (früher ab Level 30 von selbst).
  - Das Level der Lebenswelt ist im Einsatzspiel keine Sperre mehr. Alle `ab_level` (Organisationen, Fahrzeuge, Gebäudestufen, Ausbauten, Sirenen, Gebiete, Krankenhaus, Sportverein, Großlagen) meinen jetzt die Stufe der Reihe (`s.stufe`, 0 bis 30). Organisationen gibt es erst, wenn die Reihe ihren Meilenstein erreicht. Fehlermeldungen sagen „Kommt in der Freischaltreihe nach …“ statt „Erst ab Level N“. Die Höchstzahl der Einwohner in Elbe Springs bleibt am echten Level (Wirtschaft der Stadt).
  - Neue Felder im Stand: `reihe`, `freischalt_guthaben`, `stufe`, `naechster_schritt`, `eingeloest`, `tage[tag].gemerkt`; `naechste_freischaltung` ist `null`, solange ein Meilenstein davor steht. Bestehende Stände werden ohne Verlust übernommen: Was freigeschaltet oder aktiv ist, bleibt und zählt als erledigt, schon gebaute Gebäude bleiben nutzbar.
  - Viertel und Einsatzkräfte sind Pflicht (Wunsch von Alex, 17.11.2026, „blockausbau ... die müssen pflicht sein“): Neue Meilensteine „<Dienst>: n Einsatzkräfte“ (Wohnhäuser, Personal oder Mitglieder, nach `mindestens.personen` der folgenden Einsätze und Folgeeinsätze), Gebäude-Meilensteine der Dienste mit Personal verlangen dazu Kräfte (z. B. Bauhof mit einem Gemeindearbeiter, Polizeistation mit zwei Beamten), und Viertel von Elbe Springs werden erschlossen: Kirchweg vor dem Aufzug-Einsatz, Gewerbe vor Bauhof und Werkstatt, Wohnviertel 2 vor 20 Feuerwehrleuten. Neuer Kauf `erschliessung` (Kirchweg und Gewerbe 300, Wohnviertel 2 600, Freizeit und Land 1000 Münzen), neues Feld `s.viertel`. In noch nicht erschlossenen Vierteln entsteht kein Einsatz und wird nichts gebaut. Alte Stände übernehmen einmal, was die App bisher nach dem Level zeigte, und jedes Viertel, in dem schon gebaut ist. Die Höchstzahl der Einwohner ist nie kleiner als die Pflicht der Reihe. Ein Test prüft für jeden Einsatz der Reihe, dass Orte, Kräfte, Gebäude, Geräte und Qualifikationen mit dem bis dahin Pflichtigen erreichbar sind.
  - Doku: `docs/einsatzspiel/FREISCHALTREIHE.md`.

## 0.46.6

- Einsatzspiel: Gutschrift für früher bezahlte Einsatzarten (Wunsch von Alex, 16.11.2026). Seit 0.46.4 kosten Einsatzarten nichts; was seit dem Neustart in Elbe Springs für noch aktive Einsatzarten bezahlt wurde, kommt einmal zurück (davor hat der Neustart schon alles erstattet). Die Simulation vermerkt die Gutschrift als negative Ausgabe `erstattung:einsatzarten` im Kaufbuch und in `einsatzarten_erstattet` (`zeit`, `betrag`). Auf dem Server schreibt das Kaufbuch sie beim nächsten Speichern des Spielstands gut, in der Fitness-Welt das Handy (App ab dem gleichen Tag).

## 0.46.5

- App-Protokoll (Wunsch von Alex, 16.11.2026): Die Lebenswelt-App, auch Lebenswelt Fit, legt technische Ereignisse ab, damit Claude Abstürze, unerwartete Neustarts und den schwebenden Pausentimer nachvollziehen kann. Nur Technik (Art, kurzer Text, ein paar Kennzahlen), keine Inhalte.
  - `POST /api/lebenswelt/app-protokoll` mit `{geraet, name?, tag, eintraege: [{i, z, a, t, d?}]}`: je Person, Gerät und Tag ein Dokument (`typ: applog`), ohne Doppelte, höchstens 600 Einträge je Tag. Tage älter als 14 Tage löscht dieselbe Anfrage.
  - `GET /api/lebenswelt/app-protokoll?tage=3`: alle Protokolle der letzten Tage mit Person und Gerät, nur für die volle Lebenswelt (Fitness-Welt: 403).
  - Die allgemeine Dokumentliste ohne `typ` lässt `applog` aus, damit der Abgleich der App nicht wächst.
  - Startprobe um die neuen Routen erweitert.

## 0.46.4

- Einsatzspiel: Einsatzarten kosten keine Münzen mehr (Wunsch von Alex, 16.11.2026). Nach einem 5-Sterne-Tag (Tagesdurchschnitt ab 4,9) wird um Mitternacht die nächste Einsatzart freigeschaltet und steht dann im Shop zum kostenlosen Übernehmen bereit. `kaufen` mit `art: "einsatzart"` liefert `preis: 0`. Der `preis` im Regelwerk bestimmt nur noch die Reihenfolge der Freischaltung. Schalter `EINSATZARTEN_KOSTENLOS` im Regelwerk. Geräte, Fahrzeuge, Gebäude und Personal kosten weiter Münzen. Schon gekaufte Einsatzarten bleiben, Münzen werden dafür nicht erstattet.

## 0.46.3

- Garmin, Schlafdauer: Der Sensor `sleep_duration` der Integration Garmin Connect zählt nur den Schlaf ab Mitternacht. Wer werktags um 4:30 Uhr aufsteht, bekam deshalb immer etwa 4 h 30 min, egal wann er ins Bett ging (Meldung von Alex, 16.11.2026). `schlaf_min` ist jetzt die Summe der Schlafphasen (Tief-, Leicht- und REM-Schlaf), wie Garmin Connect die Schlafzeit zeigt. Der Wert des Sensors steht zum Vergleich in `schlaf_min_sensor`. Ohne Phasen bleibt der Sensor. Das wirkt auf die Anzeige in TrainMe, die Tagesform vor dem Training und die XP für „Schlafbedarf gedeckt“; schon gespeicherte Tage bleiben, wie sie sind.

## 0.46.2

- Einsatzspiel, neue Regel für die Freischaltung (Wunsch von Alex, 11.11.2026): Nach einem 5-Sterne-Tag, also einem Tagesdurchschnitt von mindestens 4,9 Sternen, wird um Mitternacht genau eine neue Einsatzart freigeschaltet. Vorher musste jeder einzelne Einsatz des Tages 5 Sterne haben und der Vorgänger am selben Tag erfolgreich gewesen sein.
  - Das Level spielt für Einsatzarten keine Rolle mehr: keine Sperre „Erst ab Level“ beim Kauf, und gekaufte Einsatzarten treten unabhängig vom Level auf. Großlagen und Baustellen-Einsätze kommen wie bisher von selbst.
  - Eine gemeinsame Reihe über Feuerwehr, Polizei und die weiteren Dienste: Dran ist die günstigste Einsatzart, deren Vorgänger schon freigeschaltet ist, deren Dienst es im Ort gibt und deren Gebäude steht. Der erste Einsatz eines neuen Dienstes (Werkstatt, Bauhof, später DLRG) wird nicht mehr durch das Level freigeschaltet, sondern reiht sich ein.
  - Der Stand nennt in `naechste_freischaltung`, was der nächste 5-Sterne-Tag bringt. Was schon freigeschaltet ist, bleibt (`freischaltregel: 3`).
- App-Paket ohne Warten: Nachsehen und Herunterladen dauern bei mehreren hundert Dateien länger als 30 Sekunden, Aufrufe über den Proxy von Home Assistant liefen deshalb in eine Zeitüberschreitung. Neu antworten zwei Aufrufe sofort (202), die Arbeit übernimmt ein Minutentakt im Hintergrund:
  - `POST /api/lebenswelt/app-paket?hintergrund=1` (oder `{"hintergrund": true}`): in der nächsten Minute nachsehen und herunterladen, nicht installieren. Ohne Angabe bleibt der Aufruf wie bisher (wartet).
  - `POST /api/lebenswelt/app-paket/auftrag` mit `{"neuer_als": "<Zeitpunkt>", "minuten": 30}`: installieren, sobald eine Version neuer als `neuer_als` bereitliegt, mit demselben Code wie „Installieren“ in der App (`server.json` bleibt). Nach der Frist (Standard 30, 5 bis 120 Minuten) erledigt sich der Auftrag von selbst. `DELETE` bricht ihn ab.
  - `GET /api/lebenswelt/app-paket` zeigt dazu `nachsehen_angefordert` und `auftrag` (`seit`, `neuer_als`, `bis`, `stand`: `wartet`, `erledigt`, `abgelaufen`, `fehler`, `abgebrochen`, dazu `versuche`, `fehler`, `ende`, `installiert`). Der Zustand liegt in `zustand.json` und übersteht einen Neustart.
  - GitHub wird geschont: Ein Auftrag sieht höchstens alle 2 Minuten nach und nur bis zur Frist, nach 3 gescheiterten Versuchen gibt er auf. Der Takt von 10 Minuten bleibt.
  - Rechte wie bisher: ohne Person 401, Fitness-Welt 403.
- Nur ein Abruf zur Zeit, jetzt auch, wenn zwei Läufe in derselben Sekunde starten (atomare Belegung im Speicher vor der Sperrdatei). Ein gescheiterter Download lässt keinen halben Zwischenordner mehr liegen, alte Zwischenordner abgebrochener Läufe werden aufgeräumt.
- Startprobe: neue Routen, App- und Datenordner liegen dabei im Probeordner statt unter `/data`.

## 0.46.1

- Fitness-Welt: Gartenarbeit (`garten`) zählt als Bewegung in Minuten, wie Nilo schieben. Die Familie sieht sie in der Übersicht, und die Erinnerung am Abend bleibt aus, wenn nur Gartenarbeit eingetragen ist.

## 0.46.0

- Gmail im Posteingang: Eine Claude-Routine legt werktags Mails als Einträge an (`typ: eingang`, `quelle: gmail`, Schlüssel `gmail:<threadId>`) mit Absender, Betreff, Datum, Auszug, Link, Kategorie-Vorschlag und 2 bis 4 Vorschlägen. Entscheidung in der App per Vorschlag oder eigener Eingabe, der nächste Lauf führt sie in Gmail aus.
  - Neue Routen: `GET /api/lebenswelt/gmail`, `POST /api/lebenswelt/gmail/eingang`, `POST /api/lebenswelt/gmail/{id}/entscheidung`, `PATCH /api/lebenswelt/gmail/{id}`, `POST /api/lebenswelt/gmail/abholen`.
  - Eingaben werden geprüft (Längen, erlaubte Aktionen und Status, Label-IDs beim Labeln). Kein Eintrag doppelt, keine Entscheidung wird überschrieben.
  - XP je entschiedener Mail einmal (Regelwerk `POSTEINGANG_XP`: 3 XP, höchstens 30 am Tag), auch beim erneuten Anlegen desselben Threads nicht doppelt. Die Sonntagsprüfung zählt Entscheidungen als Nachweis.
  - Push-Nachricht bei neuen Mails, nur mit der Anzahl.
  - Text der Routine in `docs/integrationen/GMAIL_ROUTINE.md`, Startprobe um die neuen Routen erweitert.

## 0.45.0

- Neue Einsatzart „Person im Aufzug eingeschlossen“ (TH Aufzug, Freigabe KW 44): nach der Türöffnung freigeschaltet, im Rathaus oder in der Arztpraxis. Mindestens zwei Kräfte mit Aufzug-Notbefreiungsset oder Türöffnungswerkzeug, optimal eine Staffel mit Erster Hilfe. Folge: Versorgung durch den Rettungsdienst.
- Neues Gerät „Aufzug-Notbefreiungsset (Dreikantschlüssel, Handrad)“.
- Der Gerätewagen Logistik heißt jetzt GW-L1 und nennt seine Norm (DIN 14555-21). Preis und Beladung bleiben.

## 0.44.2

- Elbe Springs: Die Feuerwehr bekommt einmal eine Klappleiter geschenkt, wenn sie noch keine Leiter hat (`startgeschenk` im Stand). So läuft der erste Einsatz „Katze auf Baum“ sofort, auch ohne Münzen. Bestehende Welten ohne Leiter bekommen sie beim nächsten Fortschreiben, wer schon eine Leiter hat, bekommt nichts dazu.

## 0.44.1

- Fitness-Welt: Reha-Sport (`rehasport`) und Fahrrad (`fahrrad`) zählen als Bewegung. Die Familie sieht sie in der Übersicht, und die Erinnerung am Abend bleibt aus, wenn nur das eingetragen ist.

## 0.44.0

- TrainMe ersetzt das Kraftbuch (Entscheidung vom 26.10.2026). Die Daten von TrainMe liegen je Person in dieser Datenbank: Dokument `trainme`/`stamm` (Profil, eigener Plan, Maxima, Tests, Bandfarben) und je Trainingstag `trainme_tag`/`JJJJ-MM-TT` (Protokoll und erledigte Einheiten). Neuere Zeit gewinnt beim Stamm, Tage werden zusammengeführt, damit zwei Geräte am selben Tag nichts verlieren.
  - `GET /api/lebenswelt/trainme?seit=…` lädt, `PUT /api/lebenswelt/trainme` speichert `{stamm?, tage?}`.
  - `GET /api/lebenswelt/trainme/kraftbuch` liefert die Dokumente des früheren Kraftbuchs für die einmalige Übernahme. Sie bleiben als Archiv stehen.
  - `GET /api/lebenswelt/trainme/gesundheit` liefert die Garmin-Werte der letzten Tage (nur für die Person mit der Uhr) und das letzte Körpergewicht.
- Kopplung je App: `POST /api/lebenswelt/geraete/kopplung` nimmt `ziel` (`fit` oder `trainme`). Je Person und App ein Gerät, eine TrainMe-Kopplung beendet also nicht Lebenswelt Fit. TrainMe lässt sich auch für die volle Lebenswelt selbst koppeln (`ich` in `GET /api/lebenswelt/geraete`). Ein TrainMe-Gerät erreicht nur `/api/lebenswelt/ich` und `/api/lebenswelt/trainme…`. Ältere Kopplungen gelten als Lebenswelt Fit.

## 0.43.3

- Korrektur zu 0.43.0: Gekoppelte Handys und Kopplungscodes heißen jetzt `fit_geraet` und `fit_kopplung`. Der Typ `geraet` war schon für andere Einträge vergeben und seit 0.43.0 versehentlich schreibgeschützt; er ist wieder frei.
- Kopplung: Hat die Person mit Fitness-Welt noch keinen Spielstand, kommt ihr Name aus der Person in Home Assistant (sonst „Papa“), statt der Benutzer-ID.

## 0.43.2

- Beim Installieren eines App-Pakets liegt jetzt auch `manifest.json` im App-Ordner (`www/lebenswelt-…/`). Lebenswelt Fit liest daraus, ob es eine neue Version seiner eingebauten Web-App gibt, und lädt sie.

## 0.43.1

- Die Weiterleitung `lebenswelt_fit` lässt sich jetzt als Integration hinzufügen (Einstellungen → Geräte & Dienste → Integration hinzufügen → „Lebenswelt Fit“), ohne `configuration.yaml`. Die Zeile `lebenswelt_fit:` funktioniert weiterhin.

## 0.43.0

- Lebenswelt Fit läuft lokal auf Papas Handy, ohne Home-Assistant-Anmeldung und ohne Tailscale.
  - Koppeln per QR-Code: `POST /api/lebenswelt/geraete/kopplung` mit `{person}` (nur volle Lebenswelt) erzeugt einen Code, 15 Minuten gültig, einmal verwendbar. `POST /api/lebenswelt/fit/koppeln` mit `{code, name}` tauscht ihn gegen einen Geräteschlüssel. Gespeichert wird nur dessen Hashwert (Dokument `fit_geraet`), je Person ein Gerät. `GET /api/lebenswelt/geraete` listet, `DELETE /api/lebenswelt/geraete/{id}` widerruft.
  - Neue Weiterleitung `lebenswelt_fit` für Home Assistant: Das Add-on legt sie beim Start nach `custom_components/lebenswelt_fit`. Eingeschaltet wird sie einmal mit `lebenswelt_fit:` in `configuration.yaml` und einem Neustart. Sie reicht `/api/lebenswelt_fit/…` an `/api/lebenswelt/…` weiter, nur mit dem Geräteschlüssel als Kopfzeile `X-Lebenswelt-Geraet`. Ohne gültigen Schlüssel geht nur das Koppeln.
  - Das Einsatzspiel rechnet auf dem Handy mit denselben Dateien wie der Server (`GET /api/lebenswelt/fit/einsatzpaket`). Der Schritt bis „jetzt“ steckt dafür in `einsatz/ablauf.js`, den Server und Handy gemeinsam nutzen.
  - `GET /api/lebenswelt/fit/einsatz` übernimmt die Welt aufs Handy. `PUT` sichert sie als `einsatzwelt/stand_geraet`, mit Protokoll. Danach rechnet der Server für diese Person nicht mehr mit, und `/api/lebenswelt/einsatz/*` antwortet für sie mit 409.
  - `GET /api/lebenswelt/fit/umwelt` liefert das Wetter, die Umwelt des Dorfes (Warnungen, Pegel, Abfuhr) und den Ordner der Web-App für Updates. `POST /api/lebenswelt/fit/wunsch` legt einen Wunsch in die Vorschlagsliste.
- Bestehende Routen und Daten bleiben unverändert.

## 0.42.0

- Routinen für wiederkehrende Aufgaben, dienstlich wie privat (Entscheidung vom 26.10.2026). Eine Routine ist ein Dokument `routine` mit `titel`, `rhythmus` (`taeglich`, `wochentage` mit `tage` 0 bis 6, `monatlich` mit `monatstag`), `sphaere`, `bereich`, `kontext`, `aufwand`, `energie` und `pausiert`.
  - Stündlich ab 4 Uhr Ortszeit legt das Add-on die fälligen Aufgaben an (Schlüssel `routine:<id>:<tag>`, Feld `routine`), höchstens eine je Routine und Tag, auch wenn sie gelöscht wurde.
  - Dienstliche Routinen nur an Arbeitstagen laut Kalender (Arbeit, Homeoffice, Dienst), ohne Kalender montags bis freitags.
  - Unerledigtes stapelt sich nicht: Häufige Routinen (täglich, mehrere Wochentage) verfallen am nächsten Morgen, seltene beim nächsten Termin. Verfallene Aufgaben werden weich gelöscht (`verfallen: true`), XP gibt es dafür keine.
  - Die Routine merkt sich `serie` (am Stück erledigt), `beste_serie` und `zuletzt`.
  - `POST /api/lebenswelt/routinen/lauf` legt sofort an, etwa nach dem Anlegen einer Routine in der App.
- Bestehende Routen und Daten bleiben unverändert.

## 0.41.0

- Neue Einsatzart „Rauchmelder piept, niemand öffnet“ (`rwm`, Stichwort B RWM, Freigabe vom 19.10.2026): Staffel nach FwDV 3 mit zwei Atemschutzgeräteträgern und Türöffnungswerkzeug, meist angebranntes Essen (80 % Fehlalarm), sonst folgt ein Wohnungsbrand. Freischaltung nach der Türöffnung, Kaufpreis wie die Türöffnung.
- Neuer Arbeitgeber „Eisdiele am Marktplatz“ (`eisdiele`, eine Stelle) für das gleichnamige Katalog-Gebäude der App.
- Bestehende Einsatzarten, Routen und Daten bleiben unverändert.

## 0.40.0

- Rückfragen zu Paperless-Dokumenten als eigener Eintrag `frage` (Text, `paperless_id`, Dokumenttitel und Link, Status `offen`, `beantwortet` oder `verarbeitet`, Antwort, Zeitstempel). Bisher landeten Rückfragen als Aufgabe, dort wurde der Text abgeschnitten und es gab kein Antwortfeld.
  - `POST /api/lebenswelt/paperless/dokument/{id}/frage` mit `{text}` legt eine Frage an und schickt eine Push-Nachricht.
  - `GET /api/lebenswelt/fragen?status=beantwortet` liefert die Fragen (ohne `status` alle).
  - `PATCH /api/lebenswelt/fragen/{id}` mit `{status: "verarbeitet"}` (optional `antwort`) setzt den Status.
  - Die App zeigt offene Fragen im Posteingang und beantwortet sie in einem eigenen Fenster.
- Neue Option `paperless_link_basis`: von außen erreichbare Adresse von Paperless für Dokumentlinks (zum Beispiel die Adresse, unter der Paperless im Browser aufgeht). Ohne Eintrag bleiben die Links wie bisher.
- Bestehende Routen und Daten bleiben unverändert.

## 0.39.1

- Schneller Start: Die Abgleiche nach dem Start (Garmin, Abfallkalender, App-Paket) laufen in der ersten Minute statt beim Start selbst. Vorher nahm der Server erst Anfragen an, wenn Home Assistant und GitHub geantwortet hatten; nach einem Neustart war die App so bis zu zwei Minuten nicht erreichbar.

## 0.39.0

- Garmin bringt XP für gute Werte, schlechte kosten nichts (Entscheidung vom 19.10.2026): Schlafwert ab 70/80/90 (2/5/8 XP), Schlafbedarf gedeckt (3), Schrittziel erreicht (5), HRV ausgeglichen (2), Body Battery ab 90 (2), höchstens 20 XP am Tag. Gebucht wird der Tag um 23:55 Uhr im Dokument `garmin_tag` (`xp`, `xp_gruende`); abholen mit `POST /api/lebenswelt/garmin/abholen` (letzte 14 Tage). `GET /api/lebenswelt/garmin/heute` liefert dazu `xp_vorschau`. Auf die Einsatzwelt wirkt Garmin weiter nicht.
- Kalender: neue Option `kalender_weitere` (z. B. der Kalender von Julia). Diese Termine stehen je Tag unter `andere` mit `wer` und bestimmen die Art des Tages nie.
- `regelarbeitszeit` je Wochentag: `Mo 06:00-15:00; Di-Do 06:00-15:30; Fr 06:00-12:00` (die einfache Form `07:00-16:00` gilt weiter für Montag bis Freitag). Ein Werktag ohne Regelzeit ist `frei`.

## 0.38.0

Daten aus Home Assistant in der Lebenswelt (Konzept: `docs/integrationen/KONZEPT.md`).

- **Elbpegel** (Integration PEGELONLINE, Option `pegel_entitaet`, sonst automatisch der erste Sensor `…_wasserstand` in cm): alle 10 Minuten mit dem Wetter gelesen. Der Abgleich erkennt Hoch- und Niedrigwasser je Tide und rechnet daraus das mittlere Tidehoch- und -niedrigwasser (Median der letzten 30 Tage, bis dahin Startwerte, `PEGEL` im Regelwerk). Stufen von Niedrigwasser bis sehr schwere Sturmflut (Sturmflut-Einteilung nach BSH als Spielwert), eine Lage hält 12 Stunden. `stand.pegel` mit Wert, Stufe, Lage, Tendenz.
  - Deichverteidigung, Evakuierung bei Hochwasser und die Großlage Elbhochwasser kommen mit echten Pegeldaten nur noch bei passender Lage (`pegel_min`) und werden bei Beginn einer Sturmflut angesetzt; ohne Pegeldaten bleibt es bei den Monaten.
  - Niedrigwasser: Ansaugen an der Elbe dauert 90 s länger.
  - Neuer Ausbau **Pegelmonitor** (Gerätehaus ab Stufe 1): ab erhöhtem Hochwasser gehen Deich und Wasser im Keller 20 % schneller.
- **Unwetter:** neue DWD-Regeln für Gewitter (ab Stufe 2) und Hitze. Neuer Ausbau **Gerätehausbesetzung bei Unwetter** (Gerätehaus ab Stufe 2): Bei einer Warnung ab Stufe 3 warten die Feuerwehrleute, die nicht arbeiten, am Gerätehaus (`stand.bereitschaft`).
- **Müllabfuhr** nach dem Abfallkalender (Option `abfall_kalender`, sonst automatisch der Kalender von Waste Collection Schedule, stündlich): Am Vorabend stellen die Einwohner ihre Tonnen raus, deine stellst du in der App raus (`POST /api/lebenswelt/muell/tonne`, richtige Farbe 10 XP, Serienbonus ab 5 und 10, Nachbarschaftshilfe 3 XP). Am Abholtag fährt je Abfallart ein Müllauto von Haus zu Haus (`abfuhr.wege`, `abfuhr.halte`) und leert nur die passenden Tonnen. XP abholen mit `POST /api/lebenswelt/muell/abholen`. Push um 18 Uhr am Vorabend, wenn deine Tonne noch nicht draußen steht. `GET /api/lebenswelt/muell`, `POST /api/lebenswelt/muell/abgleich`.
  - Neues Gebäude **Deponie** in vier Stufen (Wertstoffhof, Kompostplatz, Umladestation, Deponie), Orte `deponie` und `ortseingang`, Arbeitgeber „Entsorgungszentrum“. Die Müllautos fahren zur Deponie, wenn sie ihre Abfallart annimmt, sonst aus der Stadt; die Haufen stehen in `stand.muell.deponie`.
  - Neue Einsätze: Brand im Müllfahrzeug (nur während einer Abfuhr, dort, wo das Auto hält), Brand auf dem Wertstoffhof, Brand auf der Deponie. In Nächten mit Tonnen an der Straße zusätzlich öfter Mülltonnenbrand. Das Müllauto ist ein Hindernis für Einsatzfahrten in der Nähe.
  - Simulation: von außen angemeldete Einsätze an einer festen Stelle (`stand.angemeldet`, Ort `punkt:x:z`).
- **Garmin:** `GET /api/lebenswelt/garmin/heute` (Schritte, Intensitätsminuten, Schlaf, Body Battery, HRV, Ruhepuls, Trainingsbereitschaft und mehr), um 23:55 Uhr als Dokument `garmin_tag`. Ohne Wirkung auf Spiel und XP.
- **Kalender:** Option `kalender_entitaet` (nur dein Kalender) und `regelarbeitszeit`. `GET /api/lebenswelt/kalender?tage=14` ordnet jeden Tag ein (Dienst, Homeoffice, Urlaub, Feiertag in Niedersachsen, Wochenende, sonst Arbeit vermutet) mit Terminen; stündlich als Dokument `kalender`/`tage`.
- **Paperless-ngx:** Optionen `paperless_url` und `paperless_token`. Der Posteingang kommt alle 15 Minuten in den Eingang der Lebenswelt (`quelle: paperless`, ohne vollen Text) und wird als verarbeitet markiert, wenn er in Paperless den Posteingang verlässt. Routen für Claude und die App: `/api/lebenswelt/paperless` (Stand), `/paperless/suche`, `/paperless/dokument/{id}` (lesen, `PATCH` ändern), `/notiz`, `/aufgabe`, `/paperless/abgleich`.
- `werkzeuge/pruefe-regelwerk.js` verlangte noch die seit 0.37.0 entfallene Sternegrenze bei der Freischaltung und meldete deshalb 57 Fehler; die Prüfung ist angepasst.

## 0.37.0

- Neue Einsatzarten werden nur noch nach einem Tag freigeschaltet, an dem jeder Einsatz 5 Sterne hatte, auch jeder wiederholte Katzen- oder Ruhestörungseinsatz; ein verfallener Einsatz zählt mit 0 Sternen. Wie bisher muss die vorausgesetzte Art an dem Tag erfolgreich gewesen sein, und abgerechnet wird um Mitternacht, also frühestens am Folgetag. Die Tagesbilanz zählt dafür `fuenf` (Einsätze mit 5 Sternen). Das Feld `sterne` in `freischaltung` entfällt.
- Umstellung bestehender Spielstände (`freischaltregel: 2`): Einsatzarten, die nach der alten Regel (Tagesdurchschnitt) freigeschaltet, aber noch nicht gekauft wurden, müssen neu verdient werden. Gekaufte Arten bleiben.

## 0.36.1

- Verletzungen nach Einsätzen gibt es erst ab dem Level, ab dem es das Krankenhaus gibt (`KRANKENHAUS.ab_level`, Level 24). Wer vorher noch im Krankenhaus lag, ist sofort wieder da.
- Beruf `dorf` heißt jetzt „arbeitet in der Stadt“.

## 0.36.0

- Elbe Springs, Einwohner (Entscheidung vom 19.10.2026): Es wohnt nur, wer eingeladen wurde. Zum Start drei Feuerwehrleute mit Namen (umbenennbar); bestehende Kräfte bleiben, fehlende ziehen sofort ein. Die Feuerwehr ist Ehrenamt: Feuerwehrleute bekommen ihren Job neu (Beruf `ohne`, bis du ihn vergibst).
- Neue Rolle `buerger` (Einwohnerin, Einwohner ohne Dienst): rückt nicht aus, kann der Freiwilligen Feuerwehr, dem DRK, der DLRG oder dem THW beitreten (bis zu zwei).
- Einladen per Wohnhaus oder Einliegerwohnung mit Name, Anrede (Frau, Herr) und Aussehen. Einzugsgebühr steigt mit jedem Einwohner (20 Münzen je Einwohner), höchstens 3 + Level Einwohner.
- Neue Kaufart `einladung`: Figuren aus den Geschichten ziehen kostenlos in eine Dienstwohnung ein, jede nur einmal (die Kontaktbeamtin zur Polizei).
- Jobs vergeben und wechseln: `POST /api/lebenswelt/einsatz/personal` mit `job: {beruf, arbeitgeber}` (freie Stellen geprüft) und `aussehen`. Neue Arbeitgeber: Gerätewart, Busfahrer, Briefträger, Lieferfahrer und die zwölf Gebäude aus dem Baukatalog der Stadt; Marsch Mart liegt am eigenen Ort.

## 0.35.0

- Elbe Springs: Die Simulation rechnet mit der Karte der Stadt (Dokument `karte`/`elbe`, von der App aus dem Stadtplan geschrieben): Straßennetz, Orte, Haustüren der Wohnhäuser, Hydranten und Zufallsorte, 10 m je Kachel, ohne Gebiete und Gelände. Damit hängen Alarmwege und Anfahrt von der Lage der Häuser und Wachen in der Stadt ab.
- Das Zusammenführen von Karte und Regelwerk liegt jetzt in `einsatz/karte.js` (reine Funktion, getestet in `test/karte_elbe.test.js`).

## 0.34.0

- Elbe Springs: Die bekannten Einsatzkräfte aus dem Dorf (mit Namen) ziehen beim Neustart gleich mit um und bekommen sofort ein fertiges Wohnhaus, ohne Baukosten. Stände, die schon neu gestartet sind, holen das beim nächsten Fortschreiben nach.
- Elbe Springs: Wer eingestellt wird (Polizei, Rettungsdienst), bekommt mit der Einstellung ein Wohnhaus (Dienstwohnung). Niemand bleibt ohne Wohnung.

## 0.33.0

- Einsatzspiel in Elbe Springs: `POST /api/lebenswelt/einsatz/neustart` (einmalig) setzt Kräfte, Häuser, Geräte, Fahrzeuge, Ausbau und gekaufte Einsatzarten auf Anfang und schreibt die dafür ausgegebenen Münzen über das Kaufbuch gut. Level, Tagesbilanzen und Protokoll bleiben, der alte Stand liegt als `archiv_dorf`. Wer einen Namen hatte, zieht in die ersten neuen Wohnhäuser.
- Neue Kaufart `wohnhaus` (nur in Elbe Springs, gesetzt im Baumodus der App). Bauplätze und Neubaugebiete des Dorfs sind dort gesperrt.
- In Elbe Springs pausieren die Einsätze einer Organisation, solange niemand von ihr dort wohnt oder arbeitet.

## 0.32.1

- App-Update: Der Knopf „Nach Update suchen“ und die Prüfung alle 10 Minuten können nicht mehr gleichzeitig laden (Sperre, eigener Zwischenordner je Lauf). Vorher konnten sie sich den Zwischenordner gegenseitig löschen, dann lag eine unvollständige Version bereit und das Installieren scheiterte mit „no such file or directory“. Eine unvollständige Version wird jetzt erkannt und neu geladen.

## 0.32.0

- Neubaugebiete können einzelne Plätze aus der Karte der App haben (echte Grundstücke oder Plätze an einer Planstraße) statt eines starren Rasters. Bauplätze, Wege und die Baustelle der Erschließung richten sich danach.

## 0.31.0

- Einsätze entstehen nicht mehr im Nebel: Hat eine Einsatzart Orte in freien Gebieten, wählt der Server nur unter diesen.
- Gebäude, deren Gelände noch im Nebel liegt (etwa ein Sportplatz auf einem gesperrten Quadrat), lassen sich erst bauen, wenn das Gebiet freigeschaltet ist.

## 0.30.1

- Gebiete im Nebel kosten mehr (je Ring rund 300, 600, 1000 und 1500 Münzen statt 30 bis 150), passend zu Fahrzeugen und Gebäuden.

## 0.30.0

- Gebiete im Nebel: Die Karte ist in Quadrate geteilt (`GEBIETE` im Regelwerk). Das Startgebiet ist frei, alles andere liegt im Nebel und lässt sich Quadrat für Quadrat kaufen (`kaufe` mit `art: "gebiet"`, `id: "i:j"`), wenn es an ein freies grenzt. Preis und Level steigen mit dem Abstand zum Startgebiet. Besondere Quadrate tragen ein Gelände (THW, Krankenhaus). Gekaufte Quadrate stehen in `stand.gebiete`.
- Bauplätze im Nebel sind erst nach dem Freischalten kaufbar.
- Das Krankenhaus im Dorf (kürzere Liegezeit) braucht jetzt zusätzlich das Krankenhausgelände.
- Die private Karte kann Ursprung, Startgebiet, Grenze und besondere Quadrate ersetzen (`gebiete` im Dokument karte/dorf).

## 0.29.0

- Krankenhaus: Nach jedem Einsatz kann sich eine Einsatzkraft leicht verletzen (1,5 % je Person, bei Brand doppelt, bei technischer Hilfe 1,5-fach; fest nach Einsatz und Person). Niemand stirbt: Sie liegt im Kreiskrankenhaus (48 h) und fällt so lange aus, danach ist sie wieder da. Ab Level 24 gibt es ein Krankenhaus im Dorf, dann sind es 24 h. Im Stand stehen `krankenhaus` {bis, grund, ort} an der Person und `verletzt` am Einsatz.

## 0.28.0

- Fahrzeuge werden je Organisation freigeschaltet: das günstigste ab dem Level der Organisation, jedes teurere ein Level später (`ab_level` im Regelwerk, gleich teure gemeinsam; der RTW gehört zur Grundausstattung der Rettungswache). Früher frei macht ein passender Einsatz: Jede gekaufte Einsatzart schaltet das günstigste Fahrzeug ihrer Organisation frei, das ihre Pflichtgeräte schon in der Grundbeladung hat (z. B. Katze auf Baum das TSF).
- Gekauft werden kann ein Fahrzeug nur, wenn jemand aus der Organisation den nötigen Lehrgang zum Fahren hat (Fahrberechtigung, Führerschein Klasse C usw.); Anhänger brauchen wie bisher ein Zugfahrzeug. Ein schon vorhandener Typ gilt als freigeschaltet.

## 0.27.0

- Einsatzspiel: Einsatzkräfte lassen sich verabschieden (`POST /api/lebenswelt/einsatz/personal` mit `{"ziel": "<id>", "verabschieden": true}`). Die Person zieht weg; war sie die Letzte in ihrem Haus, wird das Haus abgerissen und der Bauplatz ist wieder frei. Ein Bauplatzkauf der letzten 7 Tage wird erstattet (Kaufbuch-Eintrag `erstattung:bauplatz:<id>` mit negativem Betrag). Während eines Einsatzes geht es nicht.

## 0.26.1

- Zurückgenommen: Gekaufte Einsätze entstehen wieder auch dann, wenn für ihre Organisation niemand kommen kann. Wer eine Einsatzart kauft, muss auch für Kräfte sorgen; der Einsatz wartet und verfällt sonst wie gewohnt. Wartende Einsätze werden nicht mehr gestrichen.
- Bleibt: Wasser im Keller an Wohnhäusern der Karte nur, wo ein Haus steht.

## 0.26.0

- Einsatzspiel: Einsätze einer Organisation entstehen nur, wenn überhaupt jemand kommen kann (eigene Mitglieder, Hilfe von außen ab ihrem Level oder die Nachbarhilfe der Feuerwehr). Vorher meldete sich zum Beispiel eine Ruhestörung, obwohl an der Dienststelle noch niemand arbeitete, und wartete dann 24 Stunden. Solche wartenden Einsätze werden still gestrichen, ohne Verfall und ohne Wertung.
- Wasser im Keller an Wohnhäusern der Karte (`keller`) nur dort, wo auf dem Bauplatz ein Haus steht (`ZUFALLSORT_BEWOHNT`).

## 0.25.1

- Sonntagsprüfung XP liest den Spielstand richtig (`daten.state`); vorher galten XP und Level als 0.

## 0.25.0

- Sonntagsprüfung XP (`pb_hooks/xp_pruefung.js`, Sonntag 16 Uhr UTC): Je Person (volle Lebenswelt und Fitness-Welt) werden die XP der Woche aus dem XP-Tagebuch der App (`daten.state.xpTage` im Spielstand) mit den vier Wochen davor und mit den Nachweisen verglichen (erledigte Aufgaben, Unteraufgaben und Vorgänge, Garmin, Kraftbuch-Sätze, Bewegungen). Mehr XP bei entsprechend mehr Erledigtem gilt als Fleiß. Auffällig sind: mehr als doppelt so viele XP ohne passend mehr Nachweise, XP ohne jeden Nachweis, ein Tag mit dreimal so vielen XP wie üblich bei wenig Nachweisen, zwei oder mehr Level in einer Woche ohne Fleiß.
- Ergebnis als Dokument `xp_pruefung` (Schlüssel = Sonntag) bei der Person mit voller Lebenswelt; fällt etwas auf, kommt eine Nachricht an sie, auch wenn es die Fitness-Welt betrifft.
- `POST /api/lebenswelt/xp-pruefung` startet die Prüfung von Hand.

## 0.24.0

- Einsatzspiel, Geländehöhen (`GELAENDE`): Die private Karte der App kann ein Höhenraster in Metern über NHN mitliefern (`gelaende`: Ursprung, Rasterweite, Spalten, Reihen, Höhen). Einsatzarten mit `tief_gewicht` wählen damit tiefer gelegene Orte häufiger: Gewicht 1 + `tief_gewicht` × Meter unter dem Mittel der möglichen Orte, mindestens 0,2. Ohne Höhen bleibt die Auswahl wie bisher.
- Wasser im Keller trifft jetzt auch die Wohnhäuser der Karte (`ort_gruppen: ["keller"]`), tiefer gelegene häufiger.
- Neuer Einsatz „Graben übergelaufen“ (`th_graben`, TH Wasser, nach Wasser im Keller mit drei Sternen): Nach Starkregen ist ein Durchlass unter der Straße verstopft, Wasser steht auf der Fahrbahn. Tauchpumpe und Absicherung nötig, schneller mit Besen und Schaufel, Warnleuchten und Stromerzeuger. Fester Ort `graben`, weitere Durchlässe als Zufallsorte (`durchlass`).
- Deichverteidigung: Qualmwasser tritt am landseitigen Deichfuß auf, an den tiefsten Stellen am ehesten (`ort_gruppen: ["qualmwasser"]`).
- Unwetterwarnung des DWD vor Starkregen oder Dauerregen ab Stufe 3 löst auch „Graben übergelaufen“ aus.
- `hoeheBei` (Höhe an einem Punkt, bilinear) und lesbare Namen der neuen Zufallsorte.

## 0.23.0

- Wird ein Vorgang erledigt (App, Claude, jede Route), werden seine offenen Aufgaben, Teilaufgaben (`eltern` ist eine Aufgabe des Vorgangs) und Unteraufgaben ebenfalls erledigt. Sie bekommen `xp_offen: true` und `erledigt_durch: "vorgang"`, die App bucht die XP wie bei einzeln abgehakten Aufgaben.
- Einmaliger Nachtrag (Migration): dasselbe für alle Vorgänge, die schon erledigt sind.

## 0.22.0

- Einsatzspiel, echte Wetterwarnungen des Deutschen Wetterdienstes (`DWD_WARNUNGEN`): Die Sensoren der Home-Assistant-Integration „DWD Weather Warnings“ werden alle 10 Minuten gelesen (Option `warn_entitaet`, sonst automatisch gefunden). Eine Warnung setzt für ihre Dauer das Spielwetter (Glätte, Schnee, Sturm ab markantem Wetter, Starkregen) und setzt bei Beginn passende Einsätze an: Sturm bringt Baum auf der Straße und Ast auf dem Gehweg, bei Unwetter auch Stromausfall und die Sturm-Großlage (ab Level 30); Glätte bringt Streuen und Unfälle; Starkregen Wasser im Keller. Nur gekaufte Einsatzarten, jede Warnung wirkt einmal.
- `GET /api/lebenswelt/einsatz/stand` liefert die gerade geltenden Warnungen (`warnungen`).

## 0.21.0

- Einsatzspiel, Sirenen im Dorf (`SIRENEN`): Die Motorsirene am Feuerwehrhaus bleibt, dazu kommen Standorte an Grundschule, Marktplatz, Deich, Werkstatt und Sportplatz (freigeschaltet ab Level 4, 7, 11, 15 und 19). Jeder Standort wird in drei Stufen gebaut: Motorsirene, elektronische Sirene mit Akku und Sprachdurchsage, Hochleistungssirene mit digitaler Auslösung durch die Leitstelle. Mehr Reichweite und weniger Auslöseverzug je Stufe.
- Wer mit der Sirene alarmiert wird, reagiert je nachdem, wie gut die nächste Sirene am Haus (oder am Arbeitsplatz) zu hören ist: nah am schnellsten, am Rand schneller, außer Reichweite wie bisher (90 s). Nachts (22 bis 6 Uhr) bringt eine entfernte Sirene weniger, langsamer als bisher wird es nie. Meldeempfänger und App hängen nicht von Sirenen ab.
- Warnung der Bevölkerung: Bei Elbhochwasser, Bombenfund und Scheunenbrand mit Stromausfall wird schneller geräumt, je mehr vom Dorf die Sirenen erreichen. Bei Stromausfall heulen nur Sirenen mit Akku.
- Die elektronische Sirene am Feuerwehrhaus (`sirene_neu`) ist jetzt die zweite Stufe dieses Standorts. Sie wirkt nur noch auf Kräfte mit Sirenenalarm und nicht mehr pauschal auf alle.
- Ausbauten können eine Voraussetzung haben (`voraussetzung`).

## 0.20.0

- Einsatzspiel, Nachttest im Vollausbau (Level 30, 44 Feuerwehrleute, 42 Fahrzeuge, bis zu 19 Einsätze gleichzeitig):
  - Schneller: Wege werden zwischengespeichert, die Fahrzeugauswahl prüft das Gerät vorab. Ein Spieltag rechnet sich in unter einer Sekunde statt in fast zehn.
  - Auswahl nach Fertigzeit: Unter allen passenden Besetzungen gewinnt die, die am frühesten fertig ist (mit etwas Spielraum, dann weniger Fahrzeuge, mehr Leute). Vorher ging bei voller Wehr oft ein Trupp zu Fuß, obwohl ein Fahrzeug viel schneller gewesen wäre (Hecke, Mülltonne, Katze jetzt meist 5 statt 2 bis 4 Sterne).
  - Mülltonne, Brandserie und Silvester gehen auch mit einem Fahrzeug mit Wasser und Strahlrohr (Schnellangriff).
  - Absichern, Ausleuchten und Verkehrsregelung werden nach dem Eintreffen bewertet, nicht nach der Dauer des Auslösers.
  - Der Helfer vor Ort (HvO) wird nur alarmiert, wenn er vor dem Rettungswagen da ist.
  - Fehler behoben: Absturz der Auswahl bei bestimmten Wohnungsbränden.
- Heimweg nach dem Einsatz: Die Kräfte gehen oder fahren vom Gerätehaus nach Hause (`zurueck_fw`). Kommt unterwegs ein neuer Alarm, starten sie dort, wo sie gerade sind (`ZEITEN.heimweg_tempo`).
- Nachbarhilfe (`NACHBARHILFE`): Ist für einen ernsten Feuerwehreinsatz 30 Minuten niemand frei (tagsüber sind viele auf der Arbeit), übernimmt die Nachbarfeuerwehr mit 15 Minuten Anfahrt, höchstens ein Stern. Vorher konnte ein Wohnungsbrand werktags acht Stunden warten.
- Kein zweiter Einsatz an einem Ort, an dem schon einer läuft, auch nicht über Schutzzonen hinweg (zwei Heckenbrände an derselben Stelle).
- Wartende Einsätze werden alle 15 Minuten neu geprüft (`VERFALL.raster_min`).

## 0.19.0

- Einsatzspiel, zufällige Einsatzorte: Einsatzarten mit `ort_gruppen` treten außer an ihren festen Orten auch an Zufallsorten der Karte auf (`ZUFALLSORTE`, von der privaten Karte geliefert). Katze im Baum in allen Bäumen an freien Grünflächen (`baum`), Unfälle, Pannen, Ölspur, Wild, Streuen und andere Straßeneinsätze auf allen Straßen (`strasse`). Ohne Karte bleibt alles wie bisher.
- `ortName` für lesbare Ortsnamen (auch in Push-Nachrichten), `orteVon` für alle Orte einer Einsatzart.

## 0.18.0

- Einsatzspiel, Weg zum Gerätehaus: Zu Fuß und mit dem Rad geht es über den Gehweg entlang der Straßen (`fussroute`), abgekürzt wird nur am Anfang und am Ende über Hof oder Platz, höchstens `ZEITEN.abkuerzung_max` (30 Einheiten, etwa 90 m). Mit dem Auto über die Straße (`strassenroute`), nicht mehr quer durch Gärten. Auch der Trupp zu Fuß zur Einsatzstelle nimmt den Gehweg.
- Hindernisse direkt am Weg vom Haus (`hindernisseAmWeg`, `BAU.verkehr.weg_radius`): Baustellen in lauten Phasen und Pannen oder Unfälle auf der Straße. Zu Fuß und mit dem Rad wird davor gewartet (`zu_fuss_s`), mit dem Auto vorsichtig vorbeigefahren (`fahrzeug_s`).
- Der Plan jeder Einsatzkraft enthält ihren Weg (`weg`: Start, Verkehrsmittel, los, da, Halt an Hindernissen), damit die App ihn genau so zeigt.
- Kein zweiter Einsatz derselben Art an einem Ort, an dem gerade noch einer läuft (keine zweite Katze im selben Baum).

## 0.17.0

- Einsatzspiel: Einsätze verfallen nicht mehr nach wenigen Minuten. Sie warten bis zu einem Tag auf Kräfte (`VERFALL.frist_min`) und werden alarmiert, sobald jemand frei ist oder das fehlende Gerät gekauft wurde. Wer spät kommt, bekommt wenig Sterne: Ab der sechsfachen Zielzeit bleibt ein Stern (neue Stufe in `STERNE.einsatzende`).
- Solange ein Einsatz einer Art wartet, kommt kein zweiter derselben Art dazu. Nach der ursprünglichen Frist wird nur noch alle fünf Minuten neu alarmiert (nach Käufen sofort).
- Folgeeinsätze, die so lange laufen wie ihr Auslöser (Absperren, Ausleuchten, Behandlungsplatz), verfallen spätestens mit dessen Ende.
- Ein Feuer breitet sich nach der ursprünglichen Frist nicht weiter aus, die Arbeit vor Ort wächst also nicht ins Endlose.
- Push-Benachrichtigungen zu Einsätzen gelten bis zum Einsatzende.

## 0.16.0

- Einsatzspiel, alle zusammen (ab Level 30): Sechs Großlagen (`grosslage`), die nicht gekauft werden, sondern ab dem Level selten von selbst kommen: Elbhochwasser, Sturm im ganzen Dorf, Busunfall mit vielen Verletzten, Bombenfund mit Evakuierung (bei Erdarbeiten an einer Baustelle), Scheunenbrand mit Stromausfall, Dorffest-Wochenende. Die Leitstelle alarmiert alle beteiligten Dienste gleichzeitig, das THW kommt wie sonst auf Anforderung. Jede Person ist nie in zwei Einsätzen zugleich.
- Wie oft Großlagen kommen, hängt an der Zusammenarbeit der letzten gemeinsamen Einsätze (`GROSSLAGE`); jede Großlage bewertet selbst die Zusammenarbeit mit der Polizei.
- DRK: Behandlungsplatz bei vielen Verletzten.
- Einsatzarten mit `ab_level`, die an Baustellen hängen, kommen erst ab ihrem Level.

## 0.15.0

- Einsatzspiel, THW-Ortsverband (ab Level 27, `ORGANISATIONEN.thw`): Mitgliedschaft für Bewohner als zweite Organisation (Grundausbildung), Lehrgänge Motorsäge, Kraftfahrer, Elektrofachkraft und Gruppenführung, Unterkunft in vier Stufen (Stufe 0 als Lagerraum in der Scheune, Stufe 3 mit Übungsgelände), MTW, Gerätekraftwagen, Radlader, Geräte der Bergungsgruppe und der Fachgruppen (Netzersatzanlage, Großpumpe, Sandsack-Füllanlage). Ohne eigene Helfer kommt der Ortsverband der Kreisstadt.
- Das THW hat keine eigenen Einsätze, es kommt nur auf Anforderung (`nachforderung`, § 1 THWG): Gebäude abstützen nach Scheunenbrand und Brand im Leerstand, Ausleuchten bei Scheunenbrand, Deichverteidigung und Verkehrsunfall mit mehreren Verletzten (nur nachts, `nur_dunkel`), Großpumpen und Sandsäcke am Deich, Sturmschaden räumen, Notstrom beim neuen Feuerwehreinsatz „Stromausfall im Ortsteil“.
- Nachforderung (`NACHFORDERUNG`): Ohne Gruppen- oder Zugführung vor Ort wird zehn Minuten später angefordert, das steht im Protokoll.

## 0.14.0

- Einsatzspiel, DLRG-Ortsgruppe (ab Level 24, `ORGANISATIONEN.dlrg`): Mitgliedschaft für Bewohner als zweite Organisation mit Rettungsschwimmabzeichen Bronze, das Fitness 40 verlangt (`fitness_min`); Silber ab Fitness 55, Strömungsretter ab 65, dazu Wasserretter, Bootsführer und Wachführer. Wachstation in vier Stufen (Sonnenschirm, Wachturm, Station mit Bootshaus, Steg und Funkraum), Gerätewagen mit Bootstrailer, MTW, Boote und Wasserrettungsgerät. Ohne Mitglieder kommt der Wasserrettungszug des Landkreises.
- Wachdienst (`WACHDIENST`): Ab dem Wachturm sitzen von Juni bis August samstags und sonntags von 11 bis 18 Uhr zwei Mitglieder auf dem Turm. Sie rücken zu Wassereinsätzen in 30 Sekunden aus, Patienten an der Badestelle bekommen sofort Erste Hilfe, und der Feuerwehr fehlen sie in der Zeit.
- Einsätze: Badeunfall (Sommer, mit Rettungsdienst-Teil), Boot treibt manövrierunfähig, Evakuierung bei Hochwasser (mit Betreuung durch das DRK), Strömungsretter bei Person im Eis und Person in der Elbe, Suche am Ufer beim vermissten Kind.
- Lehrgänge und Mitgliedschaften können eine Mindestfitness verlangen (`fitness_min`).

## 0.13.0

- Einsatzspiel, DRK-Ortsverein (ab Level 20, `ORGANISATIONEN.drk`): Ehrenamtliche aus dem Dorf treten über `kaufen` mit `art: "mitgliedschaft"`, `id: "drk"` ein (zweite Organisation neben Feuerwehr, Polizei oder Rettungsdienst, Grundausbildung Sanitätsdienst) und werden wie die Feuerwehr von zu Hause alarmiert. Unterkunft in vier Stufen (Stufe 0 als Gruppenraum im Gemeindehaus an der Bibliothek, Stufe 3 als Katastrophenschutzzentrum ab Level 24), Fahrzeuge PKW Helfer vor Ort, MTW, Gerätewagen Sanitätsdienst und Feldküche (Anhänger), Lehrgänge Betreuung, Verpflegung und Gruppenführung. Ohne Mitglieder kommt die Schnelleinsatzgruppe aus dem Nachbarort.
- Einsätze: Helfer vor Ort (mit Rettungsdienst-Teil), Sanitätswachdienst beim Dorffest (samstags im Sommer) und beim Sportfest (ab Sportplatz Stufe 6), Betreuung nach Wohnungsbrand, Räumung und Brand im Leerstand, Verpflegung beim Deicheinsatz.
- Erste Hilfe für Patienten: vom DRK wie von der Feuerwehr, sofort während eines Sanitätswachdienstes am selben Ort (`wache`), und mit dem Kauf „Paralleler Alarm Helfer vor Ort“ fährt der Helfer vor Ort bei jedem Notfall gleichzeitig mit dem RTW los.
- Lange Einsätze: Mit Verpflegung durch das DRK (Feldküche und Feldkoch frei) geht die Arbeit nach drei Stunden schneller (`RETTUNG.verpflegung_ab_min`).
- Anhänger brauchen ihr eigenes Zugfahrzeug (vorher galt die Liste des Tragkraftspritzenanhängers für alle).

## 0.12.0

- Benachrichtigungen ohne Firebase: Neue Option `ha_benachrichtigung` (notify-Dienst der Home-Assistant-App, z. B. `mobile_app_alex_handy`). Wünsche zur Freigabe, Spaziergänge mit Nilo und fällige Wiedervorlagen beim LKA gehen dann zusätzlich als Benachrichtigung der Home-Assistant-App an die Person mit voller Lebenswelt. Einsätze und Garmin bleiben in der eigenen App. Logik in `pb_hooks/benachrichtigung.js`.
- „Test-Benachrichtigung“ in der App prüft auch diesen Weg.

## 0.11.0

- Einsatzspiel, Rettungsdienst (ab Level 16, `ORGANISATIONEN.rettungsdienst`): Rettungswache in vier Stufen (Stufe 1 als RTW-Stellplatz am Feuerwehrhaus nur tagsüber, Stufe 4 als Lehrrettungswache ab Level 27), Personal (Rettungssanitäter, Notfallsanitäter), Lehrgänge (`rs`, `nfs` nur an der Lehrrettungswache, `desinfektor`), Fahrzeuge KTW, RTW und NEF, zwölf Geräte. Ohne eigene Wache oder wenn kein Fahrzeug frei ist, kommt der RTW der Nachbarwache (`EXTERN`, 14 min, höchstens 3 Sterne).
- Patienten (`patient`: rot, gelb, grün) mit Transport ins Krankenhaus, Übergabe, Rückfahrt und Wiederherstellung (`RETTUNG`, Plan `transport`). Ergebnis im Einsatz (`patient`: stabil, mit Verzögerung, verschlechtert; niemand stirbt). Notarzt (`notarzt`): eigenes NEF mit Notarztvertrag, tagsüber der Rettungshubschrauber, sonst aus der Stadt (Plan `notarzt`). Abzüge für fehlenden oder späten Notarzt und für einen RTW ohne Notfallsanitäter (§ 10 NRettDG).
- Hilfsfrist im Spiel 8 Minuten, der Stand merkt sich die letzten 50 Notfälle (`hilfsfrist`) für den Erreichungsgrad.
- Elf Einsatzarten des Rettungsdienstes mit Freischaltbaum ab dem Krankentransport, dazu Rettungsdienst-Teile in neun bestehenden Einsätzen (erst ab Level 16) und fünf gemeinsame Einsätze von Feuerwehr, Polizei und Rettungsdienst (`ab_level` 16) mit dem neuen Polizei-Teil Blutprobe.
- Leitstelle und Ersthelfer: strukturierte Notrufabfrage (Rettungsdienst wird gleich mit alarmiert), Telefonreanimation, öffentliche Defibrillatoren an vier Orten, Landestelle am Sportplatz. Ausbauten mit `ab_level` und `bereich`.
- Bewohner können als Rettungsdienstler einziehen (`bewohner: {org: "rettungsdienst"}`, Schichtdienst) und zusätzlich in die Feuerwehr eintreten.

## 0.10.0

- Einsatzspiel, Werkstatt mit Abschleppdienst und Bauhof (ab Level 12, `FREISCHALTUNG_LEVEL.werkstatt` und `.bauhof`, neue Organisationen in `ORGANISATIONEN`). Gebäude `werkstatt` und `bauhof` in vier Ausbaustufen (Stufe 0: kein Betrieb im Dorf), Personal über `kaufen` mit `art: "personal"` (`id: "werkstatt"` bzw. `"bauhof"`, begrenzt durch `personal_max`), eigene Geräte, Fahrzeuge (gelbes Rundumlicht, keine Sonderrechte: `ohne_sonderrechte`) und Lehrgänge. Arbeitgeber im Dorf: Kfz-Werkstatt und Bauhof.
- Grundversorgung von außen (`EXTERN`): Ohne eigenen Betrieb kommen der Abschleppdienst aus der Stadt (35 min) und die Straßenmeisterei (60 min), höchstens 3 Sterne. Im Plan steht dann `extern`.
- Einsätze: Panne, PKW im Graben, LKW bei Glätte, Bergung nach Unfall, Falschparker umsetzen, Glätte streuen, Ast auf dem Gehweg, Fahrbahn nachreinigen, Absperrung bei Sturmschaden. `start_level` schaltet eine Einsatzart ohne Vorgänger ab dem Level frei. `sperrt`: Solange der Einsatz offen ist, kostet die Stelle Einsatzfahrten in der Nähe Zeit.
- Folgeeinsätze nur, wenn die Organisation freigeschaltet ist: Unfall und Sachschaden führen zur Bergung, Ölspur und Unfallflucht zur Reinigung durch den Bauhof, Baum auf der Straße zur Absperrung, Falschparker zum Umsetzen.
- Winterdienst: Nach dem Streuen gilt bei Glätte und Schnee eine Weile der Reibwert für Nässe (`gestreut_bis` im Stand).
- Besen und Schaufel gibt es jetzt für alle Organisationen.

## 0.9.0

- Einsatzspiel, gemeinsame Einsätze von Feuerwehr und Polizei (ab Level 8, `FREISCHALTUNG_LEVEL.zusammenarbeit`): Kind im Auto eingeschlossen, Rinder auf der Straße, Mülltonnenbrand in Serie, Ölspur nach Unfallflucht, Gasgeruch mit Räumung der Häuser, LKW verliert Gefahrgut, Brand in leerstehendem Haus, Silvesternacht. Jeder hat einen Polizei-Teil als Folgeeinsatz (Halter ermitteln, Straße sperren, Brandermittlung, Fahndung, Räumung, Vollsperrung, Sachbeschädigung).
- Einsatzarten mit `ab_level` sind erst ab diesem Level kaufbar.
- Bewertung der Zusammenarbeit (`bewertung.zusammenarbeit`, 1 bis 5 Sterne, zählt nicht in die Sterne des Einsatzes): Wie schnell war die Polizei nach der Feuerwehr da (Ziel `gemeinsam.ziel_min`)? Die letzten 20 stehen im Stand unter `zusammenarbeit`. Der Auslöser kennt seinen Partner (`gemeinsam`).
- `bedingung.daten` (MM-TT) für Einsätze an bestimmten Tagen, zum Beispiel Silvester.

## 0.8.0

- Einsatzspiel, Dorfbewohner: Wer in ein Haus zieht, hat einen Beruf. `kaufen` mit `art: "bauplatz"` (und bei der Einliegerwohnung) nimmt `bewohner: {org, beruf, arbeitgeber}` an. Feuerwehr: `beruf: "dorf"` mit einem Arbeitgeber im Dorf (`ARBEITGEBER`, begrenzte Stellen) kommt in der Arbeitszeit vom Arbeitsplatz und braucht 60 s mehr; `beruf: "auswaerts"` fehlt werktags von 7 bis 17 Uhr. Polizei: wohnt im Dorf, Schichtdienst an der Dienststelle, zählt zu deren Personal. Wer schon da war, bleibt „wie bisher“ (`beruf: "frei"`). Ohne `bewohner` gilt das auch für neue Häuser (ältere App-Versionen).
- Mitgliedschaften: `kaufen` mit `art: "mitgliedschaft"`. Polizistinnen und Polizisten mit Haus im Dorf treten mit `id: "feuerwehr"` in die Feuerwehr ein (Grundausbildung als Lehrgang) und rücken außerhalb ihrer Schicht mit aus; Lehrgänge und Schutzausrüstung der Feuerwehr gibt es dann auch für sie (`psa` mit `org`). Eine Person ist nie in zwei Einsätzen zugleich.
- Level der Lebenswelt: Der Server liest es aus dem Spielstand (Summe der Skill-XP) und merkt es sich im Stand (`level`, nur steigend). `FREISCHALTUNG_LEVEL` legt fest, ab wann ein Dienst kommt (Sportverein ab 5, Rettungswache ab 16, alle zusammen ab 30).
- Sportplatz (`GEBAEUDE.sportplatz`, Ort `sportplatz`) in neun Stufen mit Level-Grenzen, eigene Bauphasen für den Rasenplatz (im Winter länger). Sportverein (`mitgliedschaft` `sportverein`) trainiert dienstags und donnerstags um 19 Uhr; Fitness (Start 50) macht schneller zu Fuß, mit dem Rad und bei der Arbeit.
- Stand Version 2, ältere Stände werden beim Laden übernommen.

## 0.7.0

- Fitness-Welt: Neue Option `fitness_personen` (HA-Benutzer-ID oder Anmeldename). Diese Personen bekommen in der App nur die Fitness-Welt: dieselbe Karte, dasselbe Einsatzspiel und derselbe Shop mit denselben Preisen, aber kein Smarthome, keine Aufgaben und kein Kraftbuch. `GET /api/lebenswelt/ich` liefert dazu `profil` (`voll` oder `fitness`).
- Neue Route `GET /api/lebenswelt/familie`: Bewegung der letzten 14 Tage aller Personen, die in der Fitness-Welt etwas eingetragen haben (Schritte, Heim-Physio, Physio in der Praxis, Nilo schieben), dazu ihr Schrittziel. Gelesen wird aus dem Spielstand (`state.bewegungen`), es gibt keine neue Sammlung.
- Updates per Knopf (`POST /api/lebenswelt/app-paket` und `/installieren`) sind für Personen der Fitness-Welt gesperrt (403).
- Spielstände merken sich ihr Profil (Feld `profil`, Migration). Ohne Option `person` arbeitet Claude weiter für die eine Person mit voller Lebenswelt, auch wenn eine Fitness-Welt dazukommt.
- Push-Nachrichten: an die Familie, wenn in der Fitness-Welt „Nilo schieben“ eingetragen wird; um 19 Uhr Ortszeit an Personen der Fitness-Welt, die heute noch nichts eingetragen haben; an die Person, die freigeben soll, sobald Wünsche zur Freigabe (Dokumente `freigabe`) angelegt werden.
- `GET /api/lebenswelt/familie` liefert zusätzlich den Stand der Wünsche (`wuensche`: Vorschlag, Titel, Status, Anmerkung).
- Schiffsverkehr auf der Elbe: neues Programm `ais/ais.py` empfängt AIS-Daten von aisstream.io für einen Umkreis um `zone.home` (Optionen `ais_schluessel`, `ais_radius_km`) und legt die Schiffe mit Lage relativ zum Zuhause in `/data/ais.json` ab. Neue Route `GET /api/lebenswelt/schiffe`. Im Container dafür `python3` und `py3-websockets`, Start über `start.sh`.

## 0.6.2

- Neue Unteraufgaben bekommen beim Anlegen zwei Wochen als `faellig`, wenn keine mitkommt: Aufgaben mit `vorgang` oder `eltern` sowie Dokumente vom Typ `unteraufgabe`. Gilt für App und Claude, nur beim Anlegen; danach lässt sich die Fälligkeit frei ändern.

## 0.6.1

- Vorgänge „Warten auf LKA (KTA PMK)“: Wer einen Vorgang neu auf diesen Status setzt (App, Claude, jede Route), bekommt automatisch eine Wiedervorlage in zwei Monaten als `frist` (am Monatsende gekappt, Ortszeit). Kommt in derselben Änderung eine `frist` mit, bleibt sie stehen. Regeln in `pb_hooks/vorgaenge.js`.
- Einmaliger Nachtrag (Migration): Vorgänge, die schon beim LKA liegen und keine Frist haben, bekommen den 31.10.2026.
- Morgens um 6:30 Uhr (Winterzeit) bzw. 7:30 Uhr (Sommerzeit) eine Push-Nachricht, wenn eine Wiedervorlage heute fällig ist. Die Nachricht nennt nur die Zahl der Vorgänge, keinen Titel und keine Nummer.

## 0.6.0

- Löschwasser im Einsatzspiel: Bei Bränden mit Strahlrohren muss eine Wasserversorgung aufgebaut werden. Gewählt wird die schnellste Quelle: ein Unterflurhydrant (mit Standrohr) oder ein offenes Gewässer wie die Elbe (Pumpe, mindestens zwei A-Saugschläuche, Saugkorb), sofern die B- und C-Schläuche bis dorthin reichen. Leitung verlegen kostet Zeit (`ZEITEN.leitung_m_s`, `wasser_hydrant_s`, `wasser_ansaugen_s`), in der sich das Feuer weiter ausbreitet. Wasser im Tank überbrückt den Aufbau. Ohne erreichbare Quelle gilt der Faktor `nur_tankwasser` bzw. `ohne_wasser`. Der Plan enthält `wasser` (Quelle, Lage, Meter, Verzug).
- Neue Listen `HYDRANTEN`, `HYDRANT_PLAETZE` und `GEWAESSER` im Regelwerk; die private Karte ersetzt sie (Felder `hydranten`, `hydrant_plaetze`, `gewaesser`). Überflurhydranten gibt es nicht.
- Ausbau `hydrant_a` und `hydrant_b`: zwei zusätzliche Unterflurhydranten mit Hinweisschild an den Hydrantenplätzen der Karte.

## 0.5.2

- Einsätze ohne freie Kräfte verfallen nicht mehr sofort: Sie bleiben offen (`wartet: true`, mit Grund), werden zu jeder vollen Minute und direkt nach jedem Kauf neu alarmiert und verfallen erst, wenn ihre Frist abläuft. Wer spät alarmiert wird, kommt entsprechend später an (das kostet wie bisher Sterne).

## 0.5.1

- Schutzzonen im Einsatzspiel: Einsatzarten mit `harmlos: true` (Katze auf Baum, Ruhestörung, Falschparker, Baulärm) dürfen überall stattfinden, alle anderen (Brände, Verletzte, Wasser) nie in einer Schutzzone. Auch Folgeeinsätze und Baustellen-Einsätze halten sich daran. Die Zonen kommen nur aus der privaten Karte (Feld `schutz`), im Regelwerk ist die Liste leer.

## 0.5.0

- Updates der App per Knopf: Das Add-on lädt neue Versionen alle 10 Minuten vom Zweig `app-paket` herunter. Eingespielt wird erst, wenn in der App „Installieren“ getippt wird, und zwar nach `www/lebenswelt-*/` (nur Ordner mit `server.json`, diese Datei bleibt unberührt).
- Neue Optionen `app_quelle` und `app_token`, Zugriff auf den Konfigurationsordner von Home Assistant (nur für diese Ordner genutzt).
- Routen `/api/lebenswelt/app-paket` (Stand, Nachsehen) und `/api/lebenswelt/app-paket/installieren`.
- Android-App: Liegt sie im Paket (`lebenswelt.apk`), kommt sie mit in den App-Ordner.
- Einsatzspiel: Tagesbilanz. Jeder Einsatz bekommt weiter seine Sterne; um Mitternacht (Ortszeit) wird der Durchschnitt aller Einsätze des Tages abgerechnet (verfallene zählen mit 0). Daraus gibt es XP (in der App zum Abholen am Feuerwehrhaus), und neue Einsatzarten werden nur noch freigeschaltet, wenn der Tagesdurchschnitt reicht und die vorausgesetzte Art an dem Tag erfolgreich war. Neue Route `POST /api/lebenswelt/einsatz/sofort` löst zum Ausprobieren sofort einen Einsatz aus.
- Karte: Seitenstraße südlich des Elternhauses (im Straßennetz für die Wege der Einsatzkräfte). Bauplätze bp04, bp06 und bp07 liegen jetzt an ihr, dazu die neuen Bauplätze bp17 bis bp20.
- Eigene Karte: Legt die App ein Dokument `karte` mit Schlüssel `dorf` ab (Wegenetz, Lage der Orte, Bauplätze, Neubaugebiete), rechnet das Einsatzspiel für diese Person damit statt mit der erfundenen Karte des Regelwerks. So bleibt eine Karte nach dem echten Wohnort nur in der eigenen Datenbank. Die Route `/api/lebenswelt/einsatz/regelwerk` liefert dann `KARTE: "privat"`.
- Push-Nachrichten an die Android-App über Firebase (Option `fcm_dienstkonto`): neue Einsätze, neue Garmin-Aktivitäten, Update verfügbar. Routen `/api/lebenswelt/push/geraet`, `/api/lebenswelt/push`, `/api/lebenswelt/push/test`. `openssl` im Container.

## 0.4.0

- Bauen mit Bauzeit: Gebäudestufen, Ausbauten, Häuser und Neubaugebiete werden in Phasen gebaut. Zwei Baukolonnen, Wetterverzug, Behelfsbetrieb während des Umbaus, Baustellen als Hindernis an der Strecke, Einsätze auf der Baustelle, Bauchronik.

## 0.3.0

- Einsatzspiel: Simulation läuft im Hintergrund (Minutentakt), auch wenn die App zu ist. Einsätze entstehen, werden disponiert, bewertet (Sterne) und schalten weitere Einsatzarten frei. Ohne KI, ohne Guthaben.
- Neue Routen unter `/api/lebenswelt/einsatz/` (Regelwerk, Stand, Protokoll, Kaufen, Einräumen, Personal).
- Wetter für die Simulation aus der Wetter-Entität von Home Assistant (Option `wetter_entitaet`), alle 10 Minuten.
- Kaufbuch: Käufe im Einsatzspiel bucht der Server von den Münzen ab; ein Gerät mit älterem Spielstand bekommt die Ausgaben beim Hochladen nachgezogen (Antwort 409 mit berichtigtem Stand).
- `GET /api/lebenswelt/dokumente` ohne `typ` liefert die Dokumente des Einsatzspiels nicht mehr mit.
- Sterne nach Einsatzende statt Eintreffen. Ausrüstung wirkt je Stufe (Tempo, Stolpern, Umziehen, Sicht im Dunkeln, Arbeit), Dunkelheit nach Sonnenzeiten, ohne Verteiler nur ein Strahlrohr. Das Protokoll nennt, was Zeit gekostet hat.
- Dokumente des Einsatzspiels sind über die allgemeinen Dokument-Routen nur lesbar. Ein ungültiger Stand wird nie gespeichert; ein unlesbarer wird gesichert und neu begonnen.

## 0.2.1

- Garmin-Abgleich auf Abruf (`POST /api/lebenswelt/garmin`) mit Rückmeldung.

## 0.2.0

- Dokumentenspeicher für Aufgaben, Vorgänge, Training und mehr (`/api/lebenswelt/dokumente`, `/api/lebenswelt/suche`).
- Zugang für vertraute Apps (Standard: der Home-Assistant-MCP-Server, über den Claude arbeitet).
- Garmin: übernimmt alle 15 Minuten die letzten Aktivitäten aus Home Assistant, ohne GPS-Koordinaten.
- Sonntags werden erledigte Vorgänge anonymisiert.

## 0.1.0

- Erste Version: Spielstand je Home-Assistant-Person, Zugriff nur über Ingress.
