// Gerätewart (30.11.2026): belädt und entlädt die Fahrzeuge der Feuerwehr selbst: node --test test/*.test.js
const test = require("node:test")
const assert = require("node:assert/strict")
const R0 = require("../lebenswelt/pb_hooks/einsatz/regelwerk.js")
const R = R0
const S = require("../lebenswelt/pb_hooks/einsatz/simulation.js")
const { vorspulen } = require("./reihe_hilfe.js")

const MIN = 60000
const STD = 60 * MIN
const T0 = Date.UTC(2026, 10, 30, 18) // Montag, 19 Uhr Ortszeit
const trocken = () => "trocken"
const ARTEN = ["tier_katze", "b_muelltonne", "th_oelspur", "b_hecke"]
const GERAETE = { klappleiter: 1, tierhandschuhe: 1, transportbox: 1, pulverloescher: 1, oelbinder: 4, besen_schaufel: 1, leitkegel: 1, warnleuchte: 1, feuerpatsche: 2, kuebelspritze: 1 }

/**
 * Feuerwehr wie bei Alex: vier Feuerwehrleute (Truppmann 2, Fahrberechtigung), Handzugwagen, Geräte im Lager, mehrere
 * Einsatzarten. mitTsf: Gerätehaus Stufe 2 und ein TSF dazu. gw: die erste Person wird Gerätewart.
 */
function wehr({ gw = false, mitTsf = false, fahrzeuge = [], arten = ARTEN, geraete = GERAETE, stufe = 0, wagen = true, R: Rx = R } = {}) {
  let s = S.neuerStand(Rx, T0 - 2 * STD, 11)
  vorspulen(Rx, s, 4)
  const kaufe = (a) => {
    const r = S.kaufe(s, a, T0 - STD, Rx)
    if (r.fehler) throw new Error(JSON.stringify(a) + ": " + r.fehler)
    s = r.stand
    for (const b of s.baustellen.slice()) S._intern.fertigstellen(Rx, s, b, T0 - STD)
  }
  for (let i = 0; i < Math.max(stufe, mitTsf || fahrzeuge.length ? 2 : 0); i++) kaufe({ art: "gebaeude", id: "geraetehaus" })
  for (const bp of Rx.BAUPLAETZE.slice(0, 4)) kaufe({ art: "bauplatz", id: bp.id, bewohner: { org: "feuerwehr", beruf: "auswaerts" } })
  for (const p of s.personal) for (const l of ["tm2", "fahrberechtigung", "sprechfunk"]) p.lehrgaenge[l] = T0 - 30 * 24 * STD
  if (wagen) kaufe({ art: "fahrzeug", id: "handzugwagen" })
  if (mitTsf) kaufe({ art: "fahrzeug", id: "tsf" })
  for (const id of fahrzeuge) kaufe({ art: "fahrzeug", id })
  for (const id of arten) {
    if (s.freigeschaltet.indexOf(id) < 0) s.freigeschaltet.push(id)
    if (!s.einsatzarten[id]) kaufe({ art: "einsatzart", id })
  }
  for (const [id, n] of Object.entries(geraete)) kaufe({ art: "geraet", id, anzahl: n })
  if (gw) {
    const r = S.setzeJob(s, s.personal[0].id, { beruf: "dorf", arbeitgeber: "geraetewart" }, Rx)
    if (r.fehler) throw new Error(r.fehler)
    s = r.stand
  }
  for (const a of Object.values(s.einsatzarten)) a.naechster = T0 + 1e12
  s.training_naechster = T0 + 1e12
  s.bis = T0 - STD
  if (s.geraetewart) s.geraetewart.naechste = s.bis
  return s
}

const kopie = (x) => JSON.parse(JSON.stringify(x))
/** Einsatz an einem festen Ort (der erste der Art), damit Vergleiche zwischen Ständen nicht am Zufallsort hängen */
const alarm = (Rx, s, art, t = T0) => S._intern.erzeuge(Rx, kopie(s), art, t, trocken, null, S.orteVon(Rx, Rx.EINSATZARTEN[art])[0])

/** Die Simulation vor dem Gerätewart (Stand 0.46.9) aus git, für den Vergleich Bit für Bit. Ohne git: null. */
function alteSimulation() {
  try {
    const { execFileSync } = require("node:child_process")
    const fs = require("node:fs")
    const os = require("node:os")
    const path = require("node:path")
    const quelle = execFileSync("git", ["show", "55c9ce0:lebenswelt/pb_hooks/einsatz/simulation.js"], { cwd: __dirname, encoding: "utf8", stdio: ["ignore", "pipe", "ignore"] })
    const datei = path.join(fs.mkdtempSync(path.join(os.tmpdir(), "gw-")), "simulation_alt.js")
    fs.writeFileSync(datei, quelle)
    return require(datei)
  } catch {
    return null
  }
}

test("Job Gerätewart: nur für Mitglieder der Feuerwehr, Stellen nach der Stufe des Gerätehauses", () => {
  let s = wehr()
  const buerger = S.kaufe(s, { art: "bauplatz", id: R.BAUPLAETZE[5].id, bewohner: { org: "buerger", beruf: "ohne" } }, T0, R)
  assert.ok(!buerger.fehler, buerger.fehler)
  s = buerger.stand
  for (const x of s.baustellen.slice()) S._intern.fertigstellen(R, s, x, T0)
  const b = s.personal.find((p) => p.org === "buerger")
  assert.match(S.setzeJob(s, b.id, { beruf: "dorf", arbeitgeber: "geraetewart" }, R).fehler, /Feuerwehr/)
  assert.ok(S._intern.freieStellen(R, s, "geraetewart") === 1)
  s = S.setzeJob(s, s.personal[0].id, { beruf: "dorf", arbeitgeber: "geraetewart" }, R).stand
  assert.equal(S._intern.freieStellen(R, s, "geraetewart"), 0)
  assert.match(S.setzeJob(s, s.personal[1].id, { beruf: "dorf", arbeitgeber: "geraetewart" }, R).fehler, /keine Stelle/)
  // Stützpunktfeuerwehr: zwei Stellen, Schwerpunktfeuerwehr: drei
  s.gebaeude.geraetehaus = 3
  assert.equal(S._intern.freieStellen(R, s, "geraetewart"), 1)
  s.gebaeude.geraetehaus = 4
  assert.equal(S._intern.freieStellen(R, s, "geraetewart"), 2)
  // Einzug mit dem Job nur als Feuerwehr
  assert.match(S.kaufe(s, { art: "bauplatz", id: R.BAUPLAETZE[6].id, bewohner: { org: "buerger", beruf: "dorf", arbeitgeber: "geraetewart" } }, T0, R).fehler, /Feuerwehr/)
})

test("Ohne Gerätewart ändert sich nichts: Bit für Bit wie vor dem Gerätewart (auch mit Job ohne Feuerwehr)", (t) => {
  const Alt = alteSimulation()
  if (!Alt) return t.skip("git nicht da")
  // Gleichzeitige Einsätze (0.47.0) ändern die Disposition für alle; verglichen wird ohne sie (eigener Test in gleichzeitig.test.js)
  const R = Object.assign({}, R0, { GLEICHZEITIG: undefined })
  const staende = [wehr(), wehr({ mitTsf: true })]
  // Heinz aus der Geschichte: Bürger mit Job Gerätewart, aber nicht in der Feuerwehr: packt nicht
  const heinz = wehr({ mitTsf: true })
  heinz.personal.push(Object.assign(kopie(heinz.personal[3]), { id: "p_heinz", org: "buerger", beruf: "dorf", arbeitgeber: "geraetewart", figur: "heinz" }))
  staende.push(heinz)
  for (const s0 of staende) {
    for (const a of Object.values(s0.einsatzarten)) a.naechster = T0 + 7 * MIN
    // von Hand beladen wie bisher
    const h = S.einraeumen(s0, { fahrzeug: s0.fahrzeuge[0].id, geraet: "klappleiter", anzahl: 1, richtung: "ein" }, R).stand
    const alt = Alt.einraeumen(s0, { fahrzeug: s0.fahrzeuge[0].id, geraet: "klappleiter", anzahl: 1, richtung: "ein" }, R).stand
    assert.deepEqual(h, alt)
    const ende = T0 + 3 * 24 * STD
    const neu = S.fortschreiben(h, ende, trocken, R)
    assert.deepEqual(neu, Alt.fortschreiben(alt, ende, trocken, R))
    assert.equal(neu.geraetewart, undefined)
    assert.ok(neu.abgeschlossen.length > 3, String(neu.abgeschlossen.length))
  }
})

test("Gerätewart packt auf die Sollbeladung, mit Zeitaufwand, und wird dabei schneller", () => {
  const s0 = wehr({ gw: true, mitTsf: true })
  const tsf = s0.fahrzeuge.find((f) => f.typ === "tsf")
  assert.deepEqual(s0.geraetewart, { arbeit: [], naechste: s0.bis })
  // Eine Minute später packt er noch: Arbeit läuft, das TSF ist unverändert und bleibt einsatzbereit
  const s1 = S.fortschreiben(s0, s0.bis + MIN, trocken, R)
  assert.equal(s1.geraetewart.arbeit.length, 1)
  const a = s1.geraetewart.arbeit[0]
  assert.equal(a.fahrzeug, tsf.id)
  assert.ok(a.bis - a.ab >= 2 * MIN, "Packen dauert: " + (a.bis - a.ab) / 1000 + " s")
  assert.deepEqual(s1.fahrzeuge.find((f) => f.id === tsf.id).beladung, tsf.beladung)
  assert.ok(!(s1.fahrzeuge.find((f) => f.id === tsf.id).belegt_bis > s1.bis))
  // Danach: Löscher, Leiter, Ölbinder liegen auf dem TSF, im Lager nur, was keine Einsatzart braucht
  const s2 = S.fortschreiben(s1, a.bis + MIN, trocken, R)
  const neu = s2.fahrzeuge.find((f) => f.id === tsf.id).beladung
  for (const id of ["pulverloescher", "klappleiter", "oelbinder", "besen_schaufel"]) assert.ok(neu[id] > 0, id)
  assert.equal(s2.geraetewart.arbeit.length, 0)
  assert.equal(s2.personal[0].packen, 1)
  assert.ok(S._intern.gwWertung(R, s2, s2.bis, s2.fahrzeuge, Object.fromEntries(s2.fahrzeuge.map((f) => [f.id, f.beladung])), S._intern.gwArten(R, s2)) > S._intern.gwWertung(R, s0, s0.bis, s0.fahrzeuge, Object.fromEntries(s0.fahrzeuge.map((f) => [f.id, f.beladung])), S._intern.gwArten(R, s0)))
  // Nichts mehr zu tun: kein Umpacken hin und her
  const s3 = S.fortschreiben(s2, s2.bis + 2 * 24 * STD, trocken, R)
  assert.equal(s3.personal[0].packen, 1)
  // Erfahrung und Lehrgänge machen schneller, mit abnehmendem Ertrag
  const p = kopie(s2.personal[0])
  const zeit = (n, lehrgaenge) => S._intern.packSekunden(R, Object.assign(kopie(p), { packen: n, lehrgaenge: Object.assign({}, p.lehrgaenge, lehrgaenge) }), T0, 4, false)
  assert.ok(zeit(0) > zeit(30) && zeit(30) > zeit(300))
  assert.ok(zeit(0) - zeit(30) > zeit(30) - zeit(60))
  assert.ok(zeit(300) >= Math.round((R.GERAETEWART.grund_s + 4 * R.GERAETEWART.je_slot_s) * R.GERAETEWART.erfahrung_min))
  assert.ok(zeit(0, { geraetewart: T0 - STD }) < zeit(0))
  assert.ok(zeit(0, { geraetewart: T0 - STD, geraetewart_fb: T0 - STD }) < zeit(0, { geraetewart: T0 - STD }))
})

test("Alarm: Liegt das Nötige schon auf dem Fahrzeug, rückt es ohne Umpacken aus, und nie später als ohne Gerätewart", () => {
  const ohne = S.fortschreiben(wehr({ mitTsf: true }), T0, trocken, R)
  const mit = S.fortschreiben(wehr({ gw: true, mitTsf: true }), T0, trocken, R)
  assert.equal(mit.geraetewart.arbeit.length, 0)
  for (const art of ARTEN) {
    const a = alarm(R, ohne, art)
    const b = alarm(R, mit, art)
    assert.ok(b.plan, art + ": " + b.grund)
    assert.ok(!b.plan.faktoren.some((f) => f.grund === "umpacken"), art)
    // Nie spürbar später (die Leitstelle wählt bei weniger als einer Minute Unterschied das mit weniger Fahrzeugen)
    if (a.plan) assert.ok(b.plan.arbeit_ende <= a.plan.arbeit_ende + MIN, art + ": " + (b.plan.arbeit_ende - a.plan.arbeit_ende) / 1000 + " s später")
  }
  // Mülltonnenbrand: Mit dem Löscher auf dem TSF fährt das TSF, statt dass ein Trupp mit dem Löscher läuft
  const b = alarm(R, mit, "b_muelltonne")
  assert.equal(b.plan.zu_fuss, false)
  assert.ok(b.plan.arbeit_ende < alarm(R, ohne, "b_muelltonne").plan.arbeit_ende - 5 * MIN)
})

test("Alarm vor dem Packen: Der Gerätewart packt um, die Abfahrt verzögert sich, Faktor „umpacken“ im Protokoll", () => {
  // Langsames Packen, damit der Verzug sicher länger ist als das Sammeln der Mannschaft
  const R2 = Object.assign({}, R, { GERAETEWART: Object.assign({}, R.GERAETEWART, { alarm_grund_s: 200 }) })
  const s = wehr({ gw: true, mitTsf: true, R: R2 })
  s.bis = T0
  const e = alarm(R2, s, "b_muelltonne")
  assert.ok(e.plan, e.grund)
  const u = e.plan.umgepackt
  assert.ok(u && u.zuege.some((z) => z.geraet === "pulverloescher" && z.von === "lager"), JSON.stringify(e.plan.umgepackt))
  const f = e.plan.faktoren.find((x) => x.grund === "umpacken")
  assert.ok(f && f.sekunden === u.verzug_s && f.sekunden > 0, JSON.stringify(e.plan.faktoren))
  assert.match(f.text, /Gerätewart packt um: .*Pulverlöscher/)
  // Ausgeführt: Der Löscher ist auf dem Fahrzeug, nicht mehr im Lager; der Gerätewart hat Erfahrung gesammelt
  const x = kopie(s)
  const e2 = S._intern.erzeuge(R2, x, "b_muelltonne", T0, trocken, null)
  const nach = x.fahrzeuge.find((q) => q.id === u.zuege[0].nach)
  assert.ok(nach.beladung.pulverloescher >= 1)
  assert.equal(x.lager.feuerwehr.pulverloescher || 0, 0)
  assert.equal(x.personal[0].packen, 1)
  assert.equal(e2.plan.umgepackt.erledigt, true)
  // Ohne Gerätewart gäbe es das nicht
  const ohne = alarm(R2, wehr({ mitTsf: true, R: R2 }), "b_muelltonne")
  assert.ok(!ohne.plan.umgepackt)
})

test("Mehr Fahrzeuge: Mit einem zweiten Fahrzeug steht die Beladung fertig, kein Verzug durch Umpacken, früher fertig", () => {
  const geraete = { tauchpumpe: 1, wassersauger: 1, stromerzeuger: 1, c_schlauch_15: 2, oelbinder: 4, besen_schaufel: 1, leitkegel: 1, warnleuchte: 1, pulverloescher: 1, schaumloescher: 1 }
  const arten = ["b_muelltonne", "th_oelspur", "th_wasser_keller"]
  // Packen beim Alarm dauert hier lange (ungeübt, viel Gerät): Umpacken kostet sicher Zeit
  const R2 = Object.assign({}, R, { GERAETEWART: Object.assign({}, R.GERAETEWART, { alarm_grund_s: 240 }) })
  const eins = S.fortschreiben(wehr({ gw: true, fahrzeuge: ["mtw"], arten, geraete, stufe: 3, wagen: false, R: R2 }), T0, trocken, R2)
  const zwei = S.fortschreiben(wehr({ gw: true, fahrzeuge: ["mtw", "pkw_kdo"], arten, geraete, stufe: 3, wagen: false, R: R2 }), T0, trocken, R2)
  let besser = 0
  for (const art of arten) {
    const a = alarm(R2, eins, art)
    const b = alarm(R2, zwei, art)
    assert.ok(a.plan && b.plan, art)
    assert.ok(b.plan.arbeit_ende <= a.plan.arbeit_ende, art)
    if (b.plan.arbeit_ende < a.plan.arbeit_ende) besser++
    // Umpacken darf er höchstens, solange die Mannschaft sich ohnehin noch sammelt (ohne Verzug)
    assert.ok(!(b.plan.umgepackt && b.plan.umgepackt.verzug_s > 0), art + " mit zwei Fahrzeugen verzögert: " + JSON.stringify(b.plan.umgepackt))
  }
  assert.ok(besser >= 1)
  assert.ok(arten.some((art) => {
    const p = alarm(R2, eins, art).plan
    return p.umgepackt || p.faktoren.some((f) => f.grund === "geraete")
  }), "mit einem Fahrzeug fehlt irgendwo etwas")
})

test("Festgehaltene Fahrzeuge fasst der Gerätewart nicht an, auch nicht beim Alarm; von Hand beladen hält fest", () => {
  let s = wehr({ gw: true, mitTsf: true })
  const tsf = s.fahrzeuge.find((f) => f.typ === "tsf")
  s = S.einraeumen(s, { fahrzeug: tsf.id, automatisch: false }, R).stand
  assert.equal(s.fahrzeuge.find((f) => f.id === tsf.id).automatisch, false)
  const vorher = kopie(s.fahrzeuge.find((f) => f.id === tsf.id).beladung)
  const n = S.fortschreiben(s, T0 + 6 * STD, trocken, R)
  assert.deepEqual(n.fahrzeuge.find((f) => f.id === tsf.id).beladung, vorher)
  const e = alarm(R, n, "b_muelltonne")
  assert.ok(!(e.plan.umgepackt && e.plan.umgepackt.zuege.some((z) => z.nach === tsf.id || z.von === tsf.id)))
  // wieder freigeben: dann packt er
  const frei = S.einraeumen(n, { fahrzeug: tsf.id, automatisch: true }, R).stand
  assert.equal(frei.fahrzeuge.find((f) => f.id === tsf.id).automatisch, undefined)
  const m = S.fortschreiben(frei, frei.bis + STD, trocken, R)
  assert.ok(m.fahrzeuge.find((f) => f.id === tsf.id).beladung.pulverloescher >= 1)
  // Von Hand beladen, während es einen Gerätewart gibt: hält das Fahrzeug fest
  const h = S.einraeumen(m, { fahrzeug: tsf.id, geraet: "pulverloescher", anzahl: 1, richtung: "aus" }, R).stand
  assert.equal(h.fahrzeuge.find((f) => f.id === tsf.id).automatisch, false)
})

test("Fortschreiben in Teilen ergibt dasselbe wie am Stück, mit Gerätewart, Einsätzen und Pflege", () => {
  const s = wehr({ gw: true, mitTsf: true, geraete: Object.assign({ c_schlauch_15: 4, b_schlauch: 2 }, GERAETE) })
  for (const a of Object.values(s.einsatzarten)) a.naechster = T0 + 3 * MIN
  const ende = T0 + 4 * 24 * STD
  const ganz = S.fortschreiben(s, ende, trocken, R)
  let teile = s
  for (let t = T0 + 4 * MIN; t < ende; t += 2 * STD + 17 * MIN) teile = S.fortschreiben(teile, t, trocken, R)
  teile = S.fortschreiben(teile, ende, trocken, R)
  assert.deepEqual(teile, ganz)
  assert.ok(ganz.abgeschlossen.length > 3)
  assert.ok(ganz.personal[0].packen >= 1)
})

test("Migration: alter Stand mit Gerätewart, aber ohne neue Felder, wird ohne Verlust übernommen (idempotent)", () => {
  const s = wehr({ gw: true, mitTsf: true })
  delete s.geraetewart
  for (const p of s.personal) delete p.packen
  const a = S.fortschreiben(s, s.bis, trocken, R)
  assert.deepEqual(a.geraetewart, { arbeit: [], naechste: s.bis })
  assert.deepEqual(S.fortschreiben(a, a.bis, trocken, R), a)
  assert.equal(a.personal.length, s.personal.length)
  assert.deepEqual(a.fahrzeuge, s.fahrzeuge)
  // Gerätewart verlässt den Job: Die Arbeit endet, nichts geht verloren
  const b = S.fortschreiben(a, a.bis + MIN, trocken, R)
  const c = S.setzeJob(b, b.personal[0].id, { beruf: "ohne" }, R).stand
  const d = S.fortschreiben(c, c.bis + STD, trocken, R)
  assert.deepEqual(d.geraetewart, { arbeit: [], naechste: null })
  const summe = (x) => {
    const n = Object.assign({}, x.lager.feuerwehr)
    for (const f of x.fahrzeuge) for (const [id, k] of Object.entries(f.beladung)) n[id] = (n[id] || 0) + k
    return n
  }
  assert.deepEqual(summe(d), summe(s))
})

test("Lehrgänge Gerätewart: buchbar ab Truppmann 2, Schlauchwart verkürzt die Schlauchpflege nur für den Gerätewart", () => {
  for (const id of ["geraetewart", "geraetewart_fb", "atemschutzgeraetewart", "schlauchwart"]) {
    assert.equal(R.LEHRGAENGE[id].org, "feuerwehr")
    assert.ok(R.LEHRGAENGE[id].gw, id)
    assert.ok(R.LEHRGAENGE[id].preis > 0 && R.LEHRGAENGE[id].dauer_h > 0)
  }
  let s = wehr({ gw: true, mitTsf: true })
  const r = S.kaufe(s, { art: "lehrgang", id: "geraetewart", ziel: s.personal[0].id }, T0, R)
  assert.ok(!r.fehler, r.fehler)
  assert.match(S.kaufe(s, { art: "lehrgang", id: "geraetewart_fb", ziel: s.personal[0].id }, T0, R).fehler, /Voraussetzung/)
  // Im Lehrgang packt er nicht
  const im = S.fortschreiben(r.stand, r.stand.bis + 2 * STD, trocken, R)
  assert.ok(!im.personal[0].packen)
  // Schlauchwart: Pflegezeit nach einem Brand
  const pflegeH = (mitLehrgang) => {
    const x = S.fortschreiben(wehr({ gw: true, mitTsf: true }), T0, trocken, R)
    if (mitLehrgang) x.personal[0].lehrgaenge.schlauchwart = T0 - STD
    const e = S._intern.erzeuge(R, x, "b_hecke", T0, trocken, null)
    x.bis = e.ende
    const vor = x.pflege.length
    const ende = S.fortschreiben(x, e.plan.zurueck + MIN, trocken, R)
    const neu = ende.pflege.filter((q) => R.GERAETE[q.geraet].kategorie === "schlauch")
    assert.ok(neu.length > 0 || vor > 0, "Schläuche in der Pflege")
    return (Math.max.apply(null, neu.map((q) => q.bis)) - e.plan.zurueck) / STD
  }
  const ohne = pflegeH(false)
  const mit = pflegeH(true)
  assert.ok(Math.abs(mit - ohne * R.LEHRGAENGE.schlauchwart.gw.schlauchpflege_faktor) < 0.01, ohne + " → " + mit)
})

test("Stand wie bei Alex (Handzugwagen, TSF, vier Kräfte): eine Woche mit Gerätewart so gut wie sorgfältige Handarbeit, nur bequemer", () => {
  const ohneGw = Object.assign({}, R, { GERAETEWART: undefined })
  const woche = (Rx, s0) => {
    for (const a of Object.values(s0.einsatzarten)) a.naechster = T0 + 5 * MIN
    const s = S.fortschreiben(s0, T0 + 7 * 24 * STD, trocken, Rx)
    const fw = s.abgeschlossen.filter((e) => R.EINSATZARTEN[e.art].org === "feuerwehr")
    return { schnitt: fw.reduce((n, e) => n + e.bewertung.sterne, 0) / fw.length, s }
  }
  // Gerätewart packt selbst
  const mit = woche(R, wehr({ gw: true, mitTsf: true }))
  // Gleiche Person im Job, aber ohne Packen (Regelwerk ohne GERAETEWART): einmal wie gekauft (alles im Lager) ...
  const roh = woche(ohneGw, wehr({ gw: true, mitTsf: true }))
  // ... und sorgfältig von Hand genau so beladen, wie der Gerätewart es tut
  const hand = wehr({ gw: true, mitTsf: true })
  const gepackt = S.fortschreiben(wehr({ gw: true, mitTsf: true }), T0, trocken, R)
  hand.lager = kopie(gepackt.lager)
  hand.fahrzeuge.forEach((f, i) => (f.beladung = kopie(gepackt.fahrzeuge[i].beladung)))
  delete hand.geraetewart
  const sorgfaeltig = woche(ohneGw, hand)
  assert.ok(mit.schnitt > roh.schnitt + 0.1, mit.schnitt + " gegen " + roh.schnitt)
  assert.ok(Math.abs(mit.schnitt - sorgfaeltig.schnitt) <= 0.05, mit.schnitt + " gegen " + sorgfaeltig.schnitt)
  assert.ok(mit.s.personal[0].packen >= 1)
})
