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
