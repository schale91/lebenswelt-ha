# Gerätewart: Fahrzeuge automatisch be- und entladen

Wunsch von Alex (30.11.2026): „und das laden der fahrzeuge mit den richtigen geräten möchte ich automatisch machen
lassen. dafür bitte den neuen job gerätewart schaffen. der ist rund um die uhr beim feuerwehrhaus und kann sich beim
packen verbessern fortgebildet werden etc. aber es hilft ihm größere oder mehr fahrzeuge zu haben damit er gar nicht
umpacken muss oder er das richtige fahrzeug rausgeben kann“, auf Nachfrage: „also das belade und entladen“.

Gilt genauso in der Fitness-Welt (Papa): Das Handy rechnet mit denselben Dateien (`regelwerk.js`, `simulation.js`),
nichts hängt an Aufgaben, Arbeit oder Pomodoro.

## Grundsatz

- **Ohne Gerätewart ändert sich nichts.** Kein neues Feld im Stand, kein neues Ereignis, gleiche Einsatzpläne und Sterne,
  Bit für Bit (Test gegen die Simulation von 0.46.9 aus git). Von Hand beladen geht wie bisher.
- **Mit Gerätewart** packt er selbst, nie schlechter als ein sorgfältiger Spieler von Hand, aber mit Zeitaufwand. Er
  packt nur um, wenn die neue Beladung die Einsatzarten besser abdeckt als die jetzige.
- **Nicht leichter, nur bequemer:** Die Sollbeladung ist genau das, was man auch von Hand laden könnte. Mit derselben
  Beladung von Hand ergibt eine Woche bei Alex' Stand denselben Sterneschnitt (Test). Das Umpacken beim Alarm kostet
  echte Zeit und steht als Faktor im Protokoll.

## Job

`ARBEITGEBER.geraetewart` (gab es schon, bisher nur für die Stadt):

| Feld | Wert | Bedeutung |
| --- | --- | --- |
| `nur_org` | `"feuerwehr"` | Nur wer in der Feuerwehr ist (Hauptorganisation oder Mitgliedschaft), kann den Job bekommen. Einzug mit dem Job nur als Feuerwehr. |
| `stellen_nach` | Gerätehaus-Stufe 0 bis 2: 1, Stufe 3 (Stützpunkt, 4 Stellplätze): 2, Stufe 4 (Schwerpunkt, 7 Stellplätze): 3 | Je mehr Fahrzeuge, desto mehr zu packen. |
| `rund_um_die_uhr` | `true` | Fürs Packen immer da (kein Schichtplan). |

Wer den Job schon vor dieser Version hatte, ohne in der Feuerwehr zu sein (Heinz aus der Geschichte „Der neue
Rüstwagen“ zieht als Bürger ein), behält ihn, packt aber erst, wenn er in die Feuerwehr eintritt (Mitgliedschaft
Feuerwehr, seit 0.48.1 kostenlos, Grundausbildung 16 h). Niemand verliert etwas.

**Einsatz hat Vorrang:** Der Gerätewart ist auch Einsatzkraft. Wird er alarmiert (auch vergeblich), endet seine
Packarbeit; das Fahrzeug behält, was schon drauf ist. Zum Gerätehaus kommt er beim Alarm wie alle über seinen Heimweg
(in der Arbeitszeit Mo bis Fr 7 bis 17 Uhr ist er schon dort, wie bei jedem Job mit Arbeitsplatz am Feuerwehrhaus).
Bewusst kein „immer am Haus“ für die Alarmierung: Das wäre ein Vorteil über die Beladung hinaus (Grundsatz oben).

In der Stadt ist er wie bisher zu festen Zeiten sichtbar bei der Arbeit (`DIENSTZEITEN` in `arbeit.ts`), außerhalb im
Haus. Packt er gerade laut Simulation, trägt er Geräte zwischen Gerätehaus und Fahrzeug, auch außerhalb der Dienstzeit.

## Sollbeladung (`gwSoll`)

Betrachtet werden die Feuerwehrfahrzeuge auf der Wache (frei), die nicht festgehalten sind (`automatisch !== false`).

1. **Bestand (Pool):** Lager plus Beladung dieser Fahrzeuge, ohne Geräte in der Pflege. Festgehaltene Fahrzeuge und
   Fahrzeugmerkmale (Wassertank) zählen als schon abgedeckt.
2. **Bedarf:** Alle übernommenen Feuerwehr-Einsatzarten und ihre Folgeeinsätze (ohne Baustellen-Einsätze). Je Gruppe
   (Pflicht `mindestens.geraete`, dann `optimal.geraete`) die Alternative mit den wenigsten Ladeplätzen, die der Pool
   hergibt.
3. **Verteilen:** Zuerst die Pflicht jeder Einsatzart, möglichst ganz auf einem Fahrzeug, und zwar auf dem, auf das am
   wenigsten dazukommt (Teile, die mehrere Einsatzarten brauchen, liegen nur einmal drauf). Reihenfolge der Fahrzeuge:
   mit Motor (größte zuerst), dann Anhänger, dann Handzugwagen. Dann Pflicht und optimale Ausstattung zusammen. Passt
   etwas nicht auf ein Fahrzeug, wird es auf mehrere verteilt (die Leitstelle schickt sie dann zusammen).
4. **Liegen lassen:** Was nicht gebraucht wird und schon auf einem Fahrzeug liegt, bleibt dort, solange Platz ist.
5. **Lager voll:** Passt der Rest nicht ins Lager (`lager_slots`), kommt er auf ein Fahrzeug mit Platz.

Die Sollbeladung hängt nur von den Mengen ab, nicht davon, wo etwas gerade liegt: kein Hin-und-her-Packen.

**Nur wenn besser (`gwWertung`):** Für jede Einsatzart die beste Kombination aus bis zu drei Fahrzeugen (Anhänger nur
mit Zugfahrzeug): 1000 für die erfüllte Pflicht, 10 je erfüllter optimaler Gruppe, minus 1 je Fahrzeug (ohne Pflicht:
10 je erfüllter Pflichtgruppe). Gepackt wird nur, wenn die Summe für die Sollbeladung höher ist als für die jetzige.
Einzige Ausnahme: Geräte in der Pflege (benutzte Schläuche, Pressluftatmer) auf einem zurückgekehrten Fahrzeug tauscht
er immer gegen frische aus dem Lager; die Pflege zieht mit ins Lager um (Schlauchwäsche, Atemschutzwerkstatt).

## Packen (Ablauf, `geraetewartTakt`)

- Stand: `s.geraetewart = { arbeit: [{ fahrzeug, wer, ab, bis, ein, aus }], naechste }`, nur wenn es einen
  Gerätewart gibt. Erfahrung: `p.packen` (Zahl der Packvorgänge).
- Ereignis `geraetewart` zur Zeit `naechste` (Rang nach allen anderen Ereignissen derselben Zeit). Geweckt wird er nach
  Kauf, Job, Beladung von Hand, Festhalten, neuer Einsatzart (Tagesabschluss), fertigem Bau und beim Alarm zur Rückkehr
  der Fahrzeuge. Sonst zum nächsten Zeitpunkt, an dem sich etwas ändern kann: Arbeit fertig, Person oder Fahrzeug wieder
  frei, Lehrgang oder Krankenhaus vorbei, Pflege vorbei. So ergibt Fortschreiben in Teilen dasselbe wie am Stück.
- Je Takt: fertige Arbeit abschließen (erst ausräumen, Pflege zuerst, so weit das Lager reicht, dann einräumen, so weit
  Platz ist), abbrechen, was nicht mehr geht (Fahrzeug weg oder festgehalten, Gerätewart im Einsatz, Lehrgang,
  Krankenhaus), dann je freiem Platz ein Fahrzeug anfangen: Fahrzeuge, von denen etwas runter muss, zuerst; eingeräumt
  wird, was jetzt im Lager liegt.
- Während er packt, bleibt das Fahrzeug einsatzbereit (mit der alten Beladung). Ein Alarm bricht die Arbeit ab. Das ist
  besser als `belegt_bis` (das Fahrzeug wäre sonst beim Packen gesperrt, schlechter als von Hand).
- **Packzeit** = (90 s + 40 s je Ladeplatz) × Faktor; Teile ohne Platzbedarf zählen 0,25 Ladeplätze.
- **Faktor** = Erfahrung × Lehrgänge. Erfahrung = 0,6 + 0,4 × 30 / (30 + Packvorgänge): 1,0 am Anfang, 0,8 nach 30,
  0,7 nach 90, gegen 0,6.
- **Parallel:** ein Fahrzeug je Gerätewart, mit „Gerätewart Fortbildung“ zwei.

Beispiel: TSF bekommt Pulverlöscher, Klappleiter, Tierhandschuhe, Transportbox, 4 Ölbinder, Besen und Schaufel,
Leitkegel, Warnleuchte (4,25 Ladeplätze) und gibt 3 Steckleiterteile ab (3): 7,25 Ladeplätze, neu (1 + 0) 380 s, also
gut 6 Minuten; nach 30 Packvorgängen mit Lehrgang „Gerätewart“ 380 × 0,8 × 0,85 = 258 s.

## Alarm: das richtige Fahrzeug herausgeben, sonst umpacken

- Die Leitstelle plant wie bisher über alle Fahrzeugkombinationen. Liegt das Nötige schon auf einem Fahrzeug, rückt es
  ohne Verzug aus.
- Mit Gerätewart (nicht im Einsatz, Lehrgang, Krankenhaus) gibt es je Kombination bis zu zwei weitere Varianten: Er
  holt, was fehlt (nur Pflicht; Pflicht und optimal), aus dem Lager oder von einem anderen Fahrzeug auf der Wache auf
  die Fahrzeuge der Kombination, so weit Platz ist (festgehaltene Fahrzeuge weder als Quelle noch als Ziel).
- **Umpackzeit beim Alarm** = (30 s + 25 s je Ladeplatz) × Faktor. Er fängt an, sobald er am Gerätehaus ist.
  Abfahrt = später von (bisherige Abfahrt, Ende des Umpackens + Ausrücken 45 s). Die Differenz steht als Faktor
  `umpacken` (Sekunden, Text „Gerätewart packt um: …“) in den Faktoren des Einsatzes und erklärt Abzüge wie jeder andere
  Grund. Was er umgepackt hat, steht in `plan.umgepackt` (`zuege`, `sekunden`, `verzug_s`).
- **Vorrang ohne Umpacken:** Liegen Varianten innerhalb der Toleranz der Leitstelle (1 Minute oder 8 %), gewinnt die
  ohne Umpacken. Umgepackt wird nur, wenn es klar schneller ist oder anders gar nicht geht.
- **Mehr oder größere Fahrzeuge** heißen: mehr steht fertig gepackt, weniger Umpacken, kürzere Abfahrt (Test „Mehr
  Fahrzeuge“: MTW allein gegen MTW und Kommandowagen; Ölspur 33,7 → 23,8 min, Wasser im Keller 53,3 → 45,1 min).

## Gleichzeitige Einsätze (ab 0.47.0)

Mit übrigem Gerät packt er Reservesätze (die Pflicht einer Einsatzart auf bis zu drei weitere Fahrzeuge), und beim Alarm
lässt er anderen den Vortritt, wenn genug andere da sind. Einzelheiten in [GLEICHZEITIG.md](GLEICHZEITIG.md), Abschnitt 4.

## Lehrgänge (Feuerwehr, wirken nur für den Gerätewart)

| Lehrgang | Voraussetzung | Dauer | Preis | Wirkung (`gw`) |
| --- | --- | --- | --- | --- |
| Gerätewart (NABK) | Truppmann 2 | 40 h | 500 | Packzeit × 0,85 |
| Gerätewart Fortbildung | Gerätewart | 16 h | 400 | Packzeit × 0,8, zwei Fahrzeuge gleichzeitig |
| Atemschutzgerätewart | Atemschutzgeräteträger | 40 h | 700 | Pflege Pressluftatmer × 0,6 |
| Schlauchpflege (Schlauchwart) | Truppmann 2 | 8 h | 200 | Pflege Schläuche × 0,6 |

Die Pflegefaktoren wirken zusätzlich zu den Ausbauten (Schlauchwaschanlage, Schlauchtrockenturm, Atemschutzwerkstatt).
Während des Lehrgangs packt er nicht. Fitness spielt keine Rolle. In der App erscheinen sie in `lehrgangBedarf` nur für
den Gerätewart (sonst würden die Sterne „Ausbildung“ aller Kräfte sinken), in den Verbesserungen der Personenkarte und
in den Sternen der Wache.

## Von Hand bleibt möglich

- `POST /api/lebenswelt/einsatz/einraeumen` mit `{fahrzeug, automatisch: false}` hält ein Fahrzeug fest, mit
  `automatisch: true` gibt man es frei. Bisherige Aufrufe `{fahrzeug, geraet, anzahl, richtung}` bleiben gleich.
- Wer mit Gerätewart von Hand ein- oder ausräumt, hält das Fahrzeug damit fest (sonst würde er es gleich wieder
  umräumen). Ohne Gerätewart bleibt `einraeumen` Bit für Bit wie bisher.
- Lebenswelt Fit: `lokal.ts` reicht den Auftrag unverändert an dieselbe Funktion weiter, nichts nachzubauen.

## Migration

Nichtzerstörend und idempotent: Fehlt `s.geraetewart`, legt `fortschreiben` es an, sobald es einen Gerätewart gibt, und
er schaut sofort nach. `automatisch` fehlt = automatisch, `packen` fehlt = 0. Hört der Gerätewart auf, endet nur die
Arbeit; alle Geräte bleiben, wo sie sind (Test: Summe aus Lager und Fahrzeugen unverändert).

## Balance

Das 4,9-Ziel ändert sich ohne Gerätewart nicht (gleiche Rechnung). Mit Gerätewart gilt (Test „Stand wie bei Alex“,
eine Woche, Handzugwagen, TSF, vier Kräfte, Katze, Mülltonne, Ölspur, Heckenbrand):

| Beladung | Sterneschnitt |
| --- | --- |
| alles im Lager, wie gekauft | 2,1 |
| Gerätewart packt | 2,6 |
| genau so von Hand beladen | 2,6 |

Der Gerätewart spart die Arbeit, nicht die Planung: Ein sorgfältiger Spieler erreicht dasselbe. Beispiele bei Alex'
Stand (Montag 19 Uhr, TSF und Handzugwagen, Geräte wie gekauft im Lager; Zeiten ab Meldung):

| Einsatz | ohne Gerätewart | Gerätewart, Alarm vor dem Packen | Gerätewart, gepackt |
| --- | --- | --- | --- |
| Mülltonnenbrand | zu Fuß mit Löscher, ab 144 s, fertig 20,9 min | packt den Löscher aufs TSF (43 s Verzug), ab 232 s, fertig 13,1 min | TSF, ab 189 s, fertig 12,1 min |
| Ölspur | zu Fuß, fertig 30,6 min | packt um (86 s, davon 41 s Verzug), fertig 24,7 min | TSF, fertig 24,0 min |
| Katze im Baum | zu Fuß mit Leiter, fertig 8,9 min | wie ohne (kein Umpacken nötig) | TSF, fertig 9,0 min |

Mit einem langsamen, ungeübten Gerätewart (Rechenbeispiel 200 s statt 30 s Grundzeit beim Alarm) kostet das Umpacken
beim Mülltonnenbrand 213 s; bei der Ölspur lohnt es sich dann nicht mehr, die Leitstelle schickt den Trupp zu Fuß.
