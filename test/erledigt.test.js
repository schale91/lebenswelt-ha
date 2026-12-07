// Erledigt melden (POST /api/lebenswelt/erledigt): node --test test/*.test.js
const test = require("node:test")
const assert = require("node:assert/strict")
const path = require("node:path")

global.__hooks = path.join(__dirname, "..", "lebenswelt", "pb_hooks")
const E = require("../lebenswelt/pb_hooks/erledigt.js")
const X = require("../lebenswelt/pb_hooks/aufgaben_xp.js")

// 2026-12-07 13:00 Uhr MEZ
const JETZT = Date.UTC(2026, 11, 7, 12, 0)

// Kleine Nachbildung der Datenbank mit den Aufrufen, die erledigt.js braucht
class FakeRecord {
  constructor(werte) {
    this.werte = Object.assign({ geloescht: false }, werte || {})
    this.id = this.werte.id || ""
  }
  set(k, v) {
    this.werte[k] = k === "daten" ? JSON.stringify(v) : v
  }
  get(k) {
    return this.werte[k]
  }
  getString(k) {
    return String(this.werte[k] ?? "")
  }
}
global.Record = FakeRecord
global.toString = (x) => (typeof x === "string" ? x : JSON.stringify(x))

function datenbank(start) {
  let n = 0
  const records = (start || []).map((d) => new FakeRecord({ id: "r" + ++n, besitzer: "alex", typ: d.typ || "aufgabe", schluessel: d.schluessel || "s" + n, daten: JSON.stringify(d.daten), geloescht: false }))
  return {
    records,
    findRecordsByFilter(_c, _f, _s, _l, _o, p) {
      return records.filter((r) => r.werte.besitzer === p.b && r.werte.typ === p.t && !r.werte.geloescht)
    },
    findCollectionByNameOrId() {
      return {}
    },
    save(r) {
      if (!r.id) {
        r.id = "r" + ++n
        records.push(r)
      }
    },
    daten(id) {
      return JSON.parse(records.find((r) => r.id === id).werte.daten)
    },
  }
}

const pruefe = (body) => E.pruefeEingabe(body, JETZT)
let zaehler = 0
const neuerSchluessel = () => "claudetest" + ++zaehler

test("Eingabe prüfen: Pflichtfeld, Aufwand und Energie wie bei Aufgaben", () => {
  assert.match(pruefe({}).fehler, /titel/)
  assert.match(pruefe({ titel: "   " }).fehler, /titel/)
  assert.match(pruefe({ titel: "x".repeat(201) }).fehler, /zu lang/)
  assert.match(pruefe({ titel: "Testaufgabe", aufwand: "5 Minuten" }).fehler, /aufwand/)
  assert.match(pruefe({ titel: "Testaufgabe", energie: "sehr hoch" }).fehler, /energie/)
  assert.match(pruefe({ titel: "Testaufgabe", erledigt_am: "gestern" }).fehler, /erledigt_am/)
  assert.match(pruefe({ titel: "Testaufgabe", erledigt_am: "2026-12-09T10:00:00Z" }).fehler, /Zukunft/)
  assert.match(pruefe({ titel: "Testaufgabe", erledigt_am: "2026-10-01T10:00:00Z" }).fehler, /älter/)
  assert.match(pruefe({ titel: "Testaufgabe", quelle: "Claude Finanzen!" }).fehler, /quelle/)
  assert.match(pruefe({ titel: "Testaufgabe", schluessel: "mit leerzeichen" }).fehler, /schluessel/)
  const ok = pruefe({ titel: "  Testaufgabe   erledigen ", aufwand: "bis 1 Std", energie: "hoch", schluessel: "finanzen:2026-12-07:1" })
  assert.deepEqual(ok.werte, { titel: "Testaufgabe erledigen", aufwand: "bis 1 Std", energie: "hoch", erledigt_am: new Date(JETZT).toISOString(), quelle: "claude", schluessel: "finanzen:2026-12-07:1" })
  for (const a of X.AUFWAENDE) assert.equal(pruefe({ titel: "Testaufgabe", aufwand: a }).werte.aufwand, a)
})

test("Ähnliche Titel: gleich nach Normalisierung oder fast dieselben Wörter", () => {
  assert.equal(E.aehnlichkeit("Testaufgabe Ölwechsel", "testaufgabe oelwechsel!"), 1)
  assert.equal(E.aehnlichkeit("Die Testaufgabe erledigen", "Testaufgabe erledigen"), 1)
  assert.ok(E.aehnlichkeit("Testrechnung an die Testfirma überweisen", "Testrechnung Testfirma überweisen heute") >= 0.75)
  assert.ok(E.aehnlichkeit("Testrechnung überweisen", "Testpaket abholen") < 0.75)
  assert.equal(E.aehnlichkeit("Test", "Test anrufen"), 0)
})

test("Neue Aufgabe: erledigt, mit Quelle, geschätztem Aufwand und erwarteten XP", () => {
  const db = datenbank()
  const a = E.melde(db, "alex", pruefe({ titel: "Testformular ausfüllen" }).werte, null, JETZT, neuerSchluessel)
  assert.equal(a.ok, true)
  assert.equal(a.aufgabe, "neu")
  const d = db.daten(a.id)
  assert.equal(d.status, "Erledigt")
  assert.equal(d.quelle, "claude")
  assert.equal(d.gemeldet_von, "claude")
  assert.equal(d.xp_offen, true)
  assert.equal(d.erledigt_am, new Date(JETZT).toISOString())
  // „formular“: bis 1 Std und unangenehm, also 35 · 1,5 = 52,5 → 53
  assert.equal(d.aufwand, "bis 1 Std")
  assert.equal(a.xp_erwartet, 53)
  assert.equal(a.xp_erwartet, X.xpFuerAufgabe({ aufwand: "bis 1 Std", unangenehm: true }))
  assert.equal(a.schluessel, db.records[0].getString("schluessel"))
})

test("Idempotent: dieselbe Meldung zweimal ergibt keine zweite Aufgabe", () => {
  const db = datenbank()
  const w = pruefe({ titel: "Testaufgabe sortieren", schluessel: "test:1" }).werte
  const a = E.melde(db, "alex", w, null, JETZT, neuerSchluessel)
  const b = E.melde(db, "alex", w, null, JETZT + 60000, neuerSchluessel)
  assert.equal(db.records.length, 1)
  assert.equal(b.id, a.id)
  assert.equal(b.aufgabe, "schon erledigt")
  assert.equal(b.xp_erwartet, 0)
  // Ohne Schlüssel: gleicher Titel am selben Tag zählt als dieselbe Meldung
  const c = E.melde(db, "alex", pruefe({ titel: "testaufgabe  Sortieren" }).werte, null, JETZT + 120000, neuerSchluessel)
  assert.equal(c.id, a.id)
  assert.equal(db.records.length, 1)
  // Anderer Schlüssel heißt: etwas anderes, auch bei gleichem Titel
  const d = E.melde(db, "alex", pruefe({ titel: "Testaufgabe sortieren", schluessel: "test:2" }).werte, null, JETZT, neuerSchluessel)
  assert.notEqual(d.id, a.id)
  assert.equal(db.records.length, 2)
})

test("Offene Aufgabe mit ähnlichem Titel wird abgeschlossen statt neu angelegt", () => {
  const db = datenbank([
    { daten: { titel: "Testpaket abholen", status: "In Bearbeitung", aufwand: "unter 15 min", frosch: "2026-12-07" } },
    { daten: { titel: "Testrechnung überweisen", status: "Nicht begonnen" } },
  ])
  const a = E.melde(db, "alex", pruefe({ titel: "testpaket abholen", schluessel: "test:paket" }).werte, null, JETZT, neuerSchluessel)
  assert.equal(a.aufgabe, "abgeschlossen")
  assert.equal(a.id, "r1")
  assert.equal(a.schluessel, "s1")
  assert.equal(db.records.length, 2)
  const d = db.daten("r1")
  assert.equal(d.status, "Erledigt")
  assert.equal(d.status_vorher, "In Bearbeitung")
  assert.equal(d.gemeldet_von, "claude")
  assert.equal(d.meldung, "test:paket")
  assert.equal(d.xp_offen, true)
  assert.equal(d.quelle, "claude")
  // Frosch zählt nur vor 11 Uhr; um 13 Uhr bleibt es bei 10 XP
  assert.equal(a.xp_erwartet, 10)
  // Gleicher Schlüssel noch einmal: schon erledigt
  assert.equal(E.melde(db, "alex", pruefe({ titel: "anderer Titel", schluessel: "test:paket" }).werte, null, JETZT, neuerSchluessel).aufgabe, "schon erledigt")
  // Offene Aufgabe mit dem Schlüssel der Aufgabe selbst
  const b = E.melde(db, "alex", pruefe({ titel: "Überweisung", schluessel: "s2" }).werte, null, JETZT, neuerSchluessel)
  assert.equal(b.id, "r2")
  assert.equal(db.daten("r2").status, "Erledigt")
})

test("Schon in der App abgehakt: keine zweite Aufgabe, keine XP", () => {
  const db = datenbank([{ daten: { titel: "Testaufgabe Keller", status: "Erledigt", erledigt_am: "2026-12-07T08:00:00Z" } }])
  const a = E.melde(db, "alex", pruefe({ titel: "Testaufgabe Keller" }).werte, null, JETZT, neuerSchluessel)
  assert.equal(a.aufgabe, "schon erledigt")
  assert.equal(a.xp_erwartet, 0)
  // An einem anderen Tag ist es etwas Neues
  const morgen = JETZT + 86400000
  const b = E.melde(db, "alex", E.pruefeEingabe({ titel: "Testaufgabe Keller" }, morgen).werte, null, morgen, neuerSchluessel)
  assert.equal(b.aufgabe, "neu")
})

test("Erwartete XP mit Tagesgrenze aus dem Spielstand", () => {
  const db = datenbank()
  const zustand = { eigeneHeute: { datum: "2026-12-07", xp: 290 } }
  const a = E.melde(db, "alex", pruefe({ titel: "Testaufgabe", aufwand: "2 Std und mehr", energie: "hoch" }).werte, zustand, JETZT, neuerSchluessel)
  assert.equal(a.xp_erwartet, 10)
  assert.match(a.hinweis, /Tagesgrenze/)
  // Gestern zählt nicht
  const b = E.melde(db, "alex", pruefe({ titel: "Zweite Testaufgabe", aufwand: "2 Std und mehr", energie: "hoch" }).werte, { eigeneHeute: { datum: "2026-12-06", xp: 300 } }, JETZT, neuerSchluessel)
  assert.equal(b.xp_erwartet, 60)
})

test("Bereich nach Name oder Schlüssel, unbekannt mit Hinweis", () => {
  const db = datenbank([{ typ: "bereich", schluessel: "b-finanzen", daten: { titel: "Testbereich", sphaere: "Privat" } }])
  const a = E.melde(db, "alex", pruefe({ titel: "Testaufgabe eins", bereich: "testbereich" }).werte, null, JETZT, neuerSchluessel)
  assert.equal(db.daten(a.id).bereich, "b-finanzen")
  const b = E.melde(db, "alex", pruefe({ titel: "Testaufgabe zwei", bereich: "Gibtsnicht" }).werte, null, JETZT, neuerSchluessel)
  assert.equal(db.daten(b.id).bereich, undefined)
  assert.match(b.hinweis, /unbekannt/)
})

test("Ortszeit für den Frosch-Bonus", () => {
  assert.equal(E.stundeLokal(Date.UTC(2026, 11, 7, 9, 30)), 10)
  assert.equal(E.stundeLokal(Date.UTC(2026, 6, 7, 9, 30)), 11)
})
