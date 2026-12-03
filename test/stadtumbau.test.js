// Stadtumbau Elbe Springs (0.48.0, docs/einsatzspiel/STADTUMBAU.md): node --test test/*.test.js
// Gerechnet wird mit der echten Karte aus dem Stadtplan der App (test/daten/elbe_karte.json, geschrieben und geprüft von
// app/src/stadt/karte_daten.test.ts): Wohnviertel unten links, Wache oben links, Uferstraße an der Ortsmitte und
// Mittelstraßenbrücke als Dauerbaustelle gesperrt.
const test = require("node:test")
const assert = require("node:assert/strict")
const R = require("../lebenswelt/pb_hooks/einsatz/regelwerk.js")
const S = require("../lebenswelt/pb_hooks/einsatz/simulation.js")
const { mitKarte } = require("../lebenswelt/pb_hooks/einsatz/karte.js")
const { vorspulen, mitPolizei } = require("./reihe_hilfe.js")
const KARTE = require("./daten/elbe_karte.json")

const MIN = 60000
const STD = 60 * MIN
const TAG = Date.UTC(2026, 10, 30, 9) // Montag, 10 Uhr Ortszeit (hell)
const trocken = () => "trocken"
const kopie = (x) => JSON.parse(JSON.stringify(x))
const I = S._intern

/** Karte eines Ausbaustands mit den Haustüren der Häuser des Stands (so schickt sie die App: i-tes Haus, i-te Tür) */
function karteFuer(stufe, s) {
  const k = kopie(KARTE[stufe])
  // Die Plätze der Wohnhäuser sind fest (WOHN_PLAETZE der App), die volle Karte kennt alle
  // (Häuser darüber hinaus, hier nur die der Polizei, die nicht zur Wache muss, behalten den Platz des Regelwerks)
  if (s) k.bauplaetze = s.haeuser.slice(0, KARTE.voll.bauplaetze.length).map((h, i) => ({ id: h.bauplatz, x: KARTE.voll.bauplaetze[i].x, z: KARTE.voll.bauplaetze[i].z }))
  return mitKarte(R, k)
}

/** Kleinste Alternative jeder Pflicht- und optimalen Gerätegruppe der Einsatzarten */
function geraeteFuer(arten) {
  const bedarf = {}
  for (const id of arten) {
    const a = R.EINSATZARTEN[id]
    for (const g of ((a.mindestens || {}).geraete || []).concat((a.optimal || {}).geraete || [])) {
      const slots = (alt) => Object.entries(alt).reduce((n, [k, v]) => n + R.GERAETE[k].slots * v, 0)
      const alt = g.filter((x) => Object.keys(x).every((k) => R.GERAETE[k])).sort((x, y) => slots(x) - slots(y))[0]
      if (alt) for (const [k, v] of Object.entries(alt)) bedarf[k] = Math.max(bedarf[k] || 0, v)
    }
  }
  return bedarf
}

/**
 * Stand in Elbe Springs nach dem Umbau: n Wohnhäuser der Reihe nach (die ersten neun im Wohnviertel unten links), je
 * Haus die Verkehrsmittel `mittel`, Fahrzeuge beladen mit dem Gerät der Einsatzarten, Gerät auch im Lager.
 */
function elbe(stufe, { n, mittel = [], fahrzeuge = [], geraetehaus = 0, arten, reihe = 0, voll = false, alarmierung = "sirene", ausbau = [], einlieger = false, polizei = 1 }) {
  let s = S.neuerStand(R, TAG - 3 * 24 * STD, 7)
  s.welt = "elbe"
  s.lage = 2
  vorspulen(R, s, reihe)
  s.gebaeude.geraetehaus = geraetehaus
  for (const a of ausbau) s.ausbau.push(a)
  const lehrgaenge = Object.keys(R.LEHRGAENGE).filter((k) => !R.LEHRGAENGE[k].org || R.LEHRGAENGE[k].org === "feuerwehr")
  for (let i = 0; i < n; i++) {
    const h = { id: "h" + ++s.zaehler, bauplatz: KARTE[stufe].bauplaetze[i].id, gekauft: TAG - 9 * 24 * STD, ausbau: mittel.concat(einlieger ? ["einliegerwohnung"] : []), alarmierung }
    s.haeuser.push(h)
    for (let k = 0; k < (einlieger ? 2 : 1); k++) {
      const p = { id: "p" + ++s.zaehler, org: "feuerwehr", name: "Kraft " + s.zaehler, anrede: "", haus: h.id, beruf: "ohne", lehrgaenge: {}, lehrgang_laeuft: null, psa: { stiefel: 2, helm: 1 }, einsaetze: 0, belegt_bis: 0, fitness: 70 }
      if (voll) {
        for (const l of lehrgaenge) p.lehrgaenge[l] = TAG - 60 * 24 * STD
        for (const [teil, st] of Object.entries(R.PSA_FEUERWEHR)) p.psa[teil] = st.length - 1
      }
      s.personal.push(p)
    }
  }
  const bedarf = geraeteFuer(arten)
  for (const typ of fahrzeuge) {
    const f = R.FAHRZEUGE[typ]
    s.fahrzeuge.push({ id: "f" + ++s.zaehler, typ, beladung: !f.gezogen && f.tempo_kmh > 6 ? Object.assign({}, bedarf) : {}, belegt_bis: 0 })
  }
  // Polizeistation mit Streifenwagen für die Folgeeinsätze (Absichern, Türöffnung begleiten)
  s = mitPolizei(S, R, s, 1, TAG - 3 * 24 * STD)
  if (polizei > 1) {
    // Die weiteren Beamtinnen und Beamten wohnen mit im ersten Polizeihaus (für Wohnhäuser ist kein Platz mehr)
    s.gebaeude.dienststelle = 2
    const erste = s.personal.find((q) => q.org === "polizei")
    for (let i = 1; i < polizei; i++) s.personal.push(Object.assign(kopie(erste), { id: "p" + ++s.zaehler, name: "Beamtin " + s.zaehler }))
    for (const p of s.personal.filter((q) => q.org === "polizei")) {
      for (const l of Object.keys(R.LEHRGAENGE).filter((k) => R.LEHRGAENGE[k].org === "polizei")) p.lehrgaenge[l] = TAG - 60 * 24 * STD
      p.psa = { weste: 1, funk: 1, bodycam: 1 }
    }
    for (let i = 0; i < 4; i++) s.fahrzeuge.push({ id: "f" + ++s.zaehler, typ: "fustw", beladung: { leitkegel: 2, anhaltekelle: 1 }, belegt_bis: 0 })
  }
  s.lager.feuerwehr = {}
  for (const [k, v] of Object.entries(bedarf)) s.lager.feuerwehr[k] = 2 * v
  for (const id of arten) {
    if (s.freigeschaltet.indexOf(id) < 0) s.freigeschaltet.push(id)
    s.einsatzarten[id] = { gekauft: TAG - 9 * 24 * STD, naechster: TAG + 1e12, nr: 0, anzahl: 0, erfolgreich: 0, beste_sterne: 0 }
  }
  for (const a of Object.values(s.einsatzarten)) a.naechster = TAG + 1e12
  s.training_naechster = TAG + 1e12
  s.bis = TAG - 2 * 24 * STD
  const E = karteFuer(stufe, s)
  return { E, s: S.fortschreiben(s, TAG - 1, trocken, E) }
}

/** Ruhiges Regelwerk: keine Einsätze von selbst */
const ruhig = (E) => Object.assign({}, E, { EINSATZARTEN: Object.fromEntries(Object.entries(E.EINSATZARTEN).map(([k, a]) => [k, Object.assign({}, a, { intervall_min: 1e6 })])) })

/** Eine Einsatzart an einem Ort auslösen und abschließen */
function einsatz(E, s0, art, ort, t = TAG) {
  const x = kopie(s0)
  const e = I.erzeuge(E, x, art, t, trocken, null, ort)
  const f = S.fortschreiben(x, t + 10 * STD, trocken, ruhig(E))
  return f.abgeschlossen.find((a) => a.id === e.id)
}

/** Anfahrt einer Kraft zum Gerätehaus in Sekunden (Alarm bis Ankunft) mit genau diesem Verkehrsmittel */
function anfahrt(E, s, p, mittel) {
  const x = kopie(s)
  const h = x.haeuser.find((y) => y.id === p.haus)
  h.ausbau = mittel === "zu_fuss" ? [] : mittel === "ebike" ? ["fahrrad", "ebike"] : [mittel]
  const w = I.heimweg(E, x, x.personal.find((q) => q.id === p.id), TAG + 2 * STD, "trocken")
  assert.equal(w.weg.mittel, mittel)
  return (w.weg.da - (TAG + 2 * STD)) / 1000
}

test("Karte nach dem Umbau: Dauerbaustellen fehlen im Straßennetz, Sperrflächen sind da, die Lage ist 2", () => {
  for (const [stufe, k] of Object.entries(KARTE)) {
    const E = mitKarte(R, k)
    assert.equal(E.KARTE_LAGE, 2, stufe)
    const ids = new Set(E.STRASSEN.knoten.map((x) => x.id))
    for (const f of ["6:14", "6:15", "7:11", "8:11", "9:11"]) assert.ok(!ids.has(f), stufe + " " + f)
    // Ring um den Ortsrand von Anfang an: Oststraße an Mittel- und Nordstraße
    for (const f of ["16:6", "16:11", "6:16"]) assert.ok(ids.has(f), stufe + " " + f)
    assert.ok(E.SPERRFLAECHEN.length > 20)
  }
})

test("Vom Wohnviertel zur Wache: außen herum über Südstraße, Oststraße und Nordstraßenbrücke, nie durch die Baustellen", () => {
  const E = mitKarte(R, KARTE.voll)
  const fw = E.ORTE.feuerwehrhaus
  for (const b of KARTE.voll.bauplaetze.slice(0, 9)) {
    const tuer = { x: b.x, z: b.z }
    for (const [art, weg] of [["strasse", I.strassenroute(E, tuer, fw)], ["fuss", I.fussroute(E, tuer, fw)]]) {
      // über die Oststraße (x 33) nach Norden
      assert.ok(weg.some((q) => Math.abs(q.x - 33) < 0.01 && q.z < 20), b.id + " " + art)
      // nie auf der gesperrten Uferstraße (x 12 bis 14, z 28 bis 32) oder der Mittelstraßenbrücke (x 14 bis 20, z 22 bis 24)
      for (let i = 1; i < weg.length; i++)
        for (let t = 0; t <= 1; t += 0.05) {
          const x = weg[i - 1].x + (weg[i].x - weg[i - 1].x) * t
          const z = weg[i - 1].z + (weg[i].z - weg[i - 1].z) * t
          assert.ok(!(x > 12 && x < 14 && z > 28 && z < 32), b.id + " " + art + " Kanalbau bei " + x + "," + z)
          assert.ok(!(x > 14 && x < 20 && z > 22 && z < 24), b.id + " " + art + " Brücke bei " + x + "," + z)
        }
      // gut 800 m
      assert.ok(I.linienLaenge(weg) * E.METER_JE_EINHEIT > 700, b.id + " " + art + " " + I.linienLaenge(weg))
    }
  }
})

test("Abkürzung in Metern: höchstens 90 m und nie über Wasser, durch Gebäude oder quer durch ein Viertel", () => {
  const E = mitKarte(R, KARTE.voll)
  assert.equal(I.abkuerzungMax(E), 9)
  // Quer über die Aue (zwischen den Brücken) geht es nicht
  assert.equal(I.geradeFrei(E, { x: 13.5, z: 18 }, { x: 19.5, z: 18 }), false)
  // Durch die Ortsmitte an der Kanalbaustelle vorbei auch nicht
  assert.equal(I.geradeFrei(E, { x: 11.5, z: 35 }, { x: 11, z: 27 }), false)
  // Auf dem Gehweg entlang der Straße schon
  assert.equal(I.geradeFrei(E, { x: 13, z: 33 }, { x: 13, z: 39 }), true)
  // Ohne Sperrflächen (Dorf) bleibt alles wie bisher
  assert.equal(I.geradeFrei(R, { x: 13.5, z: 18 }, { x: 19.5, z: 18 }), true)
})

test("Verkehrsmittel zählen: zu Fuß < Fahrrad < E-Bike < Auto, das Auto mehr als 20 s vor dem E-Bike, von jedem Haus", () => {
  const { E, s } = elbe("voll", { n: 9, arten: ["tier_katze"] })
  const zeilen = []
  for (const p of s.personal.filter((q) => q.org === "feuerwehr")) {
    const t = Object.fromEntries(["zu_fuss", "fahrrad", "ebike", "auto"].map((m) => [m, anfahrt(E, s, p, m)]))
    zeilen.push(t)
    assert.ok(t.zu_fuss > t.fahrrad && t.fahrrad > t.ebike && t.ebike > t.auto, JSON.stringify(t))
    assert.ok(t.ebike - t.auto > 20, "Auto nur " + (t.ebike - t.auto) + " s vor dem E-Bike: " + JSON.stringify(t))
    // Fahrrad gegen zu Fuß: Minuten, nicht Sekunden
    assert.ok(t.zu_fuss - t.fahrrad > 180, JSON.stringify(t))
  }
  // Mit dem Parkplatz am Gerätehaus ist das Auto noch 20 s schneller
  const p = s.personal.find((q) => q.org === "feuerwehr")
  const mitParkplatz = kopie(s)
  mitParkplatz.ausbau.push("parkplatz")
  assert.ok(Math.abs(anfahrt(E, s, p, "auto") - anfahrt(E, mitParkplatz, p, "auto") - 20) < 1)
})

test("Zielzeiten: In der neuen Lage bekommt die Feuerwehr den längeren Weg dazu, je nach Stelle in der Freischaltreihe", () => {
  const E = mitKarte(R, KARTE.start)
  const plus = (id) => E.EINSATZARTEN[id].ziel_eintreffen_min - (R.EINSATZARTEN[id].ziel_eintreffen_min || R.EINSATZARTEN[id].ablauf_min)
  assert.equal(plus("tier_katze"), 10) // Anfang: zu Fuß
  assert.equal(plus("b_brandserie"), 10)
  assert.equal(plus("b_wertstoffhof"), 3.5) // Mitte: Fahrrad
  assert.equal(plus("th_vu"), 3.5)
  assert.equal(plus("b_wohnung"), 1.5) // später: Auto
  assert.equal(plus("gl_hochwasser"), 1.5)
  assert.equal(E.EINSATZARTEN.tier_katze.anfahrt_zuschlag_min, 10)
  // Folgeeinsätze der Feuerwehr: der letzte Zuschlag
  assert.equal(plus("fw_suche"), 1.5)
  // Polizei (03.12.2026): kleiner, nach dem Fahrzeug, das sie an der Stelle hat (Fußstreife, Fahrradstreife, Streifenwagen)
  assert.equal(plus("p_ruhestoerung"), 4)
  assert.equal(plus("p_hilflos"), 4)
  assert.equal(plus("p_vu_sachschaden"), 1.5)
  assert.equal(plus("p_schlaegerei"), 1.5)
  assert.equal(plus("p_vermisst"), 0.5)
  // Folgeeinsätze der Polizei wie ihr frühester Auslöser: Ölspur (1), Türöffnung (7), Räumung (21), ohne Auslöser der letzte
  assert.equal(plus("p_verkehrsregelung"), 4)
  assert.equal(plus("p_tuer_begleitung"), 1.5)
  assert.equal(plus("p_raeumung"), 0.5)
  assert.equal(plus("p_baulaerm"), 0.5)
  // Rettungsdienst und die anderen sind im Dienst an ihrem Gebäude und haben keinen Umweg durch die Sperrungen
  assert.equal(E.EINSATZARTEN.rd_sturz, R.EINSATZARTEN.rd_sturz)
  for (const a of Object.values(E.EINSATZARTEN)) if (a.org !== "feuerwehr" && a.org !== "polizei") assert.equal(a.anfahrt_zuschlag_min, undefined, a.name)
  // Alte Lage (Karte ohne lage) und Dorf: das Regelwerk unverändert
  const alt = kopie(KARTE.start)
  delete alt.lage
  assert.equal(mitKarte(R, alt).EINSATZARTEN, R.EINSATZARTEN)
  assert.equal(R.EINSATZARTEN.tier_katze.ziel_eintreffen_min, 4)
})

test("Spielanfang zu Fuß: Die drei Kräfte holen die Katze mit 5 Sternen, obwohl sie über zwei Brücken zur Wache laufen", () => {
  const { E, s } = elbe("start", { n: 3, arten: ["tier_katze", "th_oelspur"], fahrzeuge: ["handzugwagen"] })
  for (const ort of ["baum_feuerwehr", "baum_markt"]) {
    const e = einsatz(E, s, "tier_katze", ort)
    assert.equal(e.status, "abgeschlossen", e.grund)
    assert.ok(e.plan.zu_fuss)
    assert.ok(e.plan.personen.every((x) => x.weg && x.weg.mittel === "zu_fuss"))
    // zu Fuß gut neun Minuten bis zur Wache
    assert.ok(e.plan.personen.every((x) => x.weg.da - e.meldung > 9 * MIN), JSON.stringify(e.plan.personen.map((x) => x.weg)))
    assert.equal(e.bewertung.sterne, 5, ort + " " + JSON.stringify(e.bewertung.abzuege))
  }
  const oel = einsatz(E, s, "th_oelspur", "kreuzung")
  assert.equal(oel.bewertung.sterne, 5, JSON.stringify(oel.bewertung.abzuege))
})

test("Mitte mit Fahrrädern: 5 Sterne wie vor dem Umbau; zu Fuß kommen die Brände zu spät", () => {
  const arten = ["b_wertstoffhof", "b_pkw", "th_tuer", "th_kind_auto", "silvester"]
  const orte = [["b_wertstoffhof", "deponie"], ["b_pkw", "hauptstrasse_ost"], ["th_tuer", "nachbarhaus"], ["th_kind_auto", "schule"], ["silvester", "festplatz"]]
  const opt = { n: 8, arten, fahrzeuge: ["handzugwagen", "tsf", "mtw"], geraetehaus: 2, reihe: 12, voll: true }
  const rad = elbe("mitte", Object.assign({ mittel: ["fahrrad"] }, opt))
  const fuss = elbe("mitte", opt)
  let weniger = 0
  for (const [art, ort] of orte) {
    const r = einsatz(rad.E, rad.s, art, ort)
    const f = einsatz(fuss.E, fuss.s, art, ort)
    assert.equal(r.bewertung.sterne, 5, art + " mit Rad " + JSON.stringify(r.bewertung.abzuege))
    assert.ok(r.plan.personen.some((x) => x.weg && x.weg.mittel === "fahrrad"))
    assert.ok(f.plan.eintreffen - f.meldung > r.plan.eintreffen - r.meldung + 4 * MIN, art)
    if (f.bewertung.sterne < r.bewertung.sterne) weniger++
  }
  assert.ok(weniger >= 3, "zu Fuß nur bei " + weniger + " Einsätzen weniger Sterne")
})

test("Voll ausgebaut mit Autos: sechs Feuerwehreinsätze fast gleichzeitig, und der Tag ist ein 5-Sterne-Tag", () => {
  const arten = ["b_hecke", "th_oelspur", "tier_katze", "b_muelltonne", "th_tuer", "b_pkw"]
  const { E, s: s0 } = elbe("voll", {
    // beide Wohnviertel, mit Einliegerwohnung 28 Feuerwehrleute (wie in gleichzeitig.test.js)
    n: 14,
    einlieger: true,
    polizei: 8,
    mittel: ["fahrrad", "ebike", "auto"],
    arten,
    fahrzeuge: ["hlf20", "lf10", "mlf", "tsf_w", "rw", "mtw", "elw1"],
    geraetehaus: 4,
    // wie in gleichzeitig.test.js: Rettungsdienst und Bauhof noch nicht im Spiel, ihre Folgeeinsätze kommen nicht
    reihe: 10,
    voll: true,
    alarmierung: "app",
    ausbau: ["spinde", "parkplatz", "fahrradstaender", "alarmmonitor", "funkraum"],
  })
  for (const abstand of [0, 1, 2]) {
    const st = kopie(s0)
    arten.forEach((a, i) => (st.einsatzarten[a].naechster = TAG + i * abstand * MIN))
    const s = S.fortschreiben(st, TAG + 8 * STD, trocken, ruhig(E))
    const heute = s.abgeschlossen.filter((e) => e.meldung >= TAG)
    const fw = heute.filter((e) => R.EINSATZARTEN[e.art].org === "feuerwehr")
    assert.equal(fw.length, 6, "abstand " + abstand)
    assert.ok(fw.every((e) => !e.alarm_spaeter_s && !e.plan.extern), JSON.stringify(fw.map((e) => [e.art, e.alarm_spaeter_s])))
    // Die meisten kommen mit dem Auto
    const wege = fw.flatMap((e) => e.plan.personen.filter((x) => x.weg).map((x) => x.weg.mittel))
    assert.ok(wege.filter((m) => m === "auto").length > wege.length / 2, JSON.stringify(wege))
    const tag = Object.values(s.tage).find((d) => d.anzahl === heute.length)
    assert.ok(tag, "Tagesbilanz")
    assert.ok(tag.sterne / tag.anzahl >= 4.9 && I.fuenfSterneTag(tag), "abstand " + abstand + ": Ø " + tag.sterne / tag.anzahl + " " + JSON.stringify(heute.map((e) => [e.art, e.bewertung.sterne, e.bewertung.abzuege])))
  }
})

test("Polizei: Die Streife fährt außen herum, der Umweg kostet mit dem vorgesehenen Fahrzeug keinen Stern", () => {
  const arten = ["p_ruhestoerung", "p_falschparker", "p_hilflos", "p_vu_sachschaden", "p_wild", "p_einbruch"]
  const geraet = { unfallaufnahme: 1, leitkegel: 2, warnleuchte: 4, taschenlampe: 2, notfallrucksack: 1, spurensicherung: 1 }
  const lage = (stufe, polizei, typ) => {
    const r = elbe(stufe, { n: 3, arten, polizei, fahrzeuge: ["tsf"], geraetehaus: 2, reihe: 30, voll: true })
    r.s.fahrzeuge = r.s.fahrzeuge.filter((f) => R.FAHRZEUGE[f.typ].org !== "polizei")
    if (typ) r.s.fahrzeuge.push({ id: "f" + ++r.s.zaehler, typ, beladung: Object.assign({}, geraet), belegt_bis: 0 })
    return r
  }
  // Spielanfang, eine Beamtin zu Fuß: Ruhestörung nachts im Wohnviertel unten links, gut 13 Minuten unterwegs (vor dem
  // Umbau knapp 4). 3 Sterne wie vorher: Abzug nur, weil sie allein ist (Eigensicherung), nicht für den Weg.
  const anfang = lage("start", 1, null)
  const ruhe = einsatz(anfang.E, anfang.s, "p_ruhestoerung", "nachbarhaus", TAG + 13 * STD)
  assert.ok(ruhe.plan.eintreffen - ruhe.meldung > 12 * MIN, String((ruhe.plan.eintreffen - ruhe.meldung) / MIN))
  assert.equal(ruhe.bewertung.sterne, 3, JSON.stringify(ruhe.bewertung.abzuege))
  assert.deepEqual(ruhe.bewertung.abzuege.map((a) => a.grund), ["eigensicherung_zwei"])
  // Zu zweit zu Fuß und mit der Fahrradstreife: jeder Einsatz an jedem seiner Orte mit 5 Sternen
  for (const [typ, min] of [["fusstreife", 6], ["fahrradstreife", 2.5]]) {
    const { E, s } = lage("mitte", 2, typ)
    let weit = 0
    for (const art of arten) for (const ort of R.EINSATZARTEN[art].orte) {
      const e = einsatz(E, s, art, ort)
      assert.equal(e.bewertung.sterne, 5, typ + " " + art + "@" + ort + " " + JSON.stringify(e.bewertung.abzuege))
      weit = Math.max(weit, (e.plan.eintreffen - e.meldung) / MIN)
    }
    assert.ok(weit > min, typ + ": längster Weg " + weit)
  }
})

test("Umzug gespeicherter Stände: jeder Punkt einmal in die neue Lage, zweimal angewendet bleibt alles gleich", () => {
  const E = mitKarte(R, KARTE.start)
  // Ein Stand von vor dem Umbau mit Punkten in allen vier Vierteln, die umziehen, und einem, der bleibt (Ortsmitte)
  const s = S.neuerStand(R, TAG, 3)
  s.welt = "elbe"
  delete s.lage
  s.baustellen = [{ art: "haus", ziel: "h1", ort: { x: 3, z: 19 }, start: TAG, ende: TAG + STD }]
  s.bauchronik = [{ ort: { x: 24, z: 18 } }]
  s.laufend = [
    {
      id: "e1",
      art: "tier_katze",
      ort: "punkt:5.5:9.2",
      plan: { personen: [{ id: "p1", weg: { von: { x: 1, z: 21.5 }, halt: [{ x: 13, z: 20, s: 5 }] } }], wasser: { punkte: [[22, 16], [5, 28]] } },
    },
    { id: "e2", art: "b_muelltonne", ort: "punkt:3:40" },
  ]
  s.muell = { fahrten: [{ punkte: [[2, 38], [6, 27]] }] }
  const vorher = kopie(s)
  assert.equal(I.stadtumbau(E, s), true)
  assert.equal(s.lage, 2)
  assert.deepEqual(s.baustellen[0].ort, { x: 3, z: 39 }) // Wohnviertel: z + 20
  assert.deepEqual(s.bauchronik[0].ort, { x: 4, z: 10 }) // Wache: x - 20, z - 8
  assert.equal(s.laufend[0].ort, "punkt:5.5:19.2") // Mein Alltag: z + 10
  assert.deepEqual(s.laufend[0].plan.personen[0].weg.von, { x: 1, z: 41.5 })
  assert.deepEqual(s.laufend[0].plan.personen[0].weg.halt[0], { x: 13, z: 20, s: 5 }) // Uferstraße bleibt
  assert.deepEqual(s.laufend[0].plan.wasser.punkte, [[2, 8], [5, 28]]) // Ortsmitte bleibt
  assert.equal(s.laufend[1].ort, "punkt:23:20") // Kirchweg: x + 20, z - 20
  assert.deepEqual(s.muell.fahrten[0].punkte, [[22, 18], [6, 27]])
  // Ein zweites Mal: nichts mehr
  const einmal = kopie(s)
  assert.equal(I.stadtumbau(E, s), false)
  assert.deepEqual(s, einmal)
  // Ohne die neue Karte (Dorf, alte App) und für das Dorf bleibt der Stand, wie er ist
  const dorf = kopie(vorher)
  assert.equal(I.stadtumbau(R, dorf), false)
  assert.deepEqual(dorf, vorher)
  const imDorf = Object.assign(kopie(vorher), { welt: undefined })
  assert.equal(I.stadtumbau(E, imDorf), false)
  // Beim Fortschreiben mit der neuen Karte zieht der Stand um, danach nicht wieder
  const f = S.fortschreiben(Object.assign(kopie(vorher), { laufend: [] }), TAG + MIN, trocken, ruhig(E))
  assert.equal(f.lage, 2)
  assert.deepEqual(f.baustellen.find((b) => b.ziel === "h1").ort, { x: 3, z: 39 })
  const f2 = S.fortschreiben(f, TAG + 2 * MIN, trocken, ruhig(E))
  assert.deepEqual(f2.baustellen.find((b) => b.ziel === "h1").ort, { x: 3, z: 39 })
  // Ein neuer Stand mit der neuen Karte ist schon in der neuen Lage
  assert.equal(S.neuerStand(E, TAG, 1).lage, 2)
})
