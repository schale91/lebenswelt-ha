// Gleichzeitige Einsätze (02.12.2026, docs/einsatzspiel/GLEICHZEITIG.md): node --test test/*.test.js
const test = require("node:test")
const assert = require("node:assert/strict")
const R = require("../lebenswelt/pb_hooks/einsatz/regelwerk.js")
const S = require("../lebenswelt/pb_hooks/einsatz/simulation.js")
const { vorspulen } = require("./reihe_hilfe.js")

const MIN = 60000
const STD = 60 * MIN
const T0 = Date.UTC(2026, 10, 30, 18) // Montag, 19 Uhr Ortszeit
const trocken = () => "trocken"
const kopie = (x) => JSON.parse(JSON.stringify(x))
const OHNE = Object.assign({}, R, { GLEICHZEITIG: undefined })
const GERAETE = { klappleiter: 2, tierhandschuhe: 2, transportbox: 2, pulverloescher: 2, oelbinder: 8, besen_schaufel: 2, leitkegel: 2, warnleuchte: 2, kuebelspritze: 2, ts_alt: 1, c_schlauch_15: 4, cm_strahlrohr: 2, standrohr: 1, verteiler: 1, b_schlauch: 2, hrt: 2 }
const PSA = { helm: 2, stiefel: 1, jacke: 1, handschuhe: 1, haube: 1, th_kleidung: 1 }

/**
 * Kleine bis mittlere Feuerwehr: n Kräfte in den ersten Bauplätzen (immer erreichbar, Sirene), Handzugwagen und TSF,
 * Katze, Mülltonne, Ölspur, Heckenbrand, Geräte im Lager. Alle Einsatzarten ruhen, bis ein Test sie anstößt.
 */
function wehr({ n = 4, fahrzeuge = ["handzugwagen", "tsf"], alarmierung = "sirene", Rx = R } = {}) {
  let s = S.neuerStand(Rx, T0 - 2 * STD, 11)
  vorspulen(Rx, s, 6)
  const kaufe = (a) => {
    const r = S.kaufe(s, a, T0 - STD, Rx)
    if (r.fehler) throw new Error(JSON.stringify(a) + ": " + r.fehler)
    s = r.stand
    for (const b of s.baustellen.slice()) S._intern.fertigstellen(Rx, s, b, T0 - STD)
  }
  for (let i = 0; i < 3; i++) kaufe({ art: "gebaeude", id: "geraetehaus" })
  for (const bp of Rx.BAUPLAETZE.slice(0, n)) kaufe({ art: "bauplatz", id: bp.id, bewohner: { org: "feuerwehr", beruf: "ohne" } })
  for (const p of s.personal) {
    for (const l of ["tm2", "fahrberechtigung", "sprechfunk", "tf", "maschinist"]) p.lehrgaenge[l] = T0 - 30 * 24 * STD
    p.psa = Object.assign({}, PSA)
  }
  for (const h of s.haeuser) h.alarmierung = alarmierung
  for (const id of fahrzeuge) kaufe({ art: "fahrzeug", id })
  for (const id of ["tier_katze", "b_muelltonne", "th_oelspur", "b_hecke"]) {
    if (s.freigeschaltet.indexOf(id) < 0) s.freigeschaltet.push(id)
    if (!s.einsatzarten[id]) kaufe({ art: "einsatzart", id })
  }
  for (const [id, k] of Object.entries(GERAETE)) kaufe({ art: "geraet", id, anzahl: k })
  for (const a of Object.values(s.einsatzarten)) a.naechster = T0 + 1e12
  s.training_naechster = T0 + 1e12
  s.bis = T0 - STD
  return s
}

/**
 * Voll ausgebaute Feuerwehr wie in Elbe Springs: 15 Wohnhäuser mit Einliegerwohnung (30 Kräfte), App-Alarmierung,
 * Fahrrad, E-Bike und Auto, alle Lehrgänge, beste Schutzausrüstung, Schwerpunktfeuerwehr mit Ausbauten, sieben
 * Fahrzeuge, drei Gerätewarte, Geräte für jede Einsatzart viermal. Dazu die Polizei (Polizeistation, acht Beamtinnen
 * und Beamte, vier Streifenwagen) für die Folgeeinsätze. Die Gerätewarte packen einen Tag lang.
 */
function vollAusgebaut(arten, Rx = R) {
  let s = S.neuerStand(Rx, T0 - 3 * 24 * STD, 7)
  vorspulen(Rx, s, 10)
  s.gebaeude.geraetehaus = 4
  s.gebaeude.dienststelle = 2
  for (const a of ["spinde", "parkplatz", "fahrradstaender", "alarmmonitor", "schlauchwaesche", "schlauchturm", "atemschutzwerkstatt", "funkraum", "hydrant_a", "hydrant_b", "hydrantennetz"]) s.ausbau.push(a)
  const fw = Rx.ORTE.feuerwehrhaus
  const plaetze = Rx.BAUPLAETZE.slice().sort((a, b) => Math.hypot(a.x - fw.x, a.z - fw.z) - Math.hypot(b.x - fw.x, b.z - fw.z))
  const lehrgaenge = Object.keys(Rx.LEHRGAENGE).filter((k) => !Rx.LEHRGAENGE[k].org || Rx.LEHRGAENGE[k].org === "feuerwehr")
  for (let i = 0; i < 15; i++) {
    const h = { id: "h" + ++s.zaehler, bauplatz: plaetze[i].id, gekauft: T0 - 9 * 24 * STD, ausbau: ["fahrrad", "ebike", "auto", "einliegerwohnung"], alarmierung: "app" }
    s.haeuser.push(h)
    for (let k = 0; k < 2; k++) {
      const p = { id: "p" + ++s.zaehler, org: "feuerwehr", name: "Kraft " + s.zaehler, anrede: "", haus: h.id, beruf: "ohne", lehrgaenge: {}, lehrgang_laeuft: null, psa: {}, einsaetze: 0, belegt_bis: 0, fitness: 70 }
      for (const l of lehrgaenge) p.lehrgaenge[l] = T0 - 60 * 24 * STD
      for (const [teil, stufen] of Object.entries(Rx.PSA_FEUERWEHR)) p.psa[teil] = stufen.length - 1
      s.personal.push(p)
    }
  }
  for (const p of s.personal.slice(0, 3)) Object.assign(p, { beruf: "dorf", arbeitgeber: "geraetewart" })
  for (const typ of ["hlf20", "lf10", "mlf", "tsf_w", "rw", "mtw", "elw1"]) s.fahrzeuge.push({ id: "f" + ++s.zaehler, typ, beladung: {}, belegt_bis: 0 })
  s.muenzen = 1e9
  for (let i = 0; i < 8; i++) s = S.kaufe(s, { art: "personal", id: "polizei" }, T0 - 3 * 24 * STD, Rx).stand
  for (const p of s.personal.filter((q) => q.org === "polizei")) {
    for (const l of Object.keys(Rx.LEHRGAENGE).filter((k) => Rx.LEHRGAENGE[k].org === "polizei")) p.lehrgaenge[l] = T0 - 60 * 24 * STD
    p.psa = { weste: 1, funk: 1, bodycam: 1 }
  }
  for (let i = 0; i < 4; i++) s.fahrzeuge.push({ id: "f" + ++s.zaehler, typ: "fustw", beladung: { leitkegel: 2, anhaltekelle: 1 }, belegt_bis: 0 })
  // Geräte: je Einsatzart die kleinste Alternative jeder Pflicht- und optimalen Gruppe, viermal
  const bedarf = {}
  for (const id of arten) {
    const a = Rx.EINSATZARTEN[id]
    for (const g of ((a.mindestens || {}).geraete || []).concat((a.optimal || {}).geraete || [])) {
      const slots = (alt) => Object.entries(alt).reduce((n, [k, v]) => n + Rx.GERAETE[k].slots * v, 0)
      const alt = g.filter((x) => Object.keys(x).every((k) => Rx.GERAETE[k])).sort((x, y) => slots(x) - slots(y))[0]
      if (alt) for (const [k, v] of Object.entries(alt)) bedarf[k] = Math.max(bedarf[k] || 0, v)
    }
  }
  s.lager.feuerwehr = {}
  for (const [k, v] of Object.entries(bedarf)) s.lager.feuerwehr[k] = 4 * v
  for (const id of arten) {
    if (s.freigeschaltet.indexOf(id) < 0) s.freigeschaltet.push(id)
    s.einsatzarten[id] = { gekauft: T0 - 9 * 24 * STD, naechster: T0 + 1e12, nr: 0, anzahl: 0, erfolgreich: 0, beste_sterne: 0 }
  }
  s.training_naechster = T0 + 1e12
  s.bis = T0 - 2 * 24 * STD
  return S.fortschreiben(s, T0 - 1, trocken, Rx)
}

/** Einsätze lösen nacheinander aus (Art und Minuten nach T0), dann acht Stunden fortschreiben; danach ist Ruhe. */
function lauf(s, folge, Rx = R) {
  const st = kopie(s)
  for (const [art, min] of folge) st.einsatzarten[art].naechster = T0 + min * MIN
  const ruhig = Object.fromEntries(Object.entries(Rx.EINSATZARTEN).map(([k, a]) => [k, Object.assign({}, a, { intervall_min: 1e6 })]))
  return S.fortschreiben(st, T0 + 8 * STD, trocken, Object.assign({}, Rx, { EINSATZARTEN: ruhig }))
}
const von = (s, art) => s.abgeschlossen.find((e) => e.art === art && e.meldung >= T0)

/** Die Simulation von 0.46.11 (vor den gleichzeitigen Einsätzen) aus git. Ohne git: null. */
function alteSimulation() {
  try {
    const { execFileSync } = require("node:child_process")
    const fs = require("node:fs")
    const os = require("node:os")
    const path = require("node:path")
    const quelle = execFileSync("git", ["show", "71ad595:lebenswelt/pb_hooks/einsatz/simulation.js"], { cwd: __dirname, encoding: "utf8", stdio: ["ignore", "pipe", "ignore"] })
    const datei = path.join(fs.mkdtempSync(path.join(os.tmpdir(), "gz-")), "simulation_alt.js")
    fs.writeFileSync(datei, quelle)
    return require(datei)
  } catch {
    return null
  }
}

test("Ohne GLEICHZEITIG im Regelwerk rechnet alles Bit für Bit wie 0.46.11", (t) => {
  const Alt = alteSimulation()
  if (!Alt) return t.skip("git nicht da")
  for (const s0 of [wehr(), wehr({ n: 9 }), wehr({ n: 6, alarmierung: "fme_rueck", fahrzeuge: ["handzugwagen", "tsf", "mtw"] })]) {
    let i = 0
    for (const a of Object.values(s0.einsatzarten)) a.naechster = T0 + ++i * 7 * MIN
    const ende = T0 + 3 * 24 * STD
    assert.deepEqual(S.fortschreiben(s0, ende, trocken, OHNE), Alt.fortschreiben(s0, ende, trocken, OHNE))
  }
})

test("Heute (0.46.11): Wer umsonst kam, war zehn Minuten gebunden, der zweite Einsatz wartete und bekam einen Stern", () => {
  const s = lauf(wehr({ n: 9 }), [["tier_katze", 0], ["b_muelltonne", 3]], OHNE)
  const zweiter = von(s, "b_muelltonne")
  assert.ok(zweiter.alarm_spaeter_s >= 5 * 60, "wartete " + zweiter.alarm_spaeter_s + " s")
  assert.equal(zweiter.bewertung.sterne, 1)
})

test("Bereitschaft: Wer nicht mitfährt, bleibt am Gerätehaus und rückt sofort zum zweiten Einsatz aus", () => {
  const s = lauf(wehr({ n: 9 }), [["tier_katze", 0], ["b_muelltonne", 3]])
  const katze = von(s, "tier_katze")
  const zweiter = von(s, "b_muelltonne")
  assert.equal(katze.gleichzeitig, undefined)
  assert.ok(katze.plan.vergeblich.length >= 4)
  for (const v of katze.plan.vergeblich) assert.ok(v.seit === katze.plan.alarm && v.bis > v.ab, JSON.stringify(v))
  // sofort alarmiert, mit Kräften aus der Bereitschaft, nicht mit denen von der Katze
  assert.equal(zweiter.alarm_spaeter_s, undefined)
  assert.equal(zweiter.plan.alarm, zweiter.meldung)
  assert.ok(zweiter.plan.personen.every((x) => x.bereitschaft && !katze.plan.personen.some((k) => k.id === x.id)))
  assert.ok(zweiter.plan.personen[0].umgezogen - zweiter.meldung <= R.GLEICHZEITIG.bereitschaft_s * 1000 + 1)
  assert.deepEqual(zweiter.gleichzeitig.mit.map((x) => x.art), ["tier_katze"])
  assert.equal(zweiter.gleichzeitig.nr, 2)
  assert.ok(zweiter.gleichzeitig.bereitschaft >= 4)
  assert.ok(zweiter.bewertung.sterne >= 4, "Sterne " + zweiter.bewertung.sterne + JSON.stringify(zweiter.bewertung.abzuege))
  // Keine Person ist in zwei Einsätzen zugleich
  for (const x of zweiter.plan.personen) assert.ok(!katze.plan.personen.some((k) => k.id === x.id))
})

test("Kleiner Stand, zwei gleichzeitig: kein Totalabsturz mehr (Ziel der zweiten Einheit)", () => {
  for (const [n, alarmierung] of [[4, "sirene"], [4, "fme_rueck"]]) {
    const neu = von(lauf(wehr({ n, alarmierung }), [["tier_katze", 0], ["b_muelltonne", 3]]), "b_muelltonne")
    const alt = von(lauf(wehr({ n, alarmierung }), [["tier_katze", 0], ["b_muelltonne", 3]], OHNE), "b_muelltonne")
    assert.ok(neu.bewertung.sterne >= 3, n + " " + alarmierung + ": " + neu.bewertung.sterne)
    assert.ok(neu.bewertung.sterne > alt.bewertung.sterne, neu.bewertung.sterne + " > " + alt.bewertung.sterne)
    // Das Protokoll erklärt den Zuschlag
    const ende = neu.bewertung.abzuege.find((a) => a.grund === "einsatzende")
    if (ende) assert.match(ende.text, /Gleichzeitiger Einsatz: Ziel der zweiten Einheit/)
  }
})

test("Alle Kräfte gebunden: Der Einsatz wartet mit Grund, wird nachalarmiert, die Wartezeit zählt zur Hälfte", () => {
  // Drei Kräfte: Der Heckenbrand bindet alle, die Katze wartet (harmlos, keine Nachbarhilfe)
  const st = kopie(wehr({ n: 3 }))
  st.einsatzarten.b_hecke.naechster = T0
  st.einsatzarten.tier_katze.naechster = T0 + MIN
  const mitte = S.fortschreiben(st, T0 + 3 * MIN, trocken, R)
  const wartet = mitte.laufend.find((e) => e.art === "tier_katze")
  assert.ok(wartet.wartet)
  assert.match(wartet.grund, /Gebunden im gleichzeitigen Einsatz: Heckenbrand\. Die Leitstelle alarmiert nach/)
  const s = S.fortschreiben(mitte, T0 + 8 * STD, trocken, R)
  const katze = von(s, "tier_katze")
  const hecke = von(s, "b_hecke")
  assert.ok(katze.gleichzeitig.nachalarm > katze.meldung)
  assert.ok(katze.gleichzeitig.nachalarm >= hecke.plan.einsatzbereit)
  assert.ok(katze.gleichzeitig.warten_s > 0 && katze.gleichzeitig.warten_s <= Math.round((hecke.plan.einsatzbereit - katze.meldung) / 1000) + 1)
  assert.match(katze.gleichzeitig.grund, /Heckenbrand/)
  // Gewertet wird die Hälfte der Wartezeit: mit voller Wartezeit gäbe es weniger Sterne
  const voll = S._intern.bewerte(Object.assign({}, R, { GLEICHZEITIG: Object.assign({}, R.GLEICHZEITIG, { warten_anteil: 1 }) }), s, katze)
  assert.ok(katze.bewertung.sterne >= voll.sterne, katze.bewertung.sterne + " >= " + voll.sterne)
  assert.match(katze.bewertung.abzuege.find((a) => a.grund === "einsatzende").text, /Wartezeit auf gebundene Kräfte zählt zur Hälfte/)
  // In Teilen fortgeschrieben ergibt dasselbe wie am Stück
  assert.deepEqual(s, S.fortschreiben(st, T0 + 8 * STD, trocken, R))
})

test("Gerätewart: Mit übrigem Gerät bekommen weitere Fahrzeuge die Pflicht; er bleibt am Gerätehaus, wenn genug andere da sind", () => {
  const arten = ["b_hecke", "th_oelspur", "tier_katze", "b_muelltonne", "th_tuer", "b_pkw"]
  const s = vollAusgebaut(arten)
  const motor = s.fahrzeuge.filter((f) => R.FAHRZEUGE[f.typ].org === "feuerwehr")
  for (const id of arten) {
    const mind = R.EINSATZARTEN[id].mindestens.geraete
    const n = motor.filter((f) => !S._intern.fehlendeGruppen(mind, Object.assign({}, f.beladung, S._intern.merkmale(R, [f]))).length).length
    assert.ok(n >= 2, id + ": nur " + n + " Fahrzeug(e) mit der Pflicht")
  }
  // Ohne GLEICHZEITIG liegt die Pflicht jeder Art nur auf einem Fahrzeug (die Sollbeladung von 0.46.10)
  const alt = vollAusgebaut(arten, OHNE)
  assert.ok(S._intern.gwWertung(R, s, s.bis, motor, Object.fromEntries(motor.map((f) => [f.id, f.beladung])), arten) > S._intern.gwWertung(R, alt, alt.bis, alt.fahrzeuge.filter((f) => R.FAHRZEUGE[f.typ].org === "feuerwehr"), Object.fromEntries(alt.fahrzeuge.map((f) => [f.id, f.beladung])), arten))
  // Heckenbrand: Die Gerätewarte bleiben im Gerätehaus, es fahren andere
  const h = von(lauf(s, [["b_hecke", 0]]), "b_hecke")
  const gw = s.personal.filter((p) => p.arbeitgeber === "geraetewart").map((p) => p.id)
  assert.ok(!h.plan.personen.some((x) => gw.indexOf(x.id) >= 0))
})

test("Voll ausgebaut: sechs Feuerwehreinsätze fast gleichzeitig, und der Tag ist ein 5-Sterne-Tag", () => {
  const arten = ["b_hecke", "th_oelspur", "tier_katze", "b_muelltonne", "th_tuer", "b_pkw"]
  const s0 = vollAusgebaut(arten)
  for (const abstand of [0, 1, 2]) {
    const s = lauf(s0, arten.map((a, i) => [a, i * abstand]))
    const heute = s.abgeschlossen.filter((e) => e.meldung >= T0)
    const fw = heute.filter((e) => R.EINSATZARTEN[e.art].org === "feuerwehr")
    assert.equal(fw.length, 6, "abstand " + abstand)
    // Jeder hat eigene Kräfte und rückt sofort aus, die späteren als Zweitalarm
    assert.ok(fw.every((e) => !e.alarm_spaeter_s && !e.plan.extern), JSON.stringify(fw.map((e) => [e.art, e.alarm_spaeter_s])))
    // bei einer Minute Abstand laufen alle sechs zugleich (Nummer 6), bei zwei Minuten ist die Katze vor dem letzten fertig
    assert.equal(fw.filter((e) => e.gleichzeitig).length, 5)
    assert.equal(Math.max(...fw.map((e) => (e.gleichzeitig ? e.gleichzeitig.nr : 1))), abstand <= 1 ? 6 : 5)
    const tag = Object.values(s.tage).find((d) => d.anzahl === heute.length)
    assert.ok(tag, "Tagesbilanz")
    assert.ok(S._intern.fuenfSterneTag(tag), "abstand " + abstand + ": Ø " + tag.sterne / tag.anzahl + " " + JSON.stringify(heute.map((e) => [e.art, e.bewertung.sterne])))
  }
  // Ohne die neuen Regeln schafft derselbe Stand das nicht
  const alt = lauf(vollAusgebaut(arten, OHNE), arten.map((a, i) => [a, i]), OHNE)
  const heute = alt.abgeschlossen.filter((e) => e.meldung >= T0)
  assert.ok(heute.reduce((n, e) => n + e.bewertung.sterne, 0) / heute.length < 4.9)
})

test("Übernahme eines Stands von 0.46.11: Gebundene ohne Einsatz sind in Bereitschaft, sonst bleibt alles", (t) => {
  const Alt = alteSimulation()
  if (!Alt) return t.skip("git nicht da")
  const s0 = wehr({ n: 9 })
  s0.einsatzarten.tier_katze.naechster = T0
  // Mit der alten Simulation bis kurz nach der Katze: Wer umsonst kam, ist gebunden
  const alt = Alt.fortschreiben(s0, T0 + 4 * MIN, trocken, R)
  const katze = alt.laufend.find((e) => e.art === "tier_katze")
  const umsonst = katze.plan.vergeblich.map((v) => v.id)
  assert.ok(umsonst.length && umsonst.every((id) => alt.personal.find((p) => p.id === id).belegt_bis > T0 + 4 * MIN))
  alt.einsatzarten.b_muelltonne.naechster = T0 + 5 * MIN
  const neu = S.fortschreiben(alt, T0 + 4 * MIN, trocken, R)
  assert.equal(neu.gleichzeitig, 1)
  for (const id of umsonst) {
    const p = neu.personal.find((q) => q.id === id)
    if (p.belegt_bis > neu.bis) continue
    assert.ok(p.am_fw && p.am_fw.einsatz === katze.id, id)
  }
  // Wer bei der Katze ist, bleibt gebunden
  for (const x of katze.plan.personen) assert.equal(neu.personal.find((p) => p.id === x.id).belegt_bis, alt.personal.find((p) => p.id === x.id).belegt_bis)
  // Zweimal übernehmen ändert nichts; danach geht es normal weiter, der zweite Einsatz kommt aus der Bereitschaft
  assert.deepEqual(S.fortschreiben(neu, T0 + 4 * MIN, trocken, R), neu)
  const weiter = S.fortschreiben(neu, T0 + 3 * STD, trocken, R)
  const tonne = von(weiter, "b_muelltonne")
  assert.ok(tonne.plan.personen.some((x) => x.bereitschaft))
  assert.equal(tonne.alarm_spaeter_s, undefined)
})
