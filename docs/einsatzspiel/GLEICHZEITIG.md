# Gleichzeitige Einsätze

Wunsch von Alex (02.12.2026): „was passiert wenn einsätze zeitgleich sind heute waren 2 zeitgleich dann schafft die
feuerwehr keine 5 sterne oder. überlege dir eine gute lösung ich möchte das einsätze weiterhin zeitgleich sein können
aber plane ein, dass die nächsten feuerwehrleute zum nächsten einsatz fahren. oder notfalls zu fuß gehen das bedeutet
auch das man mehr feuerwehrleute braucht und dann erneut alarmiert wird. es muss ja auch so sein dass wenn später 6
einsätze zeitgleich sind, dass trotzdem der tag mit 5 sterne gewertet wird. dafür müssen natürlich alle feuerwehrleute
und autos und häuser und lehrgänge ausgebaut sein aber möglich muss es sein“ und „passe natürlich die zeit und die
sternevorgaben sinnvoll an“.

Umgesetzt in Add-on 0.47.0 (`GLEICHZEITIG` in `regelwerk.js`, Simulation in `simulation.js`, Tests in
`test/gleichzeitig.test.js`). Gilt genauso in der Fitness-Welt (Papa): Das Handy rechnet mit denselben Dateien, es gibt
keine neue Route, nichts hängt an Aufgaben, Arbeit oder Pomodoro.

## Wie oft kommt das vor?

Oft. Mit Katze (stündlich), Mülltonne (alle 2 Stunden), Heckenbrand (alle 3 Stunden) und Ölspur (alle 5 Stunden) gibt es
rund 50 Einsätze am Tag. In einer simulierten Woche fiel gut ein Viertel bis knapp die Hälfte davon in einen anderen
eigenen Einsatz (die Kräfte des ersten waren noch nicht wieder einsatzbereit), je kleiner der Stand, desto mehr. Gleichzeitige Einsätze sind also kein Sonderfall, sondern
entscheiden, ob ein Tag den Schnitt von 4,9 Sternen (`FUENF_STERNE_SCHNITT` in der App, `FREISCHALT_SCHNITT` im Add-on)
schafft.

## Was bis 0.46.11 passierte

1. **Vollalarm:** Bei jedem Alarm werden alle verfügbaren Mitglieder der Feuerwehr alarmiert. Die Schnellsten bilden den
   Trupp, höchstens die optimale Stärke.
2. **Wer umsonst kam, war gebunden:** Ohne Meldeempfänger mit Rückmeldung kommen alle zum Gerätehaus. Wer nicht mitfuhr,
   war danach zehn Minuten gebunden (`VERGEBLICH_MS`) und für jeden weiteren Alarm nicht da, obwohl er umgezogen im
   Gerätehaus stand.
3. **Der zweite Einsatz wartete:** Fand die Leitstelle niemanden, wartete der Einsatz und wurde jede Minute neu
   alarmiert. Die ganze Wartezeit zählte gegen die Zielzeit, ab doppelter Zielzeit gab es nur noch 2, später 1 Stern.
4. **Gerät nur einmal:** Der Gerätewart packte jede Einsatzart genau auf ein Fahrzeug. Fuhr dieses Fahrzeug zum ersten
   Einsatz, fehlte dem zweiten das Gerät (zum Beispiel Pressluftatmer für den PKW-Brand), auch wenn im Lager genug lag. Die
   Gerätewarte fuhren oft selbst mit (sie sind meist die Schnellsten am Gerätehaus) und konnten dann nicht umpacken.
5. **Großzügige Leitstelle:** Für eine Mülltonne fuhren auch einmal zwei Fahrzeuge, wenn das eine Minute schneller war.
   Diese Fahrzeuge fehlten dem nächsten Einsatz.

Zahlen aus `test/gleichzeitig.test.js` und denselben Ständen (Montag 19 Uhr, trocken; Katze, drei Minuten später
Mülltonnenbrand):

| Stand | bis 0.46.11 | ab 0.47.0 |
| --- | --- | --- |
| 4 Kräfte, Sirene, TSF | Mülltonne erst nach 12 min alarmiert, fertig nach 29,0 min, 1 Stern | sofort alarmiert (eine Kraft aus der Bereitschaft), fertig nach 16,9 min, 4 Sterne |
| 4 Kräfte, Meldeempfänger mit Rückmeldung | sofort alarmiert, eine Kraft zu Fuß, fertig nach 20,6 min, 2 Sterne | gleich schnell, Ziel der zweiten Einheit: 4 Sterne |
| 9 Kräfte, Sirene, TSF | erst nach 12 min alarmiert, 1 Stern | sofort, zwei Kräfte aus der Bereitschaft, fertig nach 14,1 min, 5 Sterne |
| voll ausgebaut, sechs Einsätze im Minutentakt (unten) | PKW-Brand fertig nach 41,3 min, 2 Sterne, Schnitt 4,67 | alle sofort, Schnitt 5,0 |

Dieselben Fälle auf der Karte von Elbe Springs (Stadtplan der App mit 15 Wohnhäusern, `elbeKarte` über `mitKarte`
gerechnet): Mit 4 oder 9 Kräften und Sirene wartete die Mülltonne bis 0.46.11 zwölf Minuten und bekam 1 Stern, ab 0.47.0
rückt sie sofort aus der Bereitschaft aus und bekommt 5 Sterne (fertig nach 11,8 bzw. 9,2 min); mit Rückmeldung 4 → 4,5
Sterne. Der voll ausgebaute Stand schafft die sechs gleichzeitigen Einsätze dort wegen der kurzen Wege schon vorher mit
5,0 und weiterhin.

## Die Lösung

Grundgedanke wie in einer echten Alarm- und Ausrückeordnung: Gleichzeitige Einsätze bleiben möglich. Für den zweiten
Einsatz alarmiert die Leitstelle die nächsten freien Kräfte (Zweitalarm), nicht die, die schon gebunden sind. Wer
fehlt, wird nachalarmiert, sobald er frei ist. Mehr Kräfte, mehr Fahrzeuge und mehr Gerät machen das schneller; ein
kleiner Stand bekommt weniger Sterne, aber keinen Totalabsturz.

### 1. Bereitschaft am Gerätehaus

Wer zum Alarm ans Gerätehaus kommt und nicht mitfährt, bleibt dort umgezogen in Bereitschaft (so ist es in den
Freiwilligen Feuerwehren üblich: Die übrige Mannschaft besetzt das Gerätehaus, bis die Fahrzeuge zurück sind). Dauer:
bis die Fahrzeuge des Einsatzes wieder einsatzbereit sind, mindestens 10, höchstens 30 Minuten
(`bereitschaft_min`, `bereitschaft_max_min`). Kommt in der Zeit ein zweiter Alarm, sitzt er nach 20 Sekunden auf
(`bereitschaft_s`); wer noch auf dem Weg zum Gerätehaus ist, ist fertig, sobald er ankommt. Danach geht er wie bisher
heim. Im Stand: `p.am_fw = {seit, ab, bis, einsatz}`, im Plan `personen[].bereitschaft = true`, in
`plan.vergeblich[]` zusätzlich `seit` und `ab`.

### 2. Zweitalarm und Nachalarmierung

- Ein Einsatz, der gemeldet wird, während eigene Kräfte noch in einem anderen Einsatz derselben Organisation sind
  (alarmiert oder vor Ort bis zur Einsatzbereitschaft; wer selbst nur wartet, bindet niemanden), bekommt `e.gleichzeitig = {nr, mit, gebunden,
  bereitschaft}`: der wievielte gleichzeitige Einsatz, mit welchen Einsätzen, wie viele Kräfte gebunden sind und wie
  viele in Bereitschaft. Teile derselben Lage (Folgeeinsätze, Großlage) zählen nicht.
- Alarmiert werden alle freien Mitglieder: zu Hause, auf dem Heimweg, in Bereitschaft. Sie rücken mit einem freien
  Fahrzeug aus; gibt es keins oder fehlt darauf das Gerät, zu Fuß mit dem, was sie aus dem Lager tragen (wie bisher).
- Reicht es nicht (zu wenige Leute, kein Gerät), wartet der Einsatz mit dem Grund „… Gebunden im gleichzeitigen
  Einsatz: Heckenbrand. Die Leitstelle alarmiert nach, sobald jemand frei ist.“ und wird jede Minute neu alarmiert. Wenn
  es losgeht, merkt sich der Einsatz `gleichzeitig.nachalarm` (Zeitpunkt), `gleichzeitig.grund` (warum es gedauert hat)
  und `gleichzeitig.warten_s` (Wartezeit, solange die anderen Einsätze die Kräfte banden).
- Die Nachbarhilfe bleibt wie bisher (ernste Einsätze nach 30 Minuten, höchstens 1 Stern).

### 3. Leitstelle disponiert sparsam

Bisher gewann, was am frühesten fertig war; lagen Varianten innerhalb einer Minute oder 8 Prozent, die mit weniger
Fahrzeugen. Neu gilt zusätzlich als gleich gut, was mit Fahrzeug höchstens eine Minute später am Einsatzort ist, bis 80
Prozent der Zielzeit fertig ist (`sparsam_anteil`) und nicht schlechter ausgestattet ist als die schnellste Wahl (keine
optimale Gruppe und keine Regel mehr verletzt). Dann zählen wie bisher wenige Fahrzeuge. So bleiben Fahrzeuge für den
nächsten Alarm im Gerätehaus, ohne dass ein Feuer länger brennt.

### 4. Gerätewart: Reservesätze und Vortritt

- Mit übrigem Gerät belädt der Gerätewart bis zu drei weitere Fahrzeuge mit Motor (`reserve_fahrzeuge`) mit der Pflicht
  einer Einsatzart, damit sie allein ausrücken können. Zuerst Fahrzeuge, die bisher für wenige Einsatzarten gepackt sind,
  dann wo am wenigsten dazukommt; nur Fahrzeuge mit genug Sitzen für die Mindeststärke. Nur die Pflicht, nicht die
  optimale Ausstattung: Sonst lägen Ersatzschläuche auf einem MTW statt im Lager und fehlten nach der Schlauchpflege (in
  der Woche mit kleinem Stand kostete das 0,1 Sterne). Die Bewertung `gwWertung` zählt jedes weitere Fahrzeug mit der
  Pflicht mit 3 Punkten (weniger als eine optimale Gruppe), deshalb packt er nur, wenn es Reserve dazu gibt, und opfert
  nie Ausstattung dafür.
- Beim Alarm lässt der Gerätewart anderen den Vortritt, wenn genug andere da sind und sie höchstens eine Minute später
  fertig sind (`gw_nachrang_s`). Er bleibt am Gerätehaus und packt beim nächsten Alarm um.

### 5. Zeiten und Sterne: Ziel der zweiten Einheit

Entscheidung: kein neuer Faktor für den Tag und kein Rabatt nach Anzahl, sondern dieselbe Regel wie in Bedarfsplänen nach
den AGBF-Kriterien. Dort gilt die Hilfsfrist für die erste Einheit (10 Minuten), die zweite Einheit darf 15 Minuten
brauchen. Zeitgleiche Einsätze (Duplizität) sind dort ausdrücklich ein Grund, warum der Erreichungsgrad unter 100 Prozent
liegt. Deshalb:

- **Ziel der zweiten Einheit:** Für einen gleichzeitigen Einsatz gilt `ziel_eintreffen × 1,5` (`ziel_zuschlag` 0,5).
  Die Zielzeit bis zum Einsatzende steigt um denselben Betrag (Katze 8 → 10 min, Mülltonne 10 → 13, Heckenbrand 18 → 22,
  PKW-Brand 20 → 24, Ölspur 25 → 30). Für den dritten bis sechsten Einsatz gilt dasselbe, nicht mehr: Wer mehr
  gleichzeitig schaffen will, braucht mehr Kräfte, Fahrzeuge und Gerät.
- **Wartezeit zählt zur Hälfte:** Musste ein gleichzeitiger Einsatz warten, weil alle Kräfte gebunden waren, zählt die
  Wartezeit bis zur Einsatzbereitschaft der anderen Einsätze nur zur Hälfte (`warten_anteil`). Das misst, was mit den
  verfügbaren Kräften möglich war, ohne Warten umsonst zu machen.
- Der Abzug „Einsatzende“ sagt es. Beispiel mit fünf Kräften, der Heckenbrand bindet alle, die Katze eine Minute später
  wartet 29 Minuten: „Einsatz beendet nach 37,2 Minuten, Ziel waren 10,0. Gleichzeitiger Einsatz: Ziel der zweiten
  Einheit, die Wartezeit auf gebundene Kräfte zählt zur Hälfte (gewertet 22,8 Minuten).“ Das sind 2 Sterne statt 1;
  wer so etwas vermeiden will, braucht mehr Kräfte.
- Die übrigen Abzüge bleiben: Schutzausrüstung, Regeln, ein Feuer, das sich ausgebreitet hat (wer lange wartet, verliert
  hier weiter einen Stern). Die Grenze für den 5-Sterne-Tag bleibt 4,9.

Warum nicht „die Bewertung misst nur, was mit den verfügbaren Kräften möglich war“? Das würde einen Einsatz, für den
niemand da war, genauso gut bewerten wie einen schnellen, und dann lohnte kein weiteres Haus. Die halbe Wartezeit liegt
dazwischen: Ein kleiner Stand verliert Sterne, stürzt aber nicht auf 1 ab.

## Machbarkeit: voll ausgebaut, sechs gleichzeitig

Test „Voll ausgebaut“ in `test/gleichzeitig.test.js`: 15 Wohnhäuser mit Einliegerwohnung (30 Kräfte wie in Elbe Springs
mit beiden Wohnvierteln), App-Alarmierung, Fahrrad, E-Bike und Auto, alle Lehrgänge, beste Schutzausrüstung,
Schwerpunktfeuerwehr mit Ausbauten, HLF 20, LF 10, MLF, TSF-W, RW, MTW, ELW 1, drei Gerätewarte, jede Einsatzart viermal
mit Gerät; Polizeistation mit acht Kräften und vier Streifenwagen. Heckenbrand, Ölspur, Katze, Mülltonne, Türöffnung
und PKW-Brand im Abstand von 0, 1 und 2 Minuten:

| Abstand | Ergebnis |
| --- | --- |
| alle zugleich | jeder Einsatz sofort, eigenes Fahrzeug oder zu Fuß, alle 5 Sterne, Tag 5,0 |
| 1 Minute | der PKW-Brand ist der sechste gleichzeitige; eingetroffen nach 2:29 min, fertig nach 20,4 min (Ziel 24), Tag 5,0 |
| 2 Minuten | Tag 5,0 |
| 1 Minute, bis 0.46.11 | PKW-Brand ohne Pressluftatmer (alle auf dem RW), zu Fuß, fertig nach 41,3 min, 2 Sterne, Tag 4,67 |

Ohne genug Gerät geht es nicht: Mit nur einem Satz Pressluftatmer wartet der PKW-Brand auf das Fahrzeug vom ersten
Einsatz. Mehr Geräte, mehr Fahrzeuge und mehr Kräfte sind damit genau das, was beim Gleichzeitigen hilft.

## Woche mit kleinem und mittlerem Stand

Montag bis Montag, trocken, Katze, Mülltonne, Ölspur, Heckenbrand, ein Gerätewart. Schnitt aller Einsätze
(gleichzeitige in Klammern):

| Stand | bis 0.46.11 | ab 0.47.0 |
| --- | --- | --- |
| 4 Kräfte, TSF, Handzugwagen, Sirene | 3,62 (2,40) | 4,05 (3,42) |
| 9 Kräfte, TSF, Handzugwagen, Sirene | 4,07 (3,09) | 4,56 (4,31) |
| 9 Kräfte, TSF, MTW, Rückmeldung | 4,78 (4,52) | 4,75 (4,65) |
| 15 Kräfte, TSF, MTW, Rückmeldung | 4,71 (4,52) | 4,80 (4,63) |

Ein Tag mit 4,9 bleibt bei vielen Katzen und nur zwei Fahrzeugen schwer: Engpass sind dann Fahrzeuge und Gerät, nicht die
Kräfte. Über sechs Startwerte gemittelt liegt der Stand mit 9 Kräften und Rückmeldung bei 4,79 statt 4,74.

## Anzeige in der App

- Einsatzfenster: Kasten „gleichzeitig“ unter dem Ablaufbalken (der wievielte, neben welchen Einsätzen, Zweitalarm mit
  Kräften aus der Bereitschaft oder Nachalarmierung mit Grund, Ziel der zweiten Einheit); im Zeitstrahl „Zweitalarm“ bzw.
  „Nachalarmierung“ statt „Alarmierung“, Ziele mit Zuschlag; bei den Einsatzkräften „war in Bereitschaft am
  Gerätehaus“; „Sterne nach Zeit“ rechnet wie der Server (`zeitWertung`, `gleichzeitigZeilen` in `app/src/einsatz/sicht.ts`).
- Protokoll in der Wache: dieselben Sätze beim letzten Einsatz je Art; wartende Einsätze nennen den Grund mit den
  Einsätzen, in denen die Kräfte gebunden sind.
- Einsatzart-Fenster, letzte Einsätze: „2. gleichzeitig“ bzw. „nachalarmiert“.

## Übernahme bestehender Stände

Einmal beim ersten Fortschreiben (`gleichzeitigUebernehmen`, Merker `s.gleichzeitig = 1`), nichtzerstörend und
idempotent: Wer nach einem Alarm umsonst am Gerätehaus war und deshalb noch gebunden ist (`plan.vergeblich` ohne
`seit`), ist ab jetzt dort in Bereitschaft. Der Gerätewart schaut gleich nach, ob er Reservesätze packen kann. Laufende
Einsätze werden ohne Zuschlag fertig bewertet (sie haben kein `gleichzeitig`). Gilt für Alex auf dem Server und für
Papas Spielstand auf dem Handy, sobald das Handy das neue Einsatz-Paket hat. Neue Felder sind alle optional; eine ältere
App zeigt sie nicht an, rechnet aber richtig.

## Ohne `GLEICHZEITIG`

Fehlt der Eintrag im Regelwerk, rechnet die Simulation Bit für Bit wie 0.46.11 (Test gegen git). Der Gerätewart-Test
„Ohne Gerätewart ändert sich nichts“ vergleicht deshalb ohne `GLEICHZEITIG` mit 0.46.9.
