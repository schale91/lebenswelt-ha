// Einsätze an der Tankstelle am Deich (15.12.2026): node --test test/*.test.js
// Fahrzeugbrand an der Zapfsäule, ausgelaufener Kraftstoff und Überfall gibt es nur, solange die Tankstelle in Elbe
// Springs steht (Karte der App, Feld stadtbauten). Sie stehen nicht in der Freischaltreihe, sondern werden nach ihrem
// Vorgänger freigeschaltet und im Einsatz-Shop übernommen. Gilt genauso in der Fitness-Welt (dieselbe simulation.js).
const test = require("node:test")
const assert = require("node:assert/strict")
const R = require("../lebenswelt/pb_hooks/einsatz/regelwerk.js")
const S = require("../lebenswelt/pb_hooks/einsatz/simulation.js")
const { mitKarte } = require("../lebenswelt/pb_hooks/einsatz/karte.js")
const { vorspulen } = require("./reihe_hilfe.js")
const ELBE = require("./daten/elbe_karte.json")

const T0 = Date.UTC(2026, 9, 13, 8) // Dienstag, 10 Uhr Ortszeit
const MIN = 60000
const STD = 60 * MIN
const TAG = 24 * STD
const trocken = () => "trocken"
const ARTEN = ["b_zapfsaeule", "th_kraftstoff", "p_ueberfall"]

/** Regelwerk mit der echten Stadtkarte, mit oder ohne Tankstelle */
const mit = (tankstelle) => mitKarte(R, Object.assign({}, ELBE.voll, { stadtbauten: tankstelle ? ["rathaus", "tankstelle"] : ["rathaus"] }))

/** Stand in Elbe Springs mit Gewerbe und übernommenen Vorgängern (Pkw-Brand, Ölspur, Einbruch) */
function stand(E) {
  const s = S.neuerStand(E, T0, 7)
  s.welt = "elbe"
  vorspulen(E, s, 40)
  s.viertel = ["kirche", "gewerbe"]
  s.gebaeude.dienststelle = Math.max(1, s.gebaeude.dienststelle || 0)
  for (const id of ["b_pkw", "th_oelspur", "p_einbruch"]) if (!s.einsatzarten[id]) (s.einsatzarten[id] = { gekauft: T0, naechster: T0 + 1e12, nr: 0, anzahl: 0, erfolgreich: 0, beste_sterne: 0 })
  // Eine Streife für den Überfall (ohne Mitglied ruht ein Dienst in Elbe Springs)
  s.personal.push({ id: "p_streife", org: "polizei", beruf: "schicht", lehrgaenge: {}, psa: {} })
  return s
}

test("Tankstelle: drei Einsatzarten an festen Orten im Gewerbe, nicht in der Freischaltreihe", () => {
  for (const id of ARTEN) {
    const a = R.EINSATZARTEN[id]
    assert.ok(a, id)
    assert.equal(a.stadtbau, "tankstelle", id)
    assert.ok(R.EINSATZARTEN[a.freischaltung.nach], id)
    assert.ok(!R.FREISCHALTREIHE.some((x) => x.art === id), id + " steht nicht in der Reihe")
    for (const o of a.orte) {
      assert.ok(R.ORTE[o], o)
      assert.ok(R.VIERTEL.gewerbe.orte.includes(o), o + " liegt im Gewerbe")
    }
    for (const g of [...(a.mindestens.geraete || []), ...((a.optimal && a.optimal.geraete) || [])]) for (const alt of g) for (const gid of Object.keys(alt)) assert.ok(R.GERAETE[gid] || gid.startsWith("fahrzeug_") || gid.endsWith("_fahrzeug"), id + ": " + gid)
    for (const r of a.regeln || []) assert.ok(R.REGELN[r], id + ": " + r)
  }
  // Fahrzeugbrand mit Atemschutz und Schaum, Kraftstoff mit Bindemittel und Brandschutz, Überfall nur Polizei
  const brand = R.EINSATZARTEN.b_zapfsaeule
  assert.equal(brand.org, "feuerwehr")
  assert.ok(brand.mindestens.qualifikation.agt >= 2)
  assert.ok(brand.optimal.geraete.some((g) => g.some((x) => x.schaummittel)))
  assert.equal(brand.optimal.einheit, "gruppe")
  const kraftstoff = R.EINSATZARTEN.th_kraftstoff
  assert.ok(kraftstoff.mindestens.geraete.some((g) => g.some((x) => x.oelbinder)))
  assert.ok(kraftstoff.regeln.includes("brandschutz_sicherstellen"))
  const ueberfall = R.EINSATZARTEN.p_ueberfall
  assert.equal(ueberfall.org, "polizei")
  assert.ok(!(ueberfall.folge || []).some((f) => R.EINSATZARTEN[f].org !== "polizei"), "nur Polizei")
})

test("Tankstelle: die Karte der Stadt sagt, was steht; ohne Angabe (Dorf, ältere App) gibt es nichts", () => {
  assert.deepEqual(mit(true).STADTBAUTEN, ["rathaus", "tankstelle"])
  assert.deepEqual(mitKarte(R, ELBE.voll).STADTBAUTEN, ["rathaus"], "die Testkarte kommt aus der App (karte.ts)")
  const { stadtbauten, ...alt } = ELBE.voll
  assert.equal(mitKarte(R, alt).STADTBAUTEN, null)
  assert.equal(mitKarte(R, Object.assign({}, ELBE.voll, { welt: undefined, stadtbauten: ["tankstelle"] })).STADTBAUTEN, null)
  assert.deepEqual(mitKarte(R, Object.assign({}, ELBE.voll, { stadtbauten: ["tankstelle", "<script>", 3] })).STADTBAUTEN, ["tankstelle"])
  assert.equal(S._intern.stadtbauDa(R, R.EINSATZARTEN.b_zapfsaeule), false)
  assert.equal(S._intern.stadtbauDa(mit(true), R.EINSATZARTEN.b_zapfsaeule), true)
  assert.equal(S._intern.stadtbauDa(mit(false), R.EINSATZARTEN.b_zapfsaeule), false)
  assert.equal(S._intern.stadtbauDa(R, R.EINSATZARTEN.b_pkw), true, "Einsatzarten ohne stadtbau gelten überall")
})

test("Tankstelle: freigeschaltet erst mit Tankstelle und Vorgänger, übernehmen im Shop", () => {
  const ohne = mit(false)
  let s = S.fortschreiben(stand(ohne), T0 + MIN, trocken, ohne)
  for (const id of ARTEN) assert.ok(!s.freigeschaltet.includes(id), id + " ohne Tankstelle nicht frei")
  s.freigeschaltet.push("b_zapfsaeule")
  assert.match(S.kaufe(s, { art: "einsatzart", id: "b_zapfsaeule" }, T0 + MIN, ohne).fehler, /Tankstelle am Deich/)

  const E = mit(true)
  const ohneVorgaenger = stand(E)
  delete ohneVorgaenger.einsatzarten.p_einbruch
  ohneVorgaenger.freigeschaltet = ohneVorgaenger.freigeschaltet.filter((x) => x !== "p_einbruch")
  const v = S.fortschreiben(ohneVorgaenger, T0 + MIN, trocken, E)
  assert.ok(!v.freigeschaltet.includes("p_ueberfall"), "erst nach dem Wohnungseinbruch")
  assert.ok(v.freigeschaltet.includes("b_zapfsaeule"))

  s = S.fortschreiben(stand(E), T0 + MIN, trocken, E)
  for (const id of ARTEN) assert.ok(s.freigeschaltet.includes(id), id + " mit Tankstelle frei")
  const reihe = s.reihe
  for (const id of ARTEN) {
    const r = S.kaufe(s, { art: "einsatzart", id }, T0 + 2 * MIN, E)
    assert.ok(!r.fehler, r.fehler)
    s = r.stand
    assert.ok(s.einsatzarten[id], id)
  }
  // Die Reihe bleibt, wo sie war, und wartet nicht auf die Tankstelle
  assert.equal(s.reihe, reihe)
  assert.ok(!ARTEN.includes(s.neueste_freigabe && s.neueste_freigabe.art))
})

test("Tankstelle: Einsätze kommen nur, solange sie steht, an ihren drei Stellen", () => {
  const E = mit(true)
  let s = S.fortschreiben(stand(E), T0 + MIN, trocken, E)
  for (const id of ARTEN) s = S.kaufe(s, { art: "einsatzart", id }, T0 + 2 * MIN, E).stand
  for (const [id, a] of Object.entries(s.einsatzarten)) a.naechster = ARTEN.includes(id) ? T0 + 3 * MIN : T0 + 1e13
  s.training_naechster = T0 + 1e13
  const zaehle = (st) => {
    const alle = [...st.laufend, ...st.abgeschlossen].filter((e) => ARTEN.includes(e.art))
    return { n: alle.length, orte: [...new Set(alle.map((e) => e.ort))].sort() }
  }
  const da = zaehle(S.fortschreiben(s, T0 + 60 * TAG, trocken, E))
  assert.ok(da.n >= 10, "in 60 Tagen mehrere Einsätze: " + da.n)
  assert.deepEqual(da.orte, ["tankstelle_abfuellplatz", "tankstelle_shop", "tankstelle_zapfsaeule"])
  // Ist die Tankstelle weg (Stadt umgebaut, Karte ohne sie), kommt keiner mehr
  const weg = mit(false)
  assert.equal(zaehle(S.fortschreiben(s, T0 + 60 * TAG, trocken, weg)).n, 0)
})

test("Tankstelle: Überfall vor allem abends und nachts, wenn nur der Nachtschalter offen ist", () => {
  const f = (h) => S._intern.bedingungFaktor(R.EINSATZARTEN.p_ueberfall, Date.UTC(2026, 9, 13, h - 2), "trocken")
  assert.ok(f(23) > f(11) * 3)
  assert.ok(f(11) > 0)
})

test("Tankstelle: sofort auslösen liefert einen Einsatz an der Tankstelle (Fitness-Welt rechnet lokal genauso)", () => {
  const E = mit(true)
  let s = S.fortschreiben(stand(E), T0 + MIN, trocken, E)
  for (const id of ARTEN) s = S.kaufe(s, { art: "einsatzart", id }, T0 + 2 * MIN, E).stand
  for (const id of ARTEN) {
    const r = S.sofort(s, id, T0 + 3 * MIN, trocken, E)
    assert.ok(!r.fehler, r.fehler)
    assert.equal(r.einsatz.art, id)
    assert.match(r.einsatz.ort, /^tankstelle_/)
  }
})
