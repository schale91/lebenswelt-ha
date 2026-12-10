// Fahrzeug verkaufen (Wunsch von Alex, 10.12.2026): node --test test/*.test.js
const test = require("node:test")
const assert = require("node:assert/strict")
const R = require("../lebenswelt/pb_hooks/einsatz/regelwerk.js")
const S = require("../lebenswelt/pb_hooks/einsatz/simulation.js")
const kb = require("../lebenswelt/pb_hooks/einsatz/kaufbuch.js")
const { vorspulen } = require("./reihe_hilfe.js")

const T0 = Date.UTC(2026, 9, 13, 8)

/** Wache mit Leuten (Fahrerlaubnis), voller Reihe und genug Stellplätzen. */
function wache() {
  let s = S.neuerStand(R, T0, 3)
  for (const bp of R.BAUPLAETZE.slice(0, 2)) {
    const r = S.kaufe(s, { art: "bauplatz", id: bp.id }, T0, R)
    assert.ok(!r.fehler, r.fehler)
    s = r.stand
    for (const b of s.baustellen.slice()) S._intern.fertigstellen(R, s, b, T0)
  }
  vorspulen(R, s, 30)
  for (const p of s.personal) p.lehrgaenge.fahrberechtigung = T0 - 1
  s.gebaeude.geraetehaus = 4
  // Eine Leiter im Lager: sonst hält „Katze auf Baum“ die Leiter des TSF als Mindestausstattung fest
  s.lager.feuerwehr.klappleiter = 1
  return s
}

/** Kauft wie die Route: Stand und Kaufbuch. */
function kaufe(s, typ) {
  const r = S.kaufe(s, { art: "fahrzeug", id: typ }, T0, R)
  assert.ok(!r.fehler, r.fehler)
  r.stand.ausgaben.push({ zeit: T0, betrag: r.preis, text: "fahrzeug:" + typ })
  return { stand: r.stand, preis: r.preis, id: r.stand.fahrzeuge[r.stand.fahrzeuge.length - 1].id }
}

test("Verkaufen bringt 80 % des bezahlten Preises, abgerundet; Zurückkaufen bringt keinen Gewinn", () => {
  let s = wache()
  s = kaufe(s, "handzugwagen").stand
  const k = kaufe(s, "tsf")
  s = k.stand
  const f = s.fahrzeuge.find((x) => x.id === k.id)
  assert.equal(f.kaufpreis, k.preis)
  assert.equal(S.verkaufErloes(R, s, k.id, T0), Math.floor(k.preis * 0.8))
  // Die App sieht Erlös und Sperre im Stand
  assert.deepEqual(s.verkauf[k.id], { erloes: Math.floor(k.preis * 0.8), sperre: null })

  const v = S.verkaufe(s, k.id, T0 + 1000, R)
  assert.ok(!v.fehler, v.fehler)
  assert.equal(v.erloes, Math.floor(k.preis * 0.8))
  assert.equal(v.name, R.FAHRZEUGE.tsf.name)
  assert.equal(v.buchung, "verkauf:fahrzeug:" + k.id + ":tsf")
  assert.ok(!v.stand.fahrzeuge.some((x) => x.id === k.id))
  assert.equal(v.stand.verkauf[k.id], undefined)
  // Der alte Stand bleibt unverändert
  assert.ok(s.fahrzeuge.some((x) => x.id === k.id))

  // Zurückkaufen kostet den vollen Preis: unterm Strich weniger Münzen als vorher
  const wieder = S.kaufe(v.stand, { art: "fahrzeug", id: "tsf" }, T0 + 2000, R)
  assert.ok(!wieder.fehler, wieder.fehler)
  assert.ok(wieder.preis > v.erloes)
})

test("Grundbeladung geht mit, Zusätzliches kommt ins Lager; fehlende Grundbeladung aus dem Lager oder vom Erlös", () => {
  let s = wache()
  s = kaufe(s, "handzugwagen").stand
  const k = kaufe(s, "tsf")
  s = k.stand
  const f = s.fahrzeuge.find((x) => x.id === k.id)
  const grund = R.FAHRZEUGE.tsf.grundbeladung
  // Zusätzlich aufgeladen: zwei Pulverlöscher
  f.beladung.pulverloescher = 2
  // Ein Standrohr liegt im Lager (abgeladen), ein Strahlrohr auf dem Handzugwagen
  f.beladung.standrohr = 0
  s.lager.feuerwehr.standrohr = 1
  f.beladung.cm_strahlrohr = grund.cm_strahlrohr - 1
  s.fahrzeuge.find((x) => x.typ === "handzugwagen").beladung.cm_strahlrohr = 1
  const abzug = S.preis(R, R.GERAETE.cm_strahlrohr.preis)
  const erwartet = Math.floor(k.preis * 0.8) - abzug
  assert.equal(S.verkaufErloes(R, s, k.id, T0), erwartet)
  const v = S.verkaufe(s, k.id, T0, R)
  assert.ok(!v.fehler, v.fehler)
  assert.equal(v.erloes, erwartet)
  assert.equal(v.stand.lager.feuerwehr.pulverloescher, 2)
  assert.equal(v.stand.lager.feuerwehr.standrohr || 0, 0)
  // Die Leute bleiben in der Wache
  assert.equal(v.stand.personal.length, s.personal.length)
})

test("Grundlage ohne gemerkten Preis: Kaufbuch, sonst Katalog, höchstens Katalog; geschenkt: 0", () => {
  const s = wache()
  const katalog = S.preis(R, R.FAHRZEUGE.tsf.preis)
  s.fahrzeuge.push({ id: "fa", typ: "tsf", beladung: Object.assign({}, R.FAHRZEUGE.tsf.grundbeladung), belegt_bis: 0 })
  s.fahrzeuge.push({ id: "fb", typ: "handzugwagen", beladung: {}, belegt_bis: 0 })
  assert.equal(S._intern.verkaufBasis(R, s, s.fahrzeuge[0]), katalog)
  s.ausgaben.push({ zeit: T0, betrag: katalog - 50, text: "fahrzeug:tsf" })
  s.ausgaben.push({ zeit: T0 + 1, betrag: katalog - 20, text: "fahrzeug:tsf" })
  assert.equal(S._intern.verkaufBasis(R, s, s.fahrzeuge[0]), katalog - 50)
  // Teurer bezahlt als heute: nur der Katalogpreis, sonst brächte Zurückkaufen Gewinn
  s.fahrzeuge[0].kaufpreis = katalog * 3
  assert.equal(S._intern.verkaufBasis(R, s, s.fahrzeuge[0]), katalog)
  s.fahrzeuge[0].kaufpreis = 0
  assert.equal(S.verkaufErloes(R, s, "fa", T0), 0)
  const v = S.verkaufe(s, "fa", T0, R)
  assert.ok(!v.fehler, v.fehler)
  assert.equal(v.erloes, 0)
})

test("Sperren: unbekannt, im Einsatz, letztes Fahrzeug, Zugfahrzeug, Mindestausstattung", () => {
  let s = wache()
  assert.match(S.verkaufe(s, "f999", T0, R).fehler, /kein gekauftes Fahrzeug/)
  const hz = kaufe(s, "handzugwagen")
  s = hz.stand
  assert.match(S.verkaufe(s, hz.id, T0, R).fehler, /letzte Fahrzeug der Wache/)
  assert.match(s.verkauf[hz.id].sperre, /letzte Fahrzeug/)

  // Anhänger braucht den MTW als Zugfahrzeug
  const mtw = kaufe(s, "mtw")
  s = mtw.stand
  s = kaufe(s, "tsa").stand
  assert.match(S.verkaufe(s, mtw.id, T0, R).fehler, /braucht es als Zugfahrzeug/)
  // Mit einem zweiten Zugfahrzeug geht es
  const kdo = kaufe(s, "pkw_kdo")
  assert.equal(S.verkaufSperre(R, kdo.stand, mtw.id, T0, true), null)

  // Im Einsatz oder auf dem Rückweg
  const belegt = JSON.parse(JSON.stringify(kdo.stand))
  belegt.fahrzeuge.find((x) => x.id === mtw.id).belegt_bis = T0 + 60000
  assert.match(S.verkaufe(belegt, mtw.id, T0, R).fehler, /im Einsatz oder auf dem Rückweg/)
  const unterwegs = JSON.parse(JSON.stringify(kdo.stand))
  unterwegs.laufend.push({ id: "e1", art: "katze_baum", plan: { fahrzeuge: [mtw.id], personen: [] } })
  assert.match(S.verkaufe(unterwegs, mtw.id, T0, R).fehler, /im Einsatz/)
  // Ohne Uhr (für die App) zählt der Einsatz nicht
  assert.equal(S.verkaufSperre(R, unterwegs, mtw.id, T0, false), null)
})

test("Mindestausstattung: Die einzige Leiter auf dem TSF hält es fest", () => {
  let s = wache()
  delete s.lager.feuerwehr.klappleiter
  s = kaufe(s, "handzugwagen").stand
  const k = kaufe(s, "tsf")
  assert.match(S.verkaufe(k.stand, k.id, T0, R).fehler, /Katze auf Baum.*Mindestausstattung/)
})

test("Mindestausstattung einer übernommenen Einsatzart: das einzige Fahrzeug mit Wasser bleibt", () => {
  const R2 = Object.assign({}, R, { EINSATZARTEN: Object.assign({}, R.EINSATZARTEN, { probe: { org: "feuerwehr", name: "Probebrand", mindestens: { personen: 1, geraete: [[{ fahrzeug_wasser: 1 }]] } } }) })
  let s = wache()
  s = kaufe(s, "handzugwagen").stand
  const w = kaufe(s, "tsf_w")
  s = w.stand
  s.einsatzarten.probe = { gekauft: T0, naechster: T0 + 1e9, nr: 0, anzahl: 0, erfolgreich: 0, beste_sterne: 0 }
  assert.match(S.verkaufSperre(R2, s, w.id, T0, true), /Probebrand.*Mindestausstattung/)
  // Ohne diese Einsatzart geht es
  delete s.einsatzarten.probe
  assert.equal(S.verkaufSperre(R2, s, w.id, T0, true), null)
})

test("Kaufbuch: Gutschrift schreibt gut, ein älterer Spielstand bekommt sie beim Abgleich", () => {
  const daten = { state: { muenzen: 100, einsatzAusgabenBekannt: 0 }, version: 3 }
  const b = kb.gutschrift(daten, 57.9, T0, "verkauf:fahrzeug:f3:tsf")
  assert.equal(b.daten.state.muenzen, 157)
  assert.deepEqual(b.ausgabe, { zeit: T0, betrag: -57, text: "verkauf:fahrzeug:f3:tsf" })
  // Ein Gerät lädt einen Stand hoch, der den Verkauf nicht kennt: die Gutschrift kommt dazu
  const alt = { state: { muenzen: 100, einsatzAusgabenBekannt: T0 - 1 }, version: 3 }
  assert.equal(kb.abgleich(alt, [b.ausgabe]).daten.state.muenzen, 157)
  assert.equal(kb.gutschrift(daten, -5, T0, "x").daten.state.muenzen, 100)
})

test("Fortschreiben hält die Angaben zum Verkauf für die App aktuell", () => {
  let s = wache()
  s = kaufe(s, "handzugwagen").stand
  const k = kaufe(s, "tsf")
  const f = S.fortschreiben(k.stand, T0 + 60000, () => null, R)
  assert.equal(f.verkauf[k.id].erloes, Math.floor(k.preis * 0.8))
  assert.equal(f.verkauf[k.id].sperre, null)
})
