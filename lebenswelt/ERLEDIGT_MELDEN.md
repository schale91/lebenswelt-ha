# Erledigtes an die Lebenswelt melden

Anleitung für Claude-Sitzungen in anderen Projekten (z. B. Finanzen). Wunsch von Alex (07.12.2026): Was Alex in einer
Unterhaltung mit Claude erledigt, meldet die Sitzung der Lebenswelt. Alex bekommt dafür automatisch XP, ohne selbst
abzuhaken. Ab Add-on 0.50.0.

## Wann melden

- Sobald Alex in der Unterhaltung etwas **wirklich erledigt** hat (überwiesen, abgeschickt, gekündigt, Unterlagen sortiert,
  Antrag ausgefüllt), nicht für Pläne, Entwürfe oder „mache ich morgen“.
- Nur Alex' eigene Erledigungen, nichts von anderen Personen, nichts für die Fitness-Welt.
- Einmal je Sache. Bei Unsicherheit kurz fragen: „Soll ich das der Lebenswelt als erledigt melden?“

## Aufruf

Connector „Homeassistent MCP“, Werkzeug `ha_manage_app` im Proxy-Modus:

```json
{
  "slug": "5c27ab37_lebenswelt",
  "path": "/api/lebenswelt/erledigt",
  "method": "POST",
  "body": {
    "titel": "Testrechnung überwiesen",
    "aufwand": "unter 15 min",
    "energie": "mittel",
    "erledigt_am": "2026-12-07T14:30:00+01:00",
    "quelle": "claude-finanzen",
    "schluessel": "finanzen:2026-12-07:testrechnung"
  }
}
```

## Felder

| Feld | Pflicht | Bedeutung |
|---|---|---|
| `titel` | ja | Kurz, was erledigt ist (höchstens 200 Zeichen). Allgemein formulieren, siehe Regeln. |
| `aufwand` | nein | `unter 2 Min`, `unter 15 min`, `bis 30 min`, `bis 1 Std`, `2 Std und mehr`. Ohne Angabe schätzt die Lebenswelt nach dem Titel (sonst `bis 30 min`). |
| `energie` | nein | `hoch`, `mittel`, `niedrig`. `hoch` bringt 10 XP extra. |
| `bereich` | nein | Name oder Schlüssel eines Bereichs der Lebenswelt. Unbekannt: ohne Bereich. |
| `erledigt_am` | nein | ISO-Zeitpunkt, Standard jetzt. Nicht in der Zukunft, höchstens 31 Tage alt. |
| `quelle` | nein | Kleinbuchstaben, z. B. `claude-finanzen`. Standard `claude`. |
| `schluessel` | empfohlen | Fester Schlüssel für genau diese Erledigung (`A-Z a-z 0-9 : _ . -`, höchstens 120 Zeichen). Dieselbe Meldung mit demselben Schlüssel bleibt eine Aufgabe. |

## Was passiert

- Gibt es eine offene Aufgabe mit diesem Schlüssel oder sehr ähnlichem Titel, wird sie auf „Erledigt“ gesetzt.
- Sonst entsteht eine neue, schon erledigte Aufgabe (`quelle`, `gemeldet_von`).
- Ist am selben Tag schon eine ähnliche Aufgabe erledigt (oder kam der Schlüssel schon), ändert sich nichts.
- Die App bucht die XP beim nächsten Abgleich, einmal je Aufgabe, mit derselben Formel und Tagesgrenze (300 XP für eigene
  Aufgaben) wie beim Abhaken, und zeigt „Von Claude gemeldet: … erledigt“. Die Aufgabe zählt als Nachweis der Sonntagsprüfung.

Antwort:

```json
{ "ok": true, "id": "…", "schluessel": "…", "aufgabe": "neu", "xp_erwartet": 10, "hinweis": "Neue erledigte Aufgabe „…“ angelegt. …" }
```

`aufgabe` ist `neu`, `abgeschlossen` oder `schon erledigt` (dann `xp_erwartet: 0`). `xp_erwartet` ist eine Vorschau
ohne Pomodoro-Faktor; gebucht wird in der App. Fehler: 400 mit `{ok: false, fehler}`, 403 für die Fitness-Welt.
Alex kurz Bescheid geben, z. B. „In der Lebenswelt gemeldet, etwa 10 XP.“

## Regeln

- Nur wirklich Erledigtes von Alex melden, nichts vorwegnehmen.
- Keine dienstlichen Inhalte im Titel: keine Aktenzeichen, Vorgangsnummern, Namen von Beteiligten, Adressen.
- Nichts Vertrauliches (Kontonummern, Beträge, Gesundheitsdaten); allgemein bleiben („Rechnung überwiesen“).
- Keine Doppelmeldung: einen festen `schluessel` verwenden und dieselbe Sache nicht noch einmal melden.
