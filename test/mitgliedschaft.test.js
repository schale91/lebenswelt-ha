// Eintritt in die Freiwillige Feuerwehr kostenlos (0.48.1, Wunsch von Alex, 04.12.2026): node --test test/*.test.js
// Einwohner ohne Dienst (org "buerger") mit Haus treten ein, die Grundausbildung bleibt; DRK und Co. kosten weiter.
const test = require("node:test")
const assert = require("node:assert/strict")
const R = require("../lebenswelt/pb_hooks/einsatz/regelwerk.js")
const S = require("../lebenswelt/pb_hooks/einsatz/simulation.js")
const kb = require("../lebenswelt/pb_hooks/einsatz/kaufbuch.js")
const { vorspulen } = require("./reihe_hilfe.js")

const T0 = Date.UTC(2026, 11, 4, 9) // Freitag, 10 Uhr Ortszeit
const STD = 3600000

/** Elbe Springs mit einem Einwohner ohne Dienst, der über die Einladung schon im eigenen Haus wohnt */
function mitBuerger(level = 5) {
  const s = S.neustart(S.neuerStand(R, T0, 1), T0, R).stand
  s.level = level
  const r = S.kaufe(s, { art: "einladung", id: "probe", bewohner: { name: "Probe Person", anrede: "Frau" } }, T0, R)
  assert.ok(!r.fehler, r.fehler)
  const p = r.stand.personal.at(-1)
  assert.equal(p.org, "buerger")
  assert.ok(p.haus)
  return { s: r.stand, p }
}

test("Feuerwehr: Eintritt kostet nichts, die Grundausbildung (16 h) bleibt", () => {
  assert.equal(R.MITGLIEDSCHAFTEN.feuerwehr.eintritt, 0)
  assert.equal(R.MITGLIEDSCHAFTEN.feuerwehr.grundausbildung_h, 16)
  const { s, p } = mitBuerger()
  const k = S.kaufe(s, { art: "mitgliedschaft", id: "feuerwehr", ziel: p.id }, T0, R)
  assert.ok(!k.fehler, k.fehler)
  assert.equal(k.preis, 0)
  const q = k.stand.personal.find((x) => x.id === p.id)
  assert.deepEqual(q.mitglied, ["feuerwehr"])
  assert.equal(q.lehrgang_laeuft.id, "tm1")
  assert.equal(q.lehrgang_laeuft.bis, T0 + 16 * STD)
  // Das Kaufbuch bucht 0 Münzen, auch mit leerem Konto
  const b = kb.buche({ state: { muenzen: 0 }, version: 3 }, k.preis, T0, "mitgliedschaft:feuerwehr")
  assert.ok(!b.fehler, b.fehler)
  assert.equal(b.daten.state.muenzen, 0)
  assert.equal(b.ausgabe.betrag, 0)
  assert.equal(S.preis(R, R.MITGLIEDSCHAFTEN.feuerwehr.eintritt), 0)
})

test("Feuerwehr: nur mit Haus, nicht im Lehrgang, Bürger höchstens in zwei Organisationen", () => {
  const { s, p } = mitBuerger(30)
  vorspulen(R, s, 30)
  // Ohne Haus
  const ohne = JSON.parse(JSON.stringify(s))
  ohne.personal.find((x) => x.id === p.id).haus = null
  assert.match(S.kaufe(ohne, { art: "mitgliedschaft", id: "feuerwehr", ziel: p.id }, T0, R).fehler, /im Dorf wohnt/)
  // Im Lehrgang
  const lehr = JSON.parse(JSON.stringify(s))
  lehr.personal.find((x) => x.id === p.id).lehrgang_laeuft = { id: "sanitaetshelfer", bis: T0 + STD }
  assert.match(S.kaufe(lehr, { art: "mitgliedschaft", id: "feuerwehr", ziel: p.id }, T0, R).fehler, /Lehrgang/)
  // Schon im DRK: Bürger dürfen eine zweite Organisation, eine dritte nicht
  const zwei = JSON.parse(JSON.stringify(s))
  zwei.personal.find((x) => x.id === p.id).mitglied = ["drk"]
  const k = S.kaufe(zwei, { art: "mitgliedschaft", id: "feuerwehr", ziel: p.id }, T0, R)
  assert.ok(!k.fehler, k.fehler)
  assert.deepEqual(k.stand.personal.find((x) => x.id === p.id).mitglied, ["drk", "feuerwehr"])
  const drei = JSON.parse(JSON.stringify(s))
  drei.personal.find((x) => x.id === p.id).mitglied = ["drk", "thw"]
  assert.match(S.kaufe(drei, { art: "mitgliedschaft", id: "feuerwehr", ziel: p.id }, T0, R).fehler, /zwei Organisationen/)
})

test("Die anderen Ehrenämter und der Sportverein kosten weiter", () => {
  for (const id of ["drk", "dlrg", "thw", "sportverein"]) assert.ok(S.preis(R, R.MITGLIEDSCHAFTEN[id].eintritt) > 0, id)
})

// ---------- Austreten (0.48.1, Wunsch von Alex: „man muss auch austreten können“) ----------

const austritt = (s, org, p, t = T0) => S.kaufe(s, { art: "austritt", id: org, ziel: p.id }, t, R)
const finde = (s, p) => s.personal.find((x) => x.id === p.id)

test("Austritt aus der Feuerwehr: kostenlos, Ausbildung bleibt, Wiedereintritt ohne neue Grundausbildung", () => {
  const { s, p } = mitBuerger()
  let k = S.kaufe(s, { art: "mitgliedschaft", id: "feuerwehr", ziel: p.id }, T0, R)
  // Grundausbildung abgeschlossen
  const nachher = T0 + 17 * STD
  for (const a of Object.values(k.stand.einsatzarten)) a.naechster = nachher + 1e12
  const fertig = S.fortschreiben(k.stand, nachher, () => "trocken", R)
  assert.ok(finde(fertig, p).lehrgaenge.tm1, "Grundausbildung abgeschlossen")
  const a = austritt(fertig, "feuerwehr", p, nachher)
  assert.ok(!a.fehler, a.fehler)
  assert.equal(a.preis, 0)
  const q = finde(a.stand, p)
  assert.equal(q.org, "buerger")
  assert.equal(q.mitglied, undefined)
  assert.ok(q.lehrgaenge.tm1, "Ausbildung bleibt gespeichert")
  assert.equal(q.haus, p.haus)
  assert.equal(S._intern.einsatzbereitFuer(R, q, "feuerwehr", nachher + STD, a.stand), false)
  // Wieder eintreten: sofort dabei, keine Grundausbildung
  k = S.kaufe(a.stand, { art: "mitgliedschaft", id: "feuerwehr", ziel: p.id }, nachher, R)
  assert.ok(!k.fehler, k.fehler)
  const r = finde(k.stand, p)
  assert.deepEqual(r.mitglied, ["feuerwehr"])
  assert.equal(r.lehrgang_laeuft, null)
  // Nicht mehr Mitglied: Austritt geht nicht noch einmal
  assert.match(austritt(a.stand, "feuerwehr", p, nachher).fehler, /nicht in dieser Organisation/)
})

test("Austritt während der Grundausbildung bricht sie ab; beim Wiedereintritt beginnt sie neu", () => {
  const { s, p } = mitBuerger()
  const k = S.kaufe(s, { art: "mitgliedschaft", id: "feuerwehr", ziel: p.id }, T0, R)
  const a = austritt(k.stand, "feuerwehr", p, T0 + STD)
  assert.ok(!a.fehler, a.fehler)
  const q = finde(a.stand, p)
  assert.equal(q.lehrgang_laeuft, null)
  assert.equal(q.lehrgaenge.tm1, undefined)
  const w = S.kaufe(a.stand, { art: "mitgliedschaft", id: "feuerwehr", ziel: p.id }, T0 + 2 * STD, R)
  assert.equal(finde(w.stand, p).lehrgang_laeuft.id, "tm1")
})

test("Austritt gesperrt, solange die Person im Einsatz gebunden ist", () => {
  const { s, p } = mitBuerger()
  const k = S.kaufe(s, { art: "mitgliedschaft", id: "feuerwehr", ziel: p.id }, T0, R)
  const x = JSON.parse(JSON.stringify(k.stand))
  finde(x, p).lehrgang_laeuft = null
  finde(x, p).belegt_bis = T0 + STD
  assert.match(austritt(x, "feuerwehr", p).fehler, /gerade im Einsatz/)
  // Auch über den Plan eines laufenden Einsatzes (alarmiert, noch nicht zurück)
  const y = JSON.parse(JSON.stringify(k.stand))
  finde(y, p).lehrgang_laeuft = null
  y.laufend.push({ id: "e_probe", art: "tier_katze", status: "alarmiert", plan: { personen: [{ id: p.id }], fahrzeuge: [], einsatzbereit: T0 + STD } })
  assert.ok(S._intern.imEinsatzGebunden(y, finde(y, p), T0))
  assert.match(S._intern.austrittSperre(R, y, finde(y, p), "feuerwehr", T0), /gerade im Einsatz/)
  // Danach geht es
  assert.equal(S._intern.austrittSperre(R, y, finde(y, p), "feuerwehr", T0 + 2 * STD), null)
})

test("Gerätewart verliert mit dem Austritt den Job und hört auf zu packen", () => {
  const { s, p } = mitBuerger()
  let st = S.kaufe(s, { art: "mitgliedschaft", id: "feuerwehr", ziel: p.id }, T0, R).stand
  const j = S.setzeJob(st, p.id, { beruf: "dorf", arbeitgeber: "geraetewart" }, R)
  assert.ok(!j.fehler, j.fehler)
  st = j.stand
  assert.deepEqual(S._intern.geraetewarte(R, st).map((x) => x.id), [p.id])
  st.geraetewart = { arbeit: [{ fahrzeug: "f_probe", wer: p.id, ab: T0, bis: T0 + STD, ein: {}, aus: {} }], naechste: null }
  const a = austritt(st, "feuerwehr", p)
  assert.ok(!a.fehler, a.fehler)
  const q = finde(a.stand, p)
  assert.equal(q.beruf, "ohne")
  assert.equal(q.arbeitgeber, undefined)
  assert.deepEqual(S._intern.geraetewarte(R, a.stand), [])
  assert.ok(!a.stand.geraetewart.arbeit.some((x) => x.wer === p.id), "keine Packarbeit zeigt mehr auf die Person")
})

test("Hauptorganisation Feuerwehr: wird Einwohnerin oder Einwohner, wohnt weiter im Haus, kann wieder eintreten", () => {
  const s = S.neustart(S.neuerStand(R, T0, 1), T0, R).stand
  const p = s.personal.find((x) => x.org === "feuerwehr")
  const a = austritt(s, "feuerwehr", p)
  assert.ok(!a.fehler, a.fehler)
  const q = finde(a.stand, p)
  assert.equal(q.org, "buerger")
  assert.equal(q.haus, p.haus)
  assert.ok(q.lehrgaenge.tm1 !== undefined)
  const w = S.kaufe(a.stand, { art: "mitgliedschaft", id: "feuerwehr", ziel: p.id }, T0, R)
  assert.ok(!w.fehler, w.fehler)
  assert.deepEqual(finde(w.stand, p).mitglied, ["feuerwehr"])
  assert.equal(finde(w.stand, p).lehrgang_laeuft, null)
})

test("Polizei und Rettungsdienst bleiben Dienststellen; ihre Feuerwehr- und Ehrenamtsmitgliedschaft endet auf Wunsch", () => {
  const s = S.neustart(S.neuerStand(R, T0, 1), T0, R).stand
  const p = s.personal[0]
  p.org = "polizei"
  p.mitglied = ["feuerwehr"]
  assert.match(austritt(s, "polizei", p).fehler, /nicht austreten/)
  const a = austritt(s, "feuerwehr", p)
  assert.ok(!a.fehler, a.fehler)
  assert.equal(finde(a.stand, p).org, "polizei")
  assert.equal(finde(a.stand, p).mitglied, undefined)
  // Rettungsdienst im DRK
  p.org = "rettungsdienst"
  p.mitglied = ["drk"]
  const d = austritt(s, "drk", p)
  assert.ok(!d.fehler, d.fehler)
  assert.equal(finde(d.stand, p).org, "rettungsdienst")
  assert.equal(finde(d.stand, p).mitglied, undefined)
})

test("DRK, DLRG und THW: Austritt eines Bürgers, die andere Mitgliedschaft bleibt", () => {
  const { s, p } = mitBuerger()
  finde(s, p).mitglied = ["drk", "feuerwehr"]
  const a = austritt(s, "drk", p)
  assert.ok(!a.fehler, a.fehler)
  assert.deepEqual(finde(a.stand, p).mitglied, ["feuerwehr"])
  finde(s, p).mitglied = ["dlrg", "thw"]
  assert.deepEqual(finde(austritt(s, "thw", p).stand, p).mitglied, ["dlrg"])
  assert.deepEqual(finde(austritt(s, "dlrg", p).stand, p).mitglied, ["thw"])
  // Ein laufender Lehrgang dieser Organisation, der nicht die Grundausbildung ist, sperrt
  finde(s, p).mitglied = ["drk"]
  finde(s, p).lehrgang_laeuft = { id: "tm1", bis: T0 + STD }
  assert.ok(!austritt(s, "drk", p).fehler, "Lehrgang einer anderen Organisation sperrt nicht")
})
