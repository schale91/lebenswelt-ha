// Bahnhof in Elbe Springs (0.62.0, Arbeitspaket 4): Viertel, Freischaltreihe mit Umrechnung, Freigabe-Phase an der Bahn,
// Schranke am Bahnübergang, Pendler mit dem Zug: node --test test/*.test.js
const test = require("node:test")
const assert = require("node:assert/strict")
const R = require("../lebenswelt/pb_hooks/einsatz/regelwerk.js")
const S = require("../lebenswelt/pb_hooks/einsatz/simulation.js")
const { mitKarte } = require("../lebenswelt/pb_hooks/einsatz/karte.js")

const I = S._intern
const L = R.FREISCHALTREIHE
const pos = (id) => L.findIndex((x) => x.id === id)
const MIN = 60000
const STD = 60 * MIN
const T0 = Date.UTC(2026, 9, 13, 8) // Dienstag, 10 Uhr Ortszeit (Sommerzeit)
const BAHN_ARTEN = ["b_boeschung", "p_gleis", "th_bahnuebergang"]

/** Kleine Stadt: Straße senkrecht bei x 10 von z 0 bis 20, Bahn quer bei z 12, Feuerwehr unten, Bahnorte oben. */
function karte(extra) {
  const knoten = []
  const kanten = []
  for (let i = 0; i <= 10; i++) {
    knoten.push({ id: "k" + i, x: 10, z: i * 2 })
    if (i) kanten.push({ von: "k" + (i - 1), nach: "k" + i, laenge: 2 })
  }
  const orte = {}
  for (const id of Object.keys(R.ORTE)) orte[id] = { x: 11, z: 18 }
  orte.feuerwehrhaus = { x: 11, z: 1 }
  const bauplaetze = R.BAUPLAETZE.slice(0, 6).map((b) => ({ id: b.id, x: 11, z: 2 }))
  return Object.assign({ welt: "elbe", meter_je_einheit: 10, strassen: { knoten, kanten }, orte, bauplaetze, hydranten: [{ id: "h1", x: 10, z: 17 }], schutz: [] }, extra)
}

/** Stand in Elbe Springs mit offenem Bahnhof: sechs ausgebildete Feuerwehrleute nahe der Wache und ein TSF-W. */
function stand(E, viertel = ["bahnhof"]) {
  const s = S.neuerStand(E, T0 - 3 * 24 * STD, 1)
  s.welt = "elbe"
  s.viertel = viertel
  const lehrgaenge = Object.keys(R.LEHRGAENGE).filter((k) => !R.LEHRGAENGE[k].org || R.LEHRGAENGE[k].org === "feuerwehr")
  for (let i = 0; i < 6; i++) {
    const h = { id: "h" + i, bauplatz: E.BAUPLAETZE[i].id, gekauft: T0 - 9 * 24 * STD, ausbau: ["auto"], alarmierung: "app" }
    s.haeuser.push(h)
    const p = { id: "p" + i, org: "feuerwehr", name: "Kraft " + i, anrede: "", haus: h.id, beruf: "ohne", lehrgaenge: {}, lehrgang_laeuft: null, psa: { stiefel: 2, helm: 1, handschuhe: 1 }, einsaetze: 0, belegt_bis: 0, fitness: 70 }
    for (const l of lehrgaenge) p.lehrgaenge[l] = T0 - 60 * 24 * STD
    s.personal.push(p)
  }
  s.fahrzeuge.push({ id: "f1", typ: "tsf_w", beladung: { c_schlauch_15: 2, cm_strahlrohr: 1, feuerpatsche: 4 }, belegt_bis: 0 })
  return s
}

const boeschung = (meldung) => ({ id: "e1", art: "b_boeschung", ort: "bahnhof_boeschung", meldung, wetter: "trocken" })

test("Regelwerk: Viertel Bahnhof nach Stufe 12, drei Bahn-Einsätze danach, alle Kennungen der Fassung gibt es", () => {
  assert.equal(R.VIERTEL.bahnhof.ab, 12)
  assert.equal(L[pos("viertel:bahnhof")].fortschritt, 12)
  for (const id of BAHN_ARTEN) {
    assert.equal(R.EINSATZARTEN[id].viertel, "bahnhof", id)
    assert.ok(["sperren", "erden"].indexOf(R.EINSATZARTEN[id].freigabe) >= 0, id)
    assert.ok(pos(id) > pos("viertel:bahnhof"), id)
  }
  for (const ids of Object.values(R.REIHE_NEU)) for (const id of ids) assert.ok(pos(id) >= 0, id)
  for (const o of R.VIERTEL.bahnhof.orte) assert.ok(R.ORTE[o], o)
})

test("Umrechnung der Reihe: gespeicherte Zeiger zeigen danach auf denselben Schritt wie vorher", () => {
  const neu = new Set(R.REIHE_NEU[2])
  const alt = L.filter((x) => !neu.has(x.id))
  const umgerechnet = (k) => {
    const s = { reihe: k, freigeschaltet: [], einsatzarten: {}, welt: "elbe" }
    I.reiheFassung(R, s)
    assert.equal(s.reihe_fassung, R.REIHE_FASSUNG)
    return s
  }
  // Vor der Einfügestelle bleibt alles, wie es war
  assert.equal(umgerechnet(0).reihe, 0)
  assert.equal(umgerechnet(pos("bma")).reihe, pos("bma"))
  // Genau an der Stelle (bma erledigt, als Nächstes käme ab_graben): erst der Bahnhof
  const an = umgerechnet(alt.findIndex((x) => x.id === "ab_graben"))
  assert.equal(an.reihe, pos("viertel:bahnhof"))
  assert.deepEqual(an.freigeschaltet, [])
  // Weiter hinten: derselbe Schritt, die neuen Bahn-Einsätze davor gelten als freigeschaltet
  for (const id of ["th_vu", "abc_gas", "fr_reanimation"]) {
    const k = alt.findIndex((x) => x.id === id)
    const s = umgerechnet(k)
    assert.equal(L[s.reihe].id, id)
    assert.ok(s.freigeschaltet.indexOf("b_boeschung") >= 0 && s.freigeschaltet.indexOf("p_gleis") >= 0)
    assert.equal(s.freigeschaltet.indexOf("th_bahnuebergang") >= 0, pos(id) > pos("th_bahnuebergang"))
    // Den Bahnhof hat, wer daran vorbei ist, als erreichten Meilenstein: erschließbar, aber nicht von selbst offen
    assert.equal(S.viertelSperre(R, Object.assign({ viertel: [] }, s), "bahnhof"), null)
    assert.ok(!I.viertelOffen(R, Object.assign({ viertel: [] }, s), "bahnhof"))
  }
  // Am Ende der Reihe: am Ende der neuen Reihe
  assert.equal(umgerechnet(alt.length).reihe, L.length)
  // Einmal je Fassung: ein zweiter Lauf ändert nichts
  const s = umgerechnet(alt.findIndex((x) => x.id === "th_vu"))
  const vorher = JSON.stringify(s)
  I.reiheFassung(R, s)
  assert.equal(JSON.stringify(s), vorher)
  // Schon gekaufte Arten kommen nicht doppelt in die Liste
  const g = { reihe: alt.length, freigeschaltet: [], einsatzarten: { b_boeschung: { aktiv: true } } }
  I.reiheFassung(R, g)
  assert.equal(g.freigeschaltet.indexOf("b_boeschung"), -1)
})

test("Neuer Stand: kennt schon die aktuelle Fassung, nichts wird umgerechnet", () => {
  const s = S.neuerStand(R, T0, 3)
  const r = S.fortschreiben(s, T0 + MIN, () => "trocken", R)
  assert.equal(r.reihe_fassung, R.REIHE_FASSUNG)
  assert.equal(r.reihe, s.reihe)
})

test("Bahn-Einsätze nur in Elbe Springs mit Bahnhof: anderswo zählen sie in der Reihe als erledigt, Kauf erst mit Viertel", () => {
  for (const id of BAHN_ARTEN) {
    assert.ok(I.schrittErledigt({ welt: undefined, einsatzarten: {}, freigeschaltet: [] }, L[pos(id)], R), id)
    assert.ok(!I.schrittErledigt({ welt: "elbe", einsatzarten: {}, freigeschaltet: [] }, L[pos(id)], R), id)
  }
  const a = R.EINSATZARTEN.p_gleis
  assert.ok(!I.artViertelOffen(R, { welt: "elbe", viertel: [] }, a))
  assert.ok(I.artViertelOffen(R, { welt: "elbe", viertel: ["bahnhof"] }, a))
  assert.ok(!I.artViertelOffen(R, { welt: undefined, viertel: ["bahnhof"] }, a))
  assert.ok(I.artViertelOffen(R, { welt: undefined }, R.EINSATZARTEN.tier_katze))
  // Kauf: freigeschaltet, aber das Viertel ist zu
  const s = S.neuerStand(R, T0, 5)
  s.welt = "elbe"
  s.viertel = []
  s.reihe = pos("p_gleis") + 1
  s.freigeschaltet.push("p_gleis")
  s.muenzen = 1e6
  const r = S.kaufe(s, { art: "einsatzart", id: "p_gleis" }, T0, R)
  assert.match(r.fehler || "", /Viertel Bahnhof/)
})

test("Karte: Ausbaustufen der Viertel und Bahnübergänge nur aus Elbe Springs, geprüft", () => {
  const E = mitKarte(R, karte({ viertel_stufen: { bahnhof: 3, "x y": 2, gewerbe: 1.5 }, bahnuebergaenge: [{ x: 10, z: 12 }, { x: "a" }] }))
  assert.deepEqual(E.VIERTEL_STUFEN, { bahnhof: 3 })
  assert.deepEqual(E.BAHNUEBERGAENGE, [{ x: 10, z: 12 }])
  assert.equal(I.bahnStufe(E), 3)
  const alt = mitKarte(R, karte({}))
  assert.deepEqual(alt.BAHNUEBERGAENGE, [])
  assert.equal(I.bahnStufe(alt), 0)
  const dorf = mitKarte(R, karte({ welt: undefined, viertel_stufen: { bahnhof: 3 }, bahnuebergaenge: [{ x: 1, z: 1 }] }))
  assert.deepEqual(dorf.BAHNUEBERGAENGE, [])
})

test("Schranke: zu von vor_s vor bis nach_s nach der Durchfahrt, ab Stufe 4 im Halbstundentakt", () => {
  const E = mitKarte(R, karte({ viertel_stufen: { bahnhof: 0 } }))
  const B = R.BAHN
  const stunde = Date.UTC(2026, 9, 13, 12) // 14 Uhr Ortszeit
  const ost = stunde + B.fahrplan.rb[0].bue_s * 1000
  assert.equal(I.schrankeOffenAb(E, ost), ost + B.schranke.nach_s.rb * 1000)
  assert.equal(I.schrankeOffenAb(E, ost - (B.schranke.vor_s + 1) * 1000), ost - (B.schranke.vor_s + 1) * 1000)
  const halb = ost + 30 * MIN
  assert.equal(I.schrankeOffenAb(E, halb), halb)
  const E4 = mitKarte(R, karte({ viertel_stufen: { bahnhof: 4 } }))
  assert.equal(I.schrankeOffenAb(E4, halb), halb + B.schranke.nach_s.rb * 1000)
  // Güterzug: länger zu
  const g = B.fahrplan.gueter[2]
  const tag = Date.UTC(2026, 9, 12, 22) // Mitternacht Ortszeit
  assert.equal(I.schrankeOffenAb(E, tag + g.bue_s * 1000), tag + (g.bue_s + B.schranke.nach_s.gueter) * 1000)
  // Am Tag sind es höchstens ein paar Minuten zu, nie länger als eine Durchfahrt
  let zu = 0
  for (let t = tag; t < tag + 24 * STD; t += 10000) zu += I.schrankeOffenAb(E, t) > t ? 10 : 0
  assert.ok(zu > 30 * 60 && zu < 60 * 60, `zu ${zu} s`)
})

test("Bahnübergang auf der Route: nur wer über das Gleis fährt, Anteil des Wegs bis dorthin", () => {
  const E = mitKarte(R, karte({ bahnuebergaenge: [{ x: 10, z: 12 }] }))
  assert.ok(Math.abs(I.bahnKreuzung(E, [{ x: 10, z: 0 }, { x: 10, z: 20 }]) - 0.6) < 1e-9)
  assert.ok(Math.abs(I.bahnKreuzung(E, [{ x: 10, z: 0 }, { x: 10, z: 12 }, { x: 10, z: 20 }]) - 0.6) < 1e-9)
  assert.equal(I.bahnKreuzung(E, [{ x: 10, z: 0 }, { x: 10, z: 12 }]), null)
  assert.equal(I.bahnKreuzung(E, [{ x: 10, z: 0 }, { x: 10, z: 12 }, { x: 11, z: 6 }]), null)
  assert.equal(I.bahnKreuzung(E, [{ x: 30, z: 0 }, { x: 30, z: 20 }]), null)
  assert.equal(I.bahnKreuzung(mitKarte(R, karte({})), [{ x: 10, z: 0 }, { x: 10, z: 20 }]), null)
})

test("Freigabe: Böschungsbrand wartet auf Bahnstrom aus und geerdet, ab Stufe 3 schneller (Stützpunkt, eigene Erdung)", () => {
  const meldung = T0 + 6 * STD + 20 * MIN
  const lauf = (stufe) => {
    const E = mitKarte(R, karte({ viertel_stufen: { bahnhof: stufe } }))
    const r = I.plane(E, stand(E), boeschung(meldung), meldung)
    assert.ok(r.plan, r.grund)
    return r.plan
  }
  const B = R.BAHN
  const a = lauf(0)
  assert.equal(a.freigabe.art, "erden")
  assert.equal(a.freigabe.durch, "notfallmanager")
  assert.equal(a.freigabe.notfallmanager, meldung + B.notfallmanager.anfahrt_min * MIN)
  assert.equal(a.freigabe.frei, meldung + (B.notfallmanager.anfahrt_min + B.erden_min) * MIN)
  assert.equal(a.freigabe.warten_s, Math.round((a.freigabe.frei - a.eintreffen) / 1000))
  const f = a.faktoren.find((x) => x.grund === "freigabe")
  assert.equal(f.sekunden, a.freigabe.warten_s)
  assert.match(f.text, /Bahnstrom aus und geerdet/)
  // Gearbeitet wird erst nach der Freigabe
  assert.ok(a.arbeit_ende - a.freigabe.frei >= 10 * MIN)
  const c = lauf(3)
  assert.equal(c.freigabe.durch, "feuerwehr")
  assert.equal(c.freigabe.frei, Math.max(meldung + B.abschalten_min * MIN, c.eintreffen) + B.erden_feuerwehr_min * MIN)
  assert.ok(c.arbeit_ende < a.arbeit_ende - 10 * MIN)
})

test("Freigabe sperren: die Streife geht erst ins Gleis, wenn die Strecke gesperrt ist", () => {
  const f = I.bahnFreigabe(R, { welt: "elbe" }, R.EINSATZARTEN.p_gleis, T0, T0 + MIN)
  assert.equal(f.art, "sperren")
  assert.equal(f.frei, T0 + R.BAHN.sperren_min * MIN)
  assert.equal(I.bahnFreigabe(R, { welt: "elbe" }, R.EINSATZARTEN.tier_katze, T0, T0), null)
})

test("Schranke unterwegs: wer zu Zugzeiten über den Bahnübergang muss, wartet; ohne Bahnhof oder Übergang nie", () => {
  const E = mitKarte(R, karte({ bahnuebergaenge: [{ x: 10, z: 12 }], viertel_stufen: { bahnhof: 0 } }))
  const ohne = mitKarte(R, karte({}))
  const stunde = Date.UTC(2026, 9, 13, 12)
  let gewartet = 0
  for (let m = 0; m < 60; m++) {
    const t = stunde + m * MIN
    const mit = I.plane(E, stand(E), boeschung(t), t).plan
    const leer = I.plane(ohne, stand(ohne), boeschung(t), t).plan
    const zu = I.plane(E, stand(E, []), boeschung(t), t).plan
    const f = mit.faktoren.find((x) => x.grund === "schranke")
    assert.ok(!leer.faktoren.some((x) => x.grund === "schranke"))
    assert.ok(!zu.faktoren.some((x) => x.grund === "schranke"))
    if (f) {
      gewartet++
      assert.ok(f.sekunden > 0 && f.sekunden <= R.BAHN.schranke.vor_s + R.BAHN.schranke.nach_s.rb, `${f.sekunden} s`)
      assert.ok(mit.eintreffen > leer.eintreffen)
    } else assert.equal(mit.eintreffen, leer.eintreffen)
  }
  // Zwei Züge je Stunde: ein bis vier Alarmminuten treffen eine geschlossene Schranke
  assert.ok(gewartet >= 1 && gewartet <= 4, `${gewartet} Minuten`)
})

test("Pendler mit dem Zug: mit Bahnhof werktags schon um pendler_bis zurück", () => {
  const E = mitKarte(R, karte({}))
  assert.equal(I.pendlerBis(E, { welt: "elbe", viertel: ["bahnhof"] }), R.BAHN.pendler_bis)
  assert.equal(I.pendlerBis(E, { welt: "elbe", viertel: [] }), undefined)
  assert.equal(I.pendlerBis(R, { welt: undefined }), undefined)
  const t = Date.UTC(2026, 9, 13, R.BAHN.pendler_bis - 2 + 0) + 30 * MIN // Dienstag, eine halbe Stunde nach pendler_bis Ortszeit
  assert.ok(I.inArbeitszeit(R, t))
  assert.ok(!I.inArbeitszeit(R, t, R.BAHN.pendler_bis))
  // Wer auswärts arbeitet, ist mit dem Bahnhof dann schon einsatzbereit
  const beruf = Object.keys(R.BERUFE).find((b) => R.BERUFE[b].abwesend)
  const s = stand(E)
  const p = Object.assign({}, s.personal[0], { beruf })
  assert.ok(I.einsatzbereitFuer(E, p, "feuerwehr", t, s))
  s.viertel = []
  assert.ok(!I.einsatzbereitFuer(E, p, "feuerwehr", t, s))
})
