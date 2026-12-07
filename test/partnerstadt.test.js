// Partnerstadt besuchen (0.49.0, Wunsch von Alex, 07.12.2026): node --test test/*.test.js
// Wichtigster Teil: Die Antwort enthält nur die Whitelist, nie Aufgaben, Vorgänge, Alex OS, Routinen, Pomodoro,
// Belohnungskonto, Kalender, Paperless, Schreibtrainer, Notizen, Kraftbuch oder Ähnliches.
const test = require("node:test")
const assert = require("node:assert/strict")
const P = require("../lebenswelt/pb_hooks/partnerstadt.js")

const GEHEIM = "GEHEIM-NICHT-RAUSGEBEN"

/** Spielstand mit allem, was die App speichert (game/store.ts, partialize), dazu Felder, die es nur bei Alex gibt */
function vollerSpielstand() {
  const g = { titel: GEHEIM, text: GEHEIM }
  return {
    version: 4,
    state: {
      skillXp: { athlet: 300, profi: 900, organisator: 50, denker: 0, gesundheit: 0, familie: 0, haushalt: 0, handwerker: 0 },
      muenzen: 4711,
      muenzRest: 3,
      belohnt: { [GEHEIM]: "2026-12-01" },
      euro: 123,
      euroMonat: { "2026-12": 99 },
      aufgaben: [{ id: "a1", ...g, status: "In Bearbeitung" }],
      gewohnheiten: [g],
      gewohnheitHeute: { [GEHEIM]: true },
      vorschlaege: [g],
      bigRocks: [g],
      xpTage: { "2026-12-01": { xp: 10, [GEHEIM]: 1 } },
      xpHeute: 10,
      kraftBelohnt: [GEHEIM],
      kraftAb: GEHEIM,
      garminAb: GEHEIM,
      abholbar: [g],
      statistik: { [GEHEIM]: 1 },
      wochenkontrolle: g,
      stadtKasse: { [GEHEIM]: 5 },
      stadtEreignisse: [g],
      geschichten: { opa: { schritt: 2, start: {}, notiz: GEHEIM } },
      einfuehrung: 3,
      album: [g],
      hausaufgaben: [g],
      kopf: g,
      bewegungen: [{ id: "b1", art: "schritte", datum: "2026-12-01", zeit: 1, schritte: 4000, notiz: GEHEIM }],
      schrittziel: 6000,
      abzeichen: [g],
      // Felder aus anderen Teilen der Lebenswelt (falls sie je im Spielstand landen)
      pomodoro: g,
      routinen: [g],
      vorgaenge: [g],
      alexos: g,
      belohnungskonto: g,
      termine: [g],
      kalender: [g],
      paperless: [g],
      schreibtrainer: g,
      notizen: [g],
      kraftbuch: g,
      stadtplan: {
        strassen: ["0:2", "1:2"],
        gebaeude: [{ typ: "haus", x: 0, z: 19, stufe: 0 }, { typ: "wohnhaus", haus: "h1", x: 2, z: 36, form: 1 }],
        deko: [{ typ: "bank", x: 3.5, z: 26.5 }],
        boden: { "1:1": "pflaster" },
        parzellen: ["0:0", "1:0"],
        viertel: { mitte: 2 },
        lager: { bank: 3, [GEHEIM]: 1 },
      },
      stadtTiere: { kater: true, enten: true, hunde: { p1: { name: "Bello", hell: true, notiz: GEHEIM } }, [GEHEIM]: { x: 1 } },
    },
  }
}

/** Stand des Einsatzspiels mit allem, was die Simulation speichert */
function vollerStand() {
  return {
    version: 9,
    welt: "elbe",
    viertel: ["alltag", "mitte"],
    level: 7,
    stufe: 4,
    reihe: 3,
    gebaeude: { geraetehaus: 2, dienststelle: 1, [GEHEIM]: "x" },
    haeuser: [{ id: "h1", bauplatz: "bp1", gekauft: 1234, ausbau: ["fahrrad"], alarmierung: GEHEIM, im_bau: false }],
    personal: [
      { id: "p1", org: "feuerwehr", name: "Lena Hansen", anrede: "Frau", haus: "h1", lehrgaenge: { [GEHEIM]: 1 }, psa: { x: 1 }, einsaetze: 17, belegt_bis: 5, krankenhaus: { bis: 1, grund: GEHEIM }, beruf: "dorf", arbeitgeber: "schule", aussehen: "kraft_2", mitglied: ["polizei"], sportverein: true, notiz: GEHEIM },
      { id: "p2", org: "buerger", name: "Enno", anrede: "Herr", haus: null },
    ],
    fahrzeuge: [{ id: "f1", typ: "hlf", beladung: { [GEHEIM]: 1 }, belegt_bis: 9 }],
    baustellen: [{ id: "b1", art: "haus", ziel: "h2", name: "Wohnhaus", ort: { x: 3, z: 37 }, start: 1, ende: 2, klein: false, verzug_ms: 5, bewohner: { org: "feuerwehr", name: "Kim", anrede: GEHEIM } }],
    ausbau: ["parkplatz"],
    neubaugebiete: [],
    gebiete: ["1:2"],
    laufend: [{ id: "e1", stichwort: GEHEIM }],
    ausgaben: [{ zeit: 1, betrag: 50, text: GEHEIM }],
    tage: { "2026-12-01": { xp: 5, notiz: GEHEIM } },
    muell: { termine: { t1: { art: "papier", notiz: GEHEIM } } },
    geraetewart: { arbeit: [{ notiz: GEHEIM }], naechste: null },
    lager: { feuerwehr: { schlauch: 3 } },
    pflege: [{ wo: GEHEIM }],
    rueckkehrer: [{ name: GEHEIM, anrede: "Frau" }],
    einsatzarten: { [GEHEIM]: {} },
    freigeschaltet: [GEHEIM],
  }
}

/** Alle Schlüssel eines JSON-Werts, verschachtelt */
function schluessel(x, aus = new Set()) {
  if (Array.isArray(x)) x.forEach((y) => schluessel(y, aus))
  else if (x && typeof x === "object")
    for (const k of Object.keys(x)) {
      aus.add(k)
      schluessel(x[k], aus)
    }
  return aus
}

const VERBOTEN = [
  "aufgaben", "gewohnheiten", "vorgaenge", "alexos", "routinen", "pomodoro", "belohnungskonto", "euro", "euroMonat", "muenzen",
  "termine", "kalender", "paperless", "schreibtrainer", "notizen", "notiz", "kraftbuch", "kraftBelohnt", "bewegungen", "hausaufgaben",
  "kopf", "xpTage", "skillXp", "vorschlaege", "bigRocks", "statistik", "wochenkontrolle", "stadtKasse", "geschichten", "abholbar",
  "laufend", "ausgaben", "tage", "muell", "geraetewart", "lager", "lehrgaenge", "psa", "einsaetze", "krankenhaus", "beladung",
  "alarmierung", "gekauft", "rueckkehrer", "pflege", "einsatzarten", "freigeschaltet", "garminAb", "album", "abzeichen",
]

test("Stadt des Partners: nur die Whitelist, keine privaten Felder, kein geheimer Text", () => {
  const s = P.partnerStadt({ id: "papa", name: "Hans Beispiel", daten: vollerSpielstand(), stand: vollerStand() })
  assert.deepEqual(Object.keys(s).sort(), ["einsatz", "einwohner", "id", "level", "name", "stadtplan", "tiere"])
  const json = JSON.stringify(s)
  assert.equal(json.includes(GEHEIM), false, "geheimer Text in der Antwort")
  const k = schluessel(s)
  for (const v of VERBOTEN) assert.equal(k.has(v), false, `Feld ${v} in der Antwort`)
  // Name nur mit Vornamen
  assert.equal(s.name, "Hans")
  assert.equal(json.includes("Beispiel"), false)
})

test("Stadt des Partners: was die Szene zum Zeichnen braucht, ist da", () => {
  const s = P.partnerStadt({ id: "papa", name: "Hans", daten: vollerSpielstand(), stand: vollerStand() })
  assert.deepEqual(Object.keys(s.stadtplan).sort(), ["boden", "deko", "gebaeude", "parzellen", "strassen", "viertel"])
  assert.equal(s.stadtplan.gebaeude.length, 2)
  assert.deepEqual(s.tiere, { kater: true, enten: true, hunde: { p1: { name: "Bello", hell: true } } })
  assert.equal(s.einsatz.welt, "elbe")
  assert.deepEqual(s.einsatz.viertel, ["alltag", "mitte"])
  assert.deepEqual(s.einsatz.gebaeude, { geraetehaus: 2, dienststelle: 1 })
  assert.deepEqual(s.einsatz.haeuser, [{ id: "h1", bauplatz: "bp1", ausbau: ["fahrrad"], im_bau: false }])
  assert.deepEqual(s.einsatz.personal[0], { id: "p1", org: "feuerwehr", name: "Lena Hansen", anrede: "Frau", haus: "h1", beruf: "dorf", arbeitgeber: "schule", aussehen: "kraft_2", mitglied: ["polizei"], sportverein: true })
  assert.deepEqual(s.einsatz.fahrzeuge, [{ id: "f1", typ: "hlf" }])
  assert.deepEqual(s.einsatz.baustellen[0].bewohner, { name: "Kim" })
  assert.equal(s.einsatz.level, 7)
  assert.equal(s.einsatz.reihe, 3)
})

test("Level aus der Summe der XP wie in der App, Einwohner wie einwohnerZahl", () => {
  assert.equal(P.levelAusXp(0), 0)
  assert.equal(P.levelAusXp(99), 0)
  assert.equal(P.levelAusXp(100), 1)
  // Schritt 2 kostet round(100 · 2^1,4) = 264
  assert.equal(P.levelAusXp(363), 1)
  assert.equal(P.levelAusXp(364), 2)
  // 1250 XP im vollen Spielstand
  assert.equal(P.levelVon(vollerSpielstand()), P.levelAusXp(1250))
  // zwei Personen und eine, die gerade mit einem Haus einzieht
  assert.equal(P.einwohnerVon(vollerStand()), 3)
  assert.equal(P.einwohnerVon(null), 0)
})

test("Partnerliste: nur Vorname, Level und Einwohnerzahl", () => {
  const k = P.partnerKurz({ id: "papa", name: "Hans Beispiel", daten: vollerSpielstand(), stand: vollerStand() })
  assert.deepEqual(Object.keys(k).sort(), ["einwohner", "id", "level", "name"])
  assert.equal(JSON.stringify(k).includes(GEHEIM), false)
  assert.deepEqual(P.partnerKurz({ id: "x", name: "", daten: null, stand: null }), { id: "x", name: "Partner", level: 0, einwohner: 0 })
})

test("Ohne Stadtplan oder Einsatzspiel: leere Teile statt Fehler", () => {
  const s = P.partnerStadt({ id: "x", name: "Alex", daten: { state: {} }, stand: null })
  assert.equal(s.stadtplan, null)
  assert.equal(s.tiere, null)
  assert.equal(s.einsatz, null)
  assert.equal(P.partnerStadt({ id: "x", name: "Alex", daten: "kaputt", stand: "kaputt" }).einsatz, null)
})

test("Reihenfolge: erst die andere Welt, dann wer zuletzt gespielt hat", () => {
  const l = [
    { id: "a", profil: "voll", zeit: 30 },
    { id: "b", profil: "fitness", zeit: 10 },
    { id: "c", profil: "fitness", zeit: 20 },
  ]
  assert.deepEqual(P.sortiere(l, "voll").map((x) => x.id), ["c", "b", "a"])
  assert.deepEqual(P.sortiere(l, "fitness").map((x) => x.id), ["a", "c", "b"])
})
