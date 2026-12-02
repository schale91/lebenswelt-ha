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
Nordstraße westlich der Uferstraße eine Feldreihe tiefer (z 14 statt z 12): Die Wache bekommt so ihre acht Reihen,
Mein Alltag seine sechs, und an der Uferstraße entsteht eine versetzte Kreuzung, wie sie in deutschen Orten häufig ist.
Vorn an jedem Viertel liegt wie vorher eine Straße, hinten eine Straße oder der Deich.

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

So sieht es aus (deutsche Art, nichts im Rasen):

- An jedem Ende eine Vollsperrung quer über die ganze Fahrbahn und beide Gehwege: rot-weiße Absperrschranken auf
  Fußplatten mit gelben Warnleuchten, davor Zeichen 250 (Verbot für Fahrzeuge aller Art) mit Zusatz „Baustelle“, für
  Fußgänger Zeichen 259 auf dem Gehweg.
- An der Kreuzung davor gelbe Umleitungstafeln (Umleitung mit Pfeil) und eine Vorwegweisertafel „Durchgangsverkehr
  Umleitung über Südstraße und Oststraße“.
- Hinter der Absperrung die Baustelle: aufgerissene Fahrbahn mit Graben und Rohren, Bagger, Bauzaun, Baucontainer und
  Materiallager auf der Fahrbahn; an der Brücke ein Gerüst am Geländer und ein Kran. Alles auf Asphalt oder Pflaster.

## 3. Wege und Zeiten

Siehe Abschnitt 8 (gerechnet mit der Karte aus dem Stadtplan der App und `heimweg()` des Add-ons).

## 4. Abkürzungsfehler

`ZEITEN.abkuerzung_max` war in Karteneinheiten (30), in Elbe Springs also 300 m: Zu Fuß und mit dem Rad ging es fast
immer gerade, auch über die Aue. Neu: `abkuerzung_max_m` in Metern (90 m wie früher im Dorf), umgerechnet mit
`METER_JE_EINHEIT`, und nur dort, wo die gerade Linie kein Wasser und kein Gebäude quert (`sperrflaechen` der Karte:
Aue, Hafenbecken, Teich, Gebäude, Baustellen). In Add-on (`fussroute`) und App (`fussRoute` in `wegnetz.ts`) gleich.

## 5. bis 8.

Werden mit den Zahlen nach der Umsetzung ergänzt: Einsatzfahrten, Zeit- und Sternevorgaben, Migration, Risiken.
