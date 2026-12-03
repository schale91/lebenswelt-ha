# Stadtumbau Elbe Springs: Anfahrt zum Gerätehaus

Wunsch von Alex (02.12.2026): „die fahrzeuge sollen einen messbaren einfluss auf die zeit haben. setze dafür das
häuserviertel nach ganz unten links. darüber die ortsmitte, dann mein alltag und dann wache, mache aber die straße rechts
von der ortsmitte als dauerbaustelle wo keiner durch kommt und schließe die straße um den ortsrand damit die leute dann
einmal über den fluss ganz hoch wieder über den fluss zum feuerwehrhaus müssen.“ und „passe natürlich die zeit und die
sternevorgaben sinnvoll an“.

Entscheidungen von Alex nach Abwägung (die kleinere Lösung mit Brückensanierung war empfohlen):

1. Der große Umbau wird gemacht.
2. Die Sperrungen gelten für alle, auch für Feuerwehr und Polizei mit Blaulicht und für den Stadtverkehr.
3. Sie gelten sofort für alle, auch am Spielanfang zu Fuß und in der Fitness-Welt (Papa).

Entscheidungen von Alex am 03.12.2026, nach dem ersten Stand:

4. Polizei: anpassen. Sie sitzt mit an der Wache oben links und kommt durch die Sperrungen langsamer in den Osten und zum
   Wohnviertel. Sie bekommt einen eigenen, kleineren Zuschlag (Abschnitt 5), so dass der Umweg keine Sterne kostet, sie
   aber nicht leichter wird als vor dem Umbau. Andere Organisationen und das Dorf bleiben unverändert.
5. Zuschlag nach Einsatzart (nicht nach den Fahrzeugen des Spielers): bleibt so.
6. Die Dauerbaustellen bleiben für immer. Es gibt nichts, das sie beendet (kein Ereignis, kein Kauf, kein Ablaufdatum).

Umgesetzt in Add-on 0.48.0 und der App (Zweig `claude/stadt-umbau-anfahrt`). Vorgeschichte und Rechnung vorher:
Analyse vom 02.12.2026 (Abkürzungsfehler, Lage der Viertel, warum das Auto nichts brachte).

## 1. Neue Lage

Die linke Spalte (westlich der Aue) von oben nach unten, so wie Alex es eingezeichnet hat:

| Kacheln | vorher | nachher |
| --- | --- | --- |
| x 0 bis 12, z 6 bis 14 | Mein Alltag (z 6 bis 12) | **Wache** (Feuerwehr, Polizei, Jugendfeuerwehr, Übungshof) |
| x 0 bis 12, z 16 bis 22 | Wohnviertel (z 14 bis 22) | **Mein Alltag** (Dein Haus, Fitnessplatz, Post, Gründerpark mit Dorflinde) |
| x 0 bis 12, z 24 bis 32 | Ortsmitte | Ortsmitte (bleibt) |
| x 0 bis 12, z 34 bis 42 | Kirchweg (später) | **Wohnviertel** (die Häuser der Einsatzkräfte, von Anfang an) |
| x 20 bis 32, z 14 bis 22 | Wache | **Kirchweg** (später, wie bisher in der Freischaltreihe) |

Hafen, Ortsrand, Gewerbe, Wohnviertel 2 und Freizeit bleiben, wo sie sind. Wohin Kirchweg und alte Wache sollen, hatte
Alex offen gelassen: Der Kirchweg zieht auf den frei werdenden Platz der Wache rechts der Aue. Er hat dort wie unten
links eine Straße vorn (Mittelstraße) und hinten (Nordstraße), passt also ohne Umplanung.

Damit jedes Viertel genau so bleibt, wie es gestaltet ist (Gärten, Wege, Hecken, Deko, Lebenszeichen), wandert es als
Ganzes: Wache x − 20, z − 8; Mein Alltag z + 10; Wohnviertel z + 20; Kirchweg x + 20, z − 20. Dafür verläuft die
Nordstraße westlich der Aue eine Feldreihe tiefer (Feldreihe 7 statt 6, also z 14 bis 16), ihre Brücke über die Aue
auch; erst am Ostufer schwenkt sie mit einem Knick (Feld 9:7) zurück in ihre alte Reihe hinter dem Kirchweg. Die Wache
bekommt so ihre acht Reihen, Mein Alltag seine sechs, und die Kreuzung mit der Uferstraße bleibt eine gewöhnliche
Kreuzung (Vorfahrt für die Uferstraße). Vorn an jedem Viertel liegt wie vorher eine Straße, hinten eine Straße oder der
Deich.

Neu von Anfang an liegen: Südrandstraße westlich der Aue und die Uferstraße bis dorthin (Zufahrt zum Wohnviertel), der
Ring um den Ortsrand aus Südstraße bis zur Oststraße und der Oststraße bis zur Nordstraße („schließe die Straße um den
Ortsrand“: ohne diesen Lückenschluss gäbe es mit den Sperrungen keinen Weg zur Wache). Die Südrandstraße östlich der Aue
kommt wie bisher mit dem Gewerbe, der Rest der Oststraße und die Deichstraße Ost mit Wohnviertel 2.

## 2. Sperrungen (Dauerbaustellen)

| Wo | Felder | Warum |
| --- | --- | --- |
| Uferstraße rechts der Ortsmitte, zwischen Marktstraße und Südstraße (Kanalbau) | 6:14, 6:15 | Alex: „die straße rechts von der ortsmitte als dauerbaustelle“ |
| Mittelstraße zwischen Kreisel und Ortsrand, Aue-Brücke (Brückenneubau) | 7:11, 8:11, 9:11 | ohne sie ginge es über den Kreisel genauso lang; Alex hat den Weg nach ganz oben eingezeichnet |

Gesperrt ist für alle: Fahrzeuge mit und ohne Blaulicht, Fahrräder, Fußgänger, Stadtverkehr, Müllabfuhr. Die Marktstraße
bleibt vom Kreisel aus erreichbar (Anlieger bis Marktstraße), der Kirchweg von der Oststraße.

So sieht es aus (deutsche Art, nichts im Rasen; App `src/stadt/dauerbaustelle.ts`, Daten in `sperrung.ts`):

- An jedem Ende eine Vollsperrung quer über die ganze Fahrbahn und beide Gehwege: rot-weiße Absperrschranken auf
  Fußplatten mit gelben Warnleuchten (nachts leuchtend), davor eine gelbe Querlinie. An der Schranke Zeichen 250 (Verbot
  für Fahrzeuge aller Art) mit Zusatz „Baustelle“, auf dem Gehweg Zeichen 259 (Verbot für Fußgänger).
- An den Kreuzungen davor gelbe Umleitungstafeln (Zeichen 455.1 mit Pfeil): an der Ampel Uferstraße/Südstraße von Süden
  „rechts“ und von Westen „geradeaus“, an der Nordstraße von Norden „links“, am Kreisel von Westen „links“ und an der
  Oststraße von Süden „geradeaus“.
- Kanalbau: Graben auf der westlichen Fahrbahnhälfte mit Verbau und Rohr, Erdaushub am Rand, ein Bagger, der gräbt (vier
  Bilder), Bauzaun am Graben, Rohrlager, Material, Baucontainer „Bauleitung“ und ein Bauschild auf dem Gehweg am Ufer.
- Brückenneubau: Asphalt abgefräst, darunter die Fahrbahnplatte mit Bewehrung, Gerüst mit Netz am nördlichen Geländer,
  Turmdrehkran, Baucontainer und Material auf dem gesperrten Stück am Ostufer, Bauschild am Gehweg.
- Neue Sprites aus der Pipeline: `bagger`, `baucontainer`, `rohrlager`; Schranke und Gerüst sind gezeichnet
  (`schilderbild.ts`, Namen `db_schranke_*`, `db_geruest_*`), die Zeichen 250, 259, 455.1 und der Zusatz ebenso.

## 3. Wege und Zeiten

Gerechnet mit der Karte aus dem Stadtplan der App (`test/daten/elbe_karte.json`, geschrieben von
`app/src/stadt/karte_daten.test.ts`) und `heimweg()` des Add-ons, Sirene, Alarm bis umgezogen am Gerätehaus, für das
ungünstigste Haus im Wohnviertel (Bauplatz bp01):

| Verkehrsmittel | vorher (0.47.0) | nachher (0.48.0) |
| --- | --- | --- |
| zu Fuß | 3:04 | 11:28 |
| Fahrrad | 1:46 | 4:51 |
| E-Bike | 1:34 | 3:57 |
| Auto | 1:51 | 3:10 |

Vorher war das Auto langsamer als das Fahrrad (kurzer Weg, Einsteigen und Parken). Jetzt ist die Reihenfolge immer zu Fuß,
Fahrrad, E-Bike, Auto, und das Auto liegt bei jedem Haus des Wohnviertels 32 bis 47 Sekunden vor dem E-Bike. Der Weg
führt über die Südrandstraße, die Uferstraße bis zur Südstraße, über die Aue, die Oststraße hinauf, die Nordstraße zurück
über die Aue und die Uferstraße hinauf zur Wache: auf der Straße 980 m statt vorher 233 m, zu Fuß 956 m statt 206 m
(vorher gerade über die Aue, der Abkürzungsfehler aus Abschnitt 4). Mit dem Parkplatz an der Wache ist
das Auto 20 Sekunden schneller, mit dem Fahrradständer Rad und E-Bike je 5 Sekunden.

Damit das Auto auf so einem Weg wirklich zählt, fährt es jetzt mit 50 km/h statt 40 (`HAUS_AUSBAU.auto.tempo_ms` 14
statt 11) und braucht 30 statt 35 Sekunden zum Einsteigen und Parken. Fahrrad (5 m/s) und E-Bike (7 m/s) bleiben.

Zu Fuß und mit dem Rad darf eine Kraft weiter abkürzen (Abschnitt 4), aber nie über Wasser, durch Gebäude, durch eine
Baustelle oder quer durch ein Viertel: Die Innenflächen der Viertel (0,5 Kacheln vom Rand eingerückt) sind seit dieser
Version ebenfalls Sperrflächen der Karte, sonst ginge es zu Fuß quer durch die Ortsmitte an der Baustelle vorbei.

Wohnviertel 2 (ab Fortschritt 15, östlich am Ortsrand) liegt nur gut 400 m von der Wache entfernt; dort wohnende Kräfte
sind deutlich schneller. Das ist gewollt: Wer später baut, wohnt näher an der Wache.

Feuerwehr-, Polizei- und Rettungsfahrzeuge fahren ab Wache dieselben Straßen; Blaulicht hilft nicht durch die Sperrung.
Die Polizei hat ihre Dienststelle ebenfalls an der Wache und braucht in den Osten und zum Wohnviertel nun länger. Wie viel,
hängt an ihrem Fahrzeug (Alarm bis Eintreffen, gleiche Rechnung vor und nach dem Umbau, Abschnitt 5):

| Fahrzeug der Streife | Hauptstraße Ost | Festplatz | Schule | Nachbarhaus (Wohnviertel) | größter Umweg |
| --- | --- | --- | --- | --- | --- |
| zu Fuß (zwei Beamte) | 2,6 → 6,7 | 2,7 → 7,2 | 3,1 → 9,3 | 3,4 → 11,5 | +8,0 (nachts allein +9,3) |
| Fahrradstreife | 2,3 → 2,7 | 2,3 → 2,8 | 2,0 → 3,3 | 2,0 → 3,8 | +1,8 |
| Streifenwagen | 1,5 → 1,6 | 1,5 → 1,6 | 1,4 → 1,8 | 1,4 → 1,9 | +0,5 |

Nach Westen (Hauptstraße West, Deich) ist die Polizei jetzt etwas schneller, weil die Dienststelle links der Aue liegt.

## 4. Abkürzungsfehler

`ZEITEN.abkuerzung_max` war in Karteneinheiten (30), in Elbe Springs also 300 m: Zu Fuß und mit dem Rad ging es fast
immer gerade, auch über die Aue. Neu: `abkuerzung_max_m` in Metern (90 m wie früher im Dorf), umgerechnet mit
`METER_JE_EINHEIT`, und nur dort, wo die gerade Linie kein Wasser und kein Gebäude quert (`sperrflaechen` der Karte:
Aue, Hafenbecken, Teich, Gebäude, Baustellen). In Add-on (`fussroute`) und App (`fussRoute` in `wegnetz.ts`) gleich.

## 5. Zeit- und Sternevorgaben

Die Zielzeiten der Feuerwehr bekommen in Elbe Springs einen Anfahrtszuschlag nach der Stufe, in der die Einsatzart
dazukommt (`ANFAHRT_ELBE` im Regelwerk, angewendet in `karte.js` über `anfahrtZiele`, nur bei Karten mit `lage: 2`).
Der Zuschlag gilt für Eintreffen und Einsatzende, die Art trägt ihn als `anfahrt_zuschlag_min`, und der Schaden wächst
erst nach Ablauf der verlängerten Zeit:

| Einsatzart kommt dazu bis Fortschritt | gedacht für | Zuschlag | Arten | Beispiele |
| --- | --- | --- | --- | --- |
| 5 | zu Fuß (Spielanfang) | +10 min | 8 | Katze im Baum 4 → 14, Ölspur 10 → 20 |
| 15 | Fahrrad | +3,5 min | 14 | Türöffnung 8 → 11,5, Brandmeldeanlage 8 → 11,5 |
| 30 und später | Auto | +1,5 min | 26 | Wohnungsbrand 8 → 9,5 |

### Polizei (Entscheidung von Alex, 03.12.2026)

Die Polizei hat keinen Weg von zu Hause, aber die Streife fährt von der Wache oben links durch dieselben Sperrungen außen
herum (Tabelle in Abschnitt 3). Ihr Zuschlag (`ANFAHRT_ELBE.polizei`) folgt wie bei der Feuerwehr der Stelle in der
Freischaltreihe, gemessen am Fahrzeug, das die Polizei dort hat: Am Anfang geht sie zu Fuß, die Fahrradstreife gibt es
ab Stufe 1 und günstig, den Streifenwagen ab Stufe 4 für mehr als das Zehnfache.

| Einsatzart kommt dazu bis Fortschritt | gedacht für | Zuschlag | Einsatzarten |
| --- | --- | --- | --- |
| 3 | Fußstreife | +4 min | Ruhestörung, Falschparker, Hilflose Person |
| 15 | Fahrradstreife | +1,5 min | Verkehrsunfall, Wildunfall, Ladendiebstahl, Trunkenheitsfahrt, Einbruch, Schlägerei |
| 30 und später | Streifenwagen | +0,5 min | Vermisstes Kind |

Folgeeinsätze der Polizei bekommen den Zuschlag ihres frühesten Auslösers (`folge_wie_ausloeser`): Verkehr regeln nach
der Ölspur +4, Türöffnung begleiten +1,5, Räumung nach dem Gefahrgut +0,5; ohne Auslöser in der Reihe (Baustellen) +0,5.
Bei der Feuerwehr bleibt es beim letzten Zuschlag für Folgeeinsätze.

Gerechnet mit der Karte vor dem Umbau (aus dem Stadtplan der App vor dem Zweig) und nach dem Umbau, beides mit dem
Add-on 0.48.0, also mit derselben Abkürzungsregel: alle Polizeieinsätze an allen ihren Orten, tagsüber und nachts, in
fünf Lagen (Anfang mit einer Beamtin zu Fuß, zwei zu Fuß, zwei mit Fahrradstreife, zwei mit Streifenwagen, voll ausgebaut
mit acht Beamten und vier Streifenwagen), 970 Fälle:

| | ohne Zuschlag | mit Zuschlag |
| --- | --- | --- |
| weniger Sterne als vorher, mit dem vorgesehenen Fahrzeug | 1 (Ruhestörung nachts allein zu Fuß, 3 → 2) | 0 |
| mehr Sterne als vorher | 0 | 0 |
| weniger Sterne, aber langsamer als vorgesehen (zu Fuß bei Folgeeinsätzen späterer Stufen) | 14 | 7 |

Ein Zuschlag von 4 Minuten auch für Verkehrs- und Wildunfall (bis Fortschritt 5) hätte zwei Fälle leichter gemacht als
vorher (Wildunfall mit einer Beamtin, 3,5 → 4 Sterne); deshalb endet die Fußstreife bei Fortschritt 3. Mit
Fahrradstreife und Streifenwagen ändert sich an den Sternen nichts, der Zuschlag gleicht nur den Weg aus. Alex' Beispiel
Verkehrsunfall Hauptstraße Ost: zu Fuß 2,6 → 6,7 Minuten, 5 Sterne vorher und nachher.

Rettungsdienst und die anderen Organisationen behalten ihre Zielzeiten: Sie sind im Dienst an ihrem Gebäude und haben
keinen Umweg durch die Sperrungen. Die Sternregel selbst (`STERNE`) bleibt, ebenso die Grenze 4,9 für den
5-Sterne-Tag. Das Dorf (ohne Karte von Elbe Springs) rechnet unverändert.

### Zusammen mit gleichzeitigen Einsätzen (0.47.0)

Für einen gleichzeitigen Einsatz gilt das Ziel der zweiten Einheit (`GLEICHZEITIG.ziel_zuschlag`, +50 % der Eintreffzeit);
gerechnet wird es auf die Eintreffzeit mit Anfahrtszuschlag, in Add-on und App gleich. Voll ausgebaut mit Autos
(Simulation unten) kommen sechs Feuerwehreinsätze im Abstand von 0, 1, 2 und 5 Minuten, fünf davon gleichzeitig, mit
den Folgeeinsätzen der Polizei neun Einsätze: alle 5 Sterne, Tagesschnitt 5,0, alle 24 Anfahrten mit dem Auto.

Simulation mit der echten Karte (`test/stadtumbau.test.js`, tagsüber und abends):

- Spielanfang zu Fuß mit drei Kräften: Katze im Baum an der Wache und am Markt 5 Sterne (vorher tagsüber 4), Ölspur 5
  Sterne, tagsüber und abends. Die Kräfte sind nach 10,6 Minuten an der Wache, Eintreffen 15,2 bis 15,8 Minuten bei
  einem Ziel von 14 (Katze, Einsatzende im Rahmen) und 14,7 bis 15,1 bei 20 (Ölspur).
- Mitte mit Fahrrädern (acht Häuser, Gerätehaus Stufe 2): 5 Sterne; dieselbe Lage zu Fuß mindestens drei Einsätze
  schlechter. Das Fahrrad lohnt sich also messbar.
- Voll ausgebaut mit Autos (14 Häuser mit Einliegerwohnung, 28 Kräfte, 8 Polizisten): sechs gleichzeitige Einsätze,
  Tagesschnitt 5,0 (Test: mindestens 4,9), die meisten Kräfte kommen mit dem Auto.
- Polizei (`test/stadtumbau.test.js`, „Polizei: Die Streife fährt außen herum“): Ruhestörung nachts im Wohnviertel mit
  einer Beamtin zu Fuß, gut 13 Minuten unterwegs, 3 Sterne wie vorher (Abzug nur für die Eigensicherung); zu zweit zu Fuß
  und mit der Fahrradstreife jeder frühe Polizeieinsatz an jedem seiner Orte 5 Sterne. Ohne den Zuschlag schlägt der
  Test fehl.

## 6. Umzug gespeicherter Stände

`stadtumbau(R, s)` in `simulation.js` zieht einen Stand von Elbe Springs einmal in die neue Lage um, sobald die Karte der
App `lage: 2` meldet (`R.KARTE_LAGE`). Es läuft in `fortschreiben` und `neuerStand`, also auf dem Server für Alex und auf
Papas Handy (`lokal.ts` rechnet mit denselben Dateien, keine neue Route). Umgezogen werden alle gespeicherten Punkte
(Einsatzorte `punkt:x:z`, Orte von Baustellen und Bauchronik, Wege, Halte und Wasserstellen laufender Einsätze,
angemeldete Ereignisse, Fahrten der Müllabfuhr) mit derselben Verschiebung wie die Viertel. Ids von Orten, Bauplätzen
und Zufallsorten bleiben, die neue Karte sagt, wo sie liegen. Danach steht `s.lage = 2`; ein zweiter Aufruf ändert nichts
(Test). Neue Stände beginnen gleich mit `lage: 2`. Das Dorf und Stände ohne neue Karte bleiben unberührt.

In der App gibt es nichts umzuziehen: Gebäude, Wohnhäuser und Deko stehen auf festen Plätzen (`festerPlan`), die sich mit
den Vierteln verschoben haben.

## 7. Tests

- Add-on: `test/stadtumbau.test.js` (Karte, Weg über den Ring, Abkürzung, Reihenfolge der Verkehrsmittel, Zuschläge
  für Feuerwehr und Polizei, Sterne am Anfang, in der Mitte und voll ausgebaut, Polizei zu Fuß und mit Fahrradstreife,
  Umzug), dazu alle bisherigen Tests.
- App: `karte_daten.test.ts` (Karte als Testdaten, Wegzeiten im Steckbrief wie im Add-on), `dauerbaustelle.test.ts`
  (Absperrung, Zeichen, nichts im Rasen), angepasste Tests für Raster, Vorfahrt, Viertelschilder und Wachausbau.
- Ende zu Ende: `e2e/stadtumbau.e2e.ts` (Alex) und derselbe Ablauf in `e2e/fitness.e2e.ts` (Papa): Stand zieht in die
  neue Lage, Dauerbaustellen stehen, das Wohnhaus zeigt die Zeiten je Verkehrsmittel. `verkehrhilfen.ts` prüft die
  Kreuzungen der neuen Lage.

## 8. Risiken und offene Punkte

- Die App rechnet die Wegzeiten im Steckbrief ohne Hindernisse und Wetter; beim Auto weicht sie bis etwa 5 Sekunden vom
  Add-on ab.
- Laufende Einsätze im Moment des Updates fahren auf ihren gespeicherten Wegen zu Ende; erst neue Einsätze nehmen den
  Umweg.
- Der Zuschlag hängt an der Einsatzart, nicht an den Fahrzeugen des Spielers: Wer später zu Fuß bleibt, bekommt für neue
  Arten weniger Zeit. Das ist gewollt (Fahrzeuge sollen sich lohnen) und von Alex am 03.12.2026 bestätigt. Bei der
  Polizei heißt das: Wer nach Fortschritt 3 noch zu Fuß streift, verliert im Wohnviertel bei manchen Folgeeinsätzen einen
  halben bis ganzen Stern.
- Weil der Zuschlag für alle Orte einer Einsatzart gleich ist, wird es nach Westen (Polizei) oder an Orten nahe der Wache
  etwas leichter als am weitesten Ort. In den gerechneten Fällen ändert das keinen Stern.
- Die Dauerbaustellen bleiben für immer (Entscheidung 6). Wer sie später doch beenden will, müsste Karte (App,
  `sperrung.ts`), Zuschläge und Umzug zusammen ändern.
