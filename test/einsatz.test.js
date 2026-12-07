// Tests der Simulation: node --test test/*.test.js
const test = require("node:test")
const assert = require("node:assert/strict")
const R = require("../lebenswelt/pb_hooks/einsatz/regelwerk.js")
const S = require("../lebenswelt/pb_hooks/einsatz/simulation.js")
const { vorspulen, mitPolizei } = require("./reihe_hilfe.js")

const T0 = Date.UTC(2026, 9, 13, 8) // Dienstag, 10 Uhr Ortszeit
const MIN = 60000
const trocken = () => "trocken"

/** Kaufen; Bauten sind in diesen Tests sofort fertig (eigene Tests prüfen die Bauzeit). */
function kaufe(s, auftrag, t = T0, sofort = true) {
  const r = S.kaufe(s, auftrag, t, R)
  assert.ok(!r.fehler, r.fehler)
  if (sofort) for (const b of r.stand.baustellen.slice()) S._intern.fertigstellen(R, r.stand, b, t)
  return r.stand
}

/** Katze am Baum beim Feuerwehrhaus auslösen und bis zum Ende fortschreiben; keine anderen Meldungen. */
function katze(s, t = T0 + MIN) {
  for (const a of Object.values(s.einsatzarten)) a.naechster = t + 1e12
  const x = JSON.parse(JSON.stringify(s))
  const e = S._intern.erzeuge(R, x, "tier_katze", t, trocken, null, "baum_feuerwehr")
  const fertig = S.fortschreiben(x, t + 2 * 60 * MIN, trocken, R)
  return { e: fertig.abgeschlossen.find((a) => a.id === e.id), stand: fertig }
}

test("Einstieg 1 und 2: Katze ist gekauft, ohne Feuerwehr wartet der Einsatz lange und verfällt erst nach einem Tag", () => {
  const s = S.neuerStand(R, T0, 1)
  assert.ok(s.einsatzarten.tier_katze)
  const nach = S.fortschreiben(s, T0 + 12 * 60 * MIN, trocken, R)
  // Es wartet immer nur eine Katze, keine zweite kommt dazu
  assert.equal(nach.abgeschlossen.length, 0)
  assert.equal(nach.laufend.filter((e) => e.wartet).length, 1)
  const spaeter = S.fortschreiben(nach, T0 + 30 * 60 * MIN, trocken, R)
  assert.ok(spaeter.abgeschlossen.length >= 1)
  for (const e of spaeter.abgeschlossen) {
    assert.equal(e.status, "verfallen")
    assert.equal(e.grund, "Keine Einsatzkraft verfügbar.")
    assert.equal(e.bewertung.sterne, 0)
    assert.equal(e.ende - e.meldung, R.VERFALL.frist_min * MIN)
  }
})

test("Einstieg 3 und 4: eine Einsatzkraft ohne Leiter, der Einsatz wartet mit Grund", () => {
  let s = S.neuerStand(R, T0, 2)
  s = kaufe(s, { art: "bauplatz", id: "bp01" })
  assert.equal(s.personal.length, 1)
  const { e, stand } = katze(s)
  assert.ok(!e, "noch nicht abgeschlossen")
  const w = stand.laufend.find((x) => x.art === "tier_katze")
  assert.ok(w.wartet)
  assert.match(w.grund, /leiter/i)
  // Wird die Leiter Stunden später gekauft, rückt die Feuerwehr noch aus, mit wenig Sternen
  const k = S.kaufe(stand, { art: "geraet", id: "klappleiter" }, stand.bis, R).stand
  const fertig = S.fortschreiben(k, stand.bis + 60 * MIN, trocken, R)
  const z = fertig.abgeschlossen.find((x) => x.id === w.id)
  assert.equal(z.status, "abgeschlossen", z.grund)
  assert.equal(z.bewertung.sterne, 1)
})

test("Einstieg 5: mit Klappleiter klappt die Rettung, aber höchstens 3 Sterne (Leiter nicht gesichert)", () => {
  let s = S.neuerStand(R, T0, 3)
  s = kaufe(s, { art: "bauplatz", id: "bp01" })
  s = kaufe(s, { art: "geraet", id: "klappleiter" })
  const { e } = katze(s)
  assert.equal(e.status, "abgeschlossen", e.grund)
  assert.ok(e.bewertung.sterne <= 3, "Sterne " + e.bewertung.sterne)
  assert.ok(e.bewertung.sterne >= 1)
  assert.ok(e.bewertung.abzuege.some((a) => a.grund === "leiter_sicherung"))
  assert.ok(e.plan.zu_fuss)
})

test("Einstieg 6: drei Häuser, Fahrrad, Handzugwagen, Handschuhe, Box und gute Stiefel ergeben 5 Sterne und schalten den Mülltonnenbrand frei", () => {
  let s = S.neuerStand(R, T0, 4)
  s = kaufe(s, { art: "bauplatz", id: "bp01" })
  s = kaufe(s, { art: "bauplatz", id: "bp02" })
  s = kaufe(s, { art: "bauplatz", id: "bp03" })
  s = kaufe(s, { art: "haus_ausbau", ziel: s.haeuser[1].id, id: "fahrrad" })
  s = kaufe(s, { art: "haus_ausbau", ziel: s.haeuser[2].id, id: "fahrrad" })
  s = kaufe(s, { art: "fahrzeug", id: "handzugwagen" })
  s = kaufe(s, { art: "geraet", id: "klappleiter" })
  s = kaufe(s, { art: "geraet", id: "tierhandschuhe" })
  s = kaufe(s, { art: "geraet", id: "transportbox" })
  for (const p of s.personal) {
    s = kaufe(s, { art: "psa", ziel: p.id, id: "stiefel", stufe: 1 })
    s = kaufe(s, { art: "psa", ziel: p.id, id: "stiefel", stufe: 2 })
    s = kaufe(s, { art: "psa", ziel: p.id, id: "helm", stufe: 1 })
  }
  // Pflicht der Freischaltreihe vor dem nächsten Schritt: eine Kraft an der Dienststelle
  s = mitPolizei(S, R, s, 1, T0)
  const { e, stand } = katze(s)
  assert.equal(e.status, "abgeschlossen", e.grund)
  assert.equal(e.bewertung.sterne, 5, JSON.stringify(e.bewertung.abzuege))
  // Freigeschaltet wird erst bei der Tagesabrechnung um Mitternacht
  assert.ok(!stand.freigeschaltet.includes("b_muelltonne"), "nicht sofort")
  const nachts = S.fortschreiben(stand, S._intern.tagesende(e.tag) + MIN, trocken, R)
  assert.ok(nachts.freigeschaltet.includes("b_muelltonne"))
  assert.ok(!nachts.einsatzarten.b_muelltonne, "freigeschaltet heißt noch nicht gekauft")
  const d = nachts.tage[e.tag]
  assert.ok(d.abgerechnet && d.durchschnitt >= 4.5 && d.xp > 0, JSON.stringify(d))
  assert.equal(d.fuenf, d.anzahl, "jeder Einsatz des Tages hatte 5 Sterne")
})

test("Der Baum am Markt ist zu Fuß vom Feuerwehrhaus nicht in 5 Minuten zu schaffen: zu spät, aber nicht verfallen", () => {
  let s = S.neuerStand(R, T0, 5)
  s = kaufe(s, { art: "bauplatz", id: "bp01" })
  s = kaufe(s, { art: "geraet", id: "klappleiter" })
  for (const a of Object.values(s.einsatzarten)) a.naechster = T0 + 1e12
  const e = S._intern.erzeuge(R, s, "tier_katze", T0 + MIN, trocken, null, "baum_markt")
  assert.equal(e.status, "alarmiert")
  assert.ok(e.plan.eintreffen - e.meldung > R.EINSATZARTEN.tier_katze.ablauf_min * MIN)
  const fertig = S.fortschreiben(s, T0 + 2 * 60 * MIN, trocken, R)
  const z = fertig.abgeschlossen.find((x) => x.id === e.id)
  assert.ok(z.bewertung.abzuege.some((a) => a.grund === "einsatzende"))
  assert.ok(z.bewertung.sterne <= 3)
})

test("Preise: Faktor 0,05, Mindestpreis 10 Münzen", () => {
  const s = S.neuerStand(R, T0, 6)
  assert.equal(S.kaufe(s, { art: "bauplatz", id: "bp01" }, T0, R).preis, 90) // 1800 · 0,05
  assert.equal(S.kaufe(s, { art: "geraet", id: "klappleiter" }, T0, R).preis, 10) // 120 · 0,05 = 6 → 10
  // Einsatzarten kosten seit dem 16.11.2026 nichts: freigeschaltet heißt kostenlos übernehmen
  const k = S.kaufe(s, { art: "einsatzart", id: "p_ruhestoerung" }, T0, R)
  assert.equal(k.preis, 0)
  assert.ok(k.stand.einsatzarten.p_ruhestoerung, "übernommen")
  assert.ok(S.kaufe(s, { art: "einsatzart", id: "b_hecke" }, T0, R).fehler, "nicht freigeschaltet")
  // Ohne den Schalter gilt wieder der alte Preis (Mindestpreis 10)
  assert.equal(S.kaufe(s, { art: "einsatzart", id: "p_ruhestoerung" }, T0, { ...R, EINSATZARTEN_KOSTENLOS: false }).preis, 10)
})

/** Ein ausgebauter Stand für Dauer- und Lasttests. */
function ausgebaut(saat) {
  let s = S.neuerStand(R, T0, saat)
  for (const bp of ["bp01", "bp02", "bp03", "bp04", "bp05", "bp06", "bp07", "bp08"]) s = kaufe(s, { art: "bauplatz", id: bp })
  s = kaufe(s, { art: "gebaeude", id: "geraetehaus" })
  s = kaufe(s, { art: "gebaeude", id: "geraetehaus" })
  s = kaufe(s, { art: "gebaeude", id: "dienststelle" })
  for (let i = 0; i < 3; i++) s = kaufe(s, { art: "personal", id: "polizei" })
  const fw = s.personal.filter((p) => p.org === "feuerwehr")
  for (const p of fw.slice(0, 3)) p.lehrgaenge.fahrberechtigung = T0
  vorspulen(R, s, Math.max(s.stufe || 0, R.FAHRZEUGE.tsf_w.ab_level, R.FAHRZEUGE.fustw.ab_level))
  s = kaufe(s, { art: "fahrzeug", id: "handzugwagen" })
  s = kaufe(s, { art: "fahrzeug", id: "tsf_w" })
  s = kaufe(s, { art: "fahrzeug", id: "fustw" })
  for (const id of ["klappleiter", "tierhandschuhe", "transportbox", "pulverloescher", "schaumloescher", "oelbinder", "oelbinder", "besen_schaufel"]) s = kaufe(s, { art: "geraet", id })
  // Freischalten und kaufen wie im Spiel
  s.freigeschaltet.push("b_muelltonne", "b_hecke", "th_oelspur", "p_falschparker", "p_verkehrsregelung")
  for (const id of ["b_muelltonne", "b_hecke", "th_oelspur", "p_ruhestoerung", "p_falschparker"]) s = kaufe(s, { art: "einsatzart", id })
  return s
}

test("Keine Person und kein Fahrzeug ist in zwei Einsätzen zugleich", () => {
  const s = S.fortschreiben(ausgebaut(7), T0 + 30 * 24 * 60 * MIN, trocken, R)
  const alle = s.abgeschlossen.concat(s.laufend).filter((e) => e.plan)
  assert.ok(alle.length > 100, "genug Einsätze: " + alle.length)
  const belegung = new Map()
  for (const e of alle) {
    const von = e.plan.alarm
    const bis = e.plan.einsatzbereit || e.plan.zurueck
    for (const r of e.plan.personen.map((p) => p.id).concat(e.plan.fahrzeuge)) {
      for (const [a, b, id] of belegung.get(r) || []) assert.ok(bis <= a || von >= b, `${r} doppelt in ${id} und ${e.id}`)
      belegung.set(r, (belegung.get(r) || []).concat([[von, bis, e.id]]))
    }
  }
})

test("Fortschreiben in Teilen ergibt dasselbe wie am Stück", () => {
  const start = ausgebaut(8)
  const t2 = T0 + 5 * 24 * 60 * MIN
  const ganz = S.fortschreiben(start, t2, trocken, R)
  let teile = start
  for (const t of [T0 + 7 * MIN, T0 + 3 * 60 * MIN, T0 + 26 * 60 * MIN, T0 + 3 * 24 * 60 * MIN, t2]) teile = S.fortschreiben(teile, t, trocken, R)
  assert.deepEqual(teile, ganz)
})

test("30 Tage ohne Öffnen der App rechnen in unter einer Sekunde", () => {
  const start = ausgebaut(9)
  const t = Date.now()
  const s = S.fortschreiben(start, T0 + 30 * 24 * 60 * MIN, trocken, R)
  const ms = Date.now() - t
  assert.ok(ms < 1000, ms + " ms")
  assert.ok(s.abgeschlossen.some((e) => e.status === "abgeschlossen"))
})

test("Folgeeinsatz: Ölspur bringt die Polizei zur Verkehrsregelung", () => {
  let s = ausgebaut(10)
  for (const a of Object.values(s.einsatzarten)) a.naechster = T0 + 1e12
  const e = S._intern.erzeuge(R, s, "th_oelspur", T0 + MIN, trocken, null, "hauptstrasse_west")
  s = S.fortschreiben(s, T0 + 3 * 60 * MIN, trocken, R)
  const folge = s.abgeschlossen.find((x) => x.folge_von === e.id)
  assert.ok(folge, "Folgeeinsatz angelegt")
  assert.equal(folge.art, "p_verkehrsregelung")
})

test("Ortszeit: Sommer- und Winterzeit", () => {
  assert.equal(S.ortszeit(Date.UTC(2026, 6, 1, 20)).stunde, 22)
  assert.equal(S.ortszeit(Date.UTC(2026, 11, 1, 20)).stunde, 21)
})

test("Kaufbuch: unbekannte Ausgaben werden beim Hochladen nachgezogen, bekannte nicht doppelt", () => {
  const KB = require("../lebenswelt/pb_hooks/einsatz/kaufbuch.js")
  const gekauft = KB.buche({ state: { muenzen: 100 }, version: 3 }, 30, 1000, "geraet:klappleiter")
  assert.equal(gekauft.daten.state.muenzen, 70)
  const ausgaben = [gekauft.ausgabe]
  // Zweites Gerät mit altem Stand (kennt den Kauf nicht, hat inzwischen 5 Münzen verdient)
  const alt = KB.abgleich({ state: { muenzen: 105 }, version: 3 }, ausgaben)
  assert.equal(alt.nachgezogen, 30)
  assert.equal(alt.daten.state.muenzen, 75)
  assert.equal(alt.daten.state.einsatzAusgabenBekannt, 1000)
  // Derselbe Stand noch einmal: nichts mehr abzuziehen
  assert.equal(KB.abgleich(alt.daten, ausgaben).nachgezogen, 0)
  // Gerät, das den Kauf schon kannte
  assert.equal(KB.abgleich(gekauft.daten, ausgaben).nachgezogen, 0)
  assert.ok(KB.buche({ state: { muenzen: 5 } }, 10, 2000, "x").fehler)
})

test("Wetter aus Home Assistant", () => {
  // dienst.js braucht PocketBase; die Zuordnung ist dort, hier nur die Werte gegen das Regelwerk
  const zustaende = ["trocken", "nass", "schnee", "glaette", "sturm", "hitze"]
  for (const z of zustaende) assert.ok(R.WETTER[z])
})

test("Ohne Rückmeldung kommen alle, mit Rückmeldung nur die Gebrauchten", () => {
  let s = S.neuerStand(R, T0, 11)
  for (const bp of ["bp01", "bp02", "bp03", "bp04"]) s = kaufe(s, { art: "bauplatz", id: bp })
  s = kaufe(s, { art: "geraet", id: "klappleiter" })
  for (const a of Object.values(s.einsatzarten)) a.naechster = T0 + 1e12
  const ohne = S._intern.erzeuge(R, JSON.parse(JSON.stringify(s)), "tier_katze", T0 + MIN, trocken, null, "baum_feuerwehr")
  assert.ok(ohne.plan.vergeblich.length >= 1, "Unnötig Alarmierte gebunden")
  for (const h of s.haeuser) s = kaufe(s, { art: "alarmierung", ziel: h.id, id: "fme_rueck" })
  const mit = S._intern.erzeuge(R, s, "tier_katze", T0 + MIN, trocken, null, "baum_feuerwehr")
  assert.equal(mit.plan.vergeblich.length, 0)
})

/** Drei Kräfte nah am Feuerwehrhaus mit Fahrrad, Leiter, Handschuhen und Box; Ausrüstung je nach Aufruf. */
function katzenWache(saat, psa) {
  let s = S.neuerStand(R, T0, saat)
  for (const bp of ["bp01", "bp02", "bp03"]) s = kaufe(s, { art: "bauplatz", id: bp })
  for (const h of s.haeuser) s = kaufe(s, { art: "haus_ausbau", ziel: h.id, id: "fahrrad" })
  for (const g of ["klappleiter", "tierhandschuhe", "transportbox"]) s = kaufe(s, { art: "geraet", id: g })
  for (const p of s.personal) for (const [teil, bis] of Object.entries(psa)) for (let st = 1; st <= bis; st++) s = kaufe(s, { art: "psa", ziel: p.id, id: teil, stufe: st })
  return s
}

test("Ausrüstung: mit Gummistiefeln dauert der Einsatz länger als mit Lederstiefeln", () => {
  const gummi = katze(katzenWache(20, {})).e
  const leder = katze(katzenWache(20, { stiefel: 2 })).e
  assert.ok(gummi.plan.arbeit_ende > leder.plan.arbeit_ende, "Gummistiefel müssen bremsen")
  assert.ok(gummi.bewertung.sterne <= leder.bewertung.sterne)
  assert.ok(gummi.plan.faktoren.some((f) => f.grund === "zu_fuss"))
})

test("Ausrüstung: gute Stiefel verkürzen das Umziehen", () => {
  const s = katzenWache(21, {})
  const p = s.personal[0]
  const ohne = S._intern.feuerwehrBereit(R, s, p, T0, "trocken")
  const mit = S._intern.feuerwehrBereit(R, s, Object.assign({}, p, { psa: { stiefel: 2 } }), T0, "trocken")
  assert.equal(ohne - mit, 15000)
})

test("Dunkelheit bremst, Helmlampen bei allen heben das auf", () => {
  const nacht = Date.UTC(2026, 9, 13, 20) // 22 Uhr Ortszeit
  assert.ok(S._intern.dunkel(R, nacht))
  assert.ok(!S._intern.dunkel(R, T0))
  const ohne = katze(katzenWache(22, { stiefel: 2 }), nacht).e
  const lampe = katze(katzenWache(22, { stiefel: 2, helm: 3 }), nacht).e
  assert.ok(ohne.plan.faktoren.some((f) => f.grund === "dunkel"))
  assert.ok(!lampe.plan.faktoren.some((f) => f.grund === "dunkel"))
  assert.ok(ohne.plan.arbeit_ende - ohne.plan.eintreffen > lampe.plan.arbeit_ende - lampe.plan.eintreffen)
})

test("Ohne Verteiler wird mit nur einem Strahlrohr gelöscht", () => {
  const brand = (mitVerteiler) => {
    let s = S.neuerStand(R, T0, 23)
    for (const bp of ["bp01", "bp02", "bp03", "bp04"]) s = kaufe(s, { art: "bauplatz", id: bp })
    for (const p of s.personal) p.lehrgaenge.fahrberechtigung = T0 - 1
    vorspulen(R, s, R.FAHRZEUGE.tsf_w.ab_level)
    s = kaufe(s, { art: "fahrzeug", id: "tsf_w" })
    if (!mitVerteiler) s = S.einraeumen(s, { fahrzeug: s.fahrzeuge[0].id, geraet: "verteiler", richtung: "aus" }, R).stand
    s.freigeschaltet.push("b_hecke")
    s = kaufe(s, { art: "einsatzart", id: "b_hecke" })
    for (const a of Object.values(s.einsatzarten)) a.naechster = T0 + 1e12
    const e = S._intern.erzeuge(R, s, "b_hecke", T0 + MIN, trocken, null, "hecke_nachbar")
    assert.equal(e.status, "alarmiert", e.grund)
    return e.plan
  }
  const mit = brand(true)
  const ohne = brand(false)
  assert.ok(ohne.arbeit_ende - ohne.eintreffen > mit.arbeit_ende - mit.eintreffen, "ohne Verteiler muss es länger dauern")
  assert.ok(ohne.faktoren.some((f) => /Verteiler/.test(f.text)), JSON.stringify(ohne.faktoren))
  assert.ok(mit.faktoren.some((f) => f.grund === "loeschen" && f.faktor < 1), "zwei Rohre löschen schneller")
})

test("Bauen: ein Haus braucht Bauzeit, erst danach zieht die Einsatzkraft ein", () => {
  let s = S.neuerStand(R, T0, 30)
  s = kaufe(s, { art: "bauplatz", id: "bp01" }, T0, false)
  assert.equal(s.personal.length, 0)
  assert.equal(s.baustellen.length, 1)
  const b = s.baustellen[0]
  assert.equal(b.ende - b.start, R.BAU.haus_h * 3600000)
  assert.equal(S._intern.bauPhase(R, b, b.start + 1).id, "erdarbeiten")
  assert.equal(S._intern.bauPhase(R, b, b.ende - 1).id, "abnahme")
  for (const a of Object.values(s.einsatzarten)) a.naechster = T0 + 1e12
  const fertig = S.fortschreiben(s, b.ende + 1000, trocken, R)
  assert.equal(fertig.baustellen.length, 0)
  assert.equal(fertig.personal.length, 1)
  assert.equal(fertig.bauchronik[0].name, "Haus auf BP01")
})

test("Bauen: die Baufirma hat zwei Kolonnen, der dritte Auftrag wartet", () => {
  let s = S.neuerStand(R, T0, 31)
  for (const bp of ["bp01", "bp02", "bp03"]) s = kaufe(s, { art: "bauplatz", id: bp }, T0, false)
  const [a, b, c] = s.baustellen
  assert.equal(a.start, T0)
  assert.equal(b.start, T0)
  assert.equal(c.start, a.ende)
})

test("Bauen: schlechtes Wetter verlängert die Bauzeit, nach dem Ende einmal nachgerechnet", () => {
  let s = S.neuerStand(R, T0, 32)
  s = kaufe(s, { art: "bauplatz", id: "bp01" }, T0, false)
  for (const a of Object.values(s.einsatzarten)) a.naechster = T0 + 1e12
  const ende = s.baustellen[0].ende
  const sturm = S.fortschreiben(s, ende + 1000, () => "sturm", R)
  assert.equal(sturm.baustellen.length, 1, "bei Sturm noch nicht fertig")
  assert.equal(sturm.baustellen[0].verzug_ms, ende - T0)
  const spaeter = S.fortschreiben(sturm, 2 * ende - T0 + 1000, () => "sturm", R)
  assert.equal(spaeter.baustellen.length, 0)
})

test("Bauen: Umbau am Gerätehaus bremst das Ausrücken (Behelfsbetrieb), nicht mehr bei der Abnahme", () => {
  let s = katzenWache(33, { stiefel: 2 })
  const ohne = katze(s).e
  s = kaufe(s, { art: "gebaeude", id: "geraetehaus" }, T0, false)
  const b = s.baustellen[0]
  assert.ok(S._intern.behelfAktiv(R, s, "geraetehaus", T0 + 1))
  assert.ok(!S._intern.behelfAktiv(R, s, "geraetehaus", b.ende - 1), "Abnahme zählt nicht")
  const mit = katze(s).e
  assert.ok(mit.plan.eintreffen - mit.meldung > ohne.plan.eintreffen - ohne.meldung)
  assert.ok(mit.plan.faktoren.some((f) => f.grund === "behelf"))
  assert.match(S.kaufe(s, { art: "gebaeude", id: "geraetehaus" }, T0 + 1, R).fehler || "", /schon gebaut/)
})

test("Bauen: eine laute Baustelle an der Strecke kostet Zeit", () => {
  let s = katzenWache(34, { stiefel: 2 })
  s = kaufe(s, { art: "bauplatz", id: "bp07" }, T0, false)
  const b = s.baustellen[0]
  const amWeg = S._intern.baustellenAmWeg(R, s, [R.ORTE.feuerwehrhaus, R.ORTE.baum_feuerwehr, b.ort], T0 + 1)
  assert.ok(amWeg.length >= 1)
})

test("Bauen: Baustellen-Einsätze entstehen nur, solange gebaut wird", () => {
  let s = S.neuerStand(R, T0, 35)
  for (const bp of ["bp01", "bp02", "bp03"]) s = kaufe(s, { art: "bauplatz", id: bp })
  s = kaufe(s, { art: "gebaeude", id: "geraetehaus" }, T0, false)
  assert.ok(s.einsatzarten.th_baustelle, "mit der Baustelle aktiv")
  for (const [id, a] of Object.entries(s.einsatzarten)) if (id !== "th_baustelle") a.naechster = T0 + 1e12
  const b = s.baustellen[0]
  const nachher = S.fortschreiben(s, b.ende + 10 * 24 * 3600000, trocken, R)
  const unfaelle = nachher.abgeschlossen.filter((e) => e.art === "th_baustelle")
  for (const e of unfaelle) {
    assert.ok(e.meldung >= b.start && e.meldung < b.ende + (nachher.bauchronik[0].verzug_ms || 0), "nur während des Baus")
    assert.equal(e.ort, "baustelle:" + b.id)
  }
})

test("Tagesbilanz: Durchschnitt aller Einsätze des Tages, verfallene zählen mit 0 Sternen", () => {
  const s = S.neuerStand(R, T0, 31)
  for (const a of Object.values(s.einsatzarten)) a.naechster = T0 + 1e12
  const tag = S._intern.tagVon(T0)
  s.tage = { [tag]: { anzahl: 3, sterne: 4 + 3 + 0, erfolgreich: 2, fuenf: 0, arten: ["tier_katze"], abgerechnet: false } }
  const nachts = S.fortschreiben(s, S._intern.tagesende(tag) + MIN, trocken, R)
  const d = nachts.tage[tag]
  assert.equal(d.durchschnitt, 2.3)
  assert.ok(!nachts.freigeschaltet.includes("b_muelltonne"), "nicht jeder Einsatz hatte 5 Sterne")
  assert.ok(d.xp > 0 && d.xp <= 150)
})

test("Tagesende liegt um Mitternacht Ortszeit, auch an der Zeitumstellung", () => {
  assert.equal(new Date(S._intern.tagesende("2026-10-14")).toISOString(), "2026-10-14T22:00:00.000Z")
  assert.equal(new Date(S._intern.tagesende("2026-12-01")).toISOString(), "2026-12-01T23:00:00.000Z")
  assert.equal(new Date(S._intern.tagesende("2026-10-24")).toISOString(), "2026-10-24T22:00:00.000Z")
  assert.equal(new Date(S._intern.tagesende("2026-10-25")).toISOString(), "2026-10-25T23:00:00.000Z")
  assert.equal(S._intern.tagVon(Date.parse("2026-10-14T22:30:00Z")), "2026-10-15")
})

test("Einsatz sofort: nur gekaufte Arten, sonst eine zufällige gekaufte", () => {
  const s = S.neuerStand(R, T0, 32)
  assert.ok(S.sofort(s, "b_hecke", T0 + MIN, trocken, R).fehler)
  const r = S.sofort(s, null, T0 + MIN, trocken, R)
  assert.ok(!r.fehler, r.fehler)
  assert.equal(r.einsatz.art, "tier_katze")
  assert.ok(r.einsatz.sofort)
  assert.ok(r.stand.laufend.some((e) => e.id === r.einsatz.id))
})

test("Schutzzonen: dort nur harmlose Einsätze, dramatische weichen auf andere Orte aus", () => {
  const h = R.ORTE.hecke_werkstatt
  const RZ = Object.assign({}, R, { SCHUTZZONEN: [{ x: h.x, z: h.z, r: 5 }] })
  const s = S.neuerStand(RZ, T0, 7)
  for (let i = 0; i < 40; i++) {
    const e = S._intern.erzeuge(RZ, s, "b_hecke", T0 + i * MIN, trocken, null)
    assert.notEqual(e.ort, "hecke_werkstatt")
  }
  assert.equal(S._intern.ortErlaubt(RZ, s, R.EINSATZARTEN.b_hecke, "hecke_werkstatt"), false)
  assert.equal(S._intern.ortErlaubt(RZ, s, R.EINSATZARTEN.tier_katze, "hecke_werkstatt"), true)
  // ohne Zonen (öffentliches Regelwerk) ist alles erlaubt
  assert.equal(S._intern.ortErlaubt(R, s, R.EINSATZARTEN.b_hecke, "hecke_werkstatt"), true)
})

test("Ohne Kräfte wartet ein Einsatz und wird alarmiert, sobald jemand da ist; sonst verfällt er nach der Frist", () => {
  // Mit längerer Frist, damit die erste Kraft zu Fuß rechtzeitig ankommt
  const RL = JSON.parse(JSON.stringify(R))
  RL.EINSATZARTEN.tier_katze.ablauf_min = 60
  let s = S.neuerStand(RL, T0, 41)
  for (const a of Object.values(s.einsatzarten)) a.naechster = T0 + 1e12
  const r = S.sofort(s, "tier_katze", T0 + MIN, trocken, RL)
  const e = r.einsatz
  assert.equal(e.status, "gemeldet")
  assert.ok(e.wartet)
  // Nach einer Minute: Kraft und Leiter sind da (schnell gekauft)
  let k = S.kaufe(r.stand, { art: "bauplatz", id: "bp01" }, T0 + 2 * MIN, RL).stand
  for (const b of k.baustellen.slice()) S._intern.fertigstellen(RL, k, b, T0 + 2 * MIN)
  s = S.kaufe(k, { art: "geraet", id: "klappleiter" }, T0 + 2 * MIN, RL).stand
  const weiter = S.fortschreiben(s, T0 + 4 * MIN, trocken, RL)
  const jetzt = weiter.laufend.find((x) => x.id === e.id) || weiter.abgeschlossen.find((x) => x.id === e.id)
  assert.ok(!jetzt.wartet)
  assert.notEqual(jetzt.status, "verfallen")
  // Ohne Kauf: verfällt nach der langen Frist mit Grund
  const ohne = S.fortschreiben(r.stand, T0 + MIN + R.VERFALL.frist_min * MIN, trocken, RL)
  const v = ohne.abgeschlossen.find((x) => x.id === e.id)
  assert.equal(v.status, "verfallen")
  assert.equal(v.grund, "Keine Einsatzkraft verfügbar.")
})

test("Löschwasser: schnellste Quelle aus Hydrant oder Elbe, Tank überbrückt den Aufbau", () => {
  const W = S._intern.wasserversorgung
  const s = S.neuerStand(R, T0, 51)
  const ort = { x: -40, z: -2 } // 10 Einheiten = 30 m vom Hydranten h1
  const schlauch = { b_schlauch: 4, c_schlauch_15: 6 } // 170 m
  // Hydrant mit Standrohr, ohne Tank: Aufbau voll als Verzug
  const h = W(R, s, ort, { ...schlauch, standrohr: 1 }, 200)
  assert.equal(h.quelle, "hydrant")
  assert.equal(h.meter, 30)
  assert.equal(h.sekunden, Math.round(R.ZEITEN.wasser_hydrant_s + 30 / R.ZEITEN.leitung_m_s))
  // Mit 1000 l im Tank (5 min bei 200 l/min) kein Verzug
  assert.equal(W(R, s, ort, { ...schlauch, standrohr: 1, fahrzeug_tank_l: 1000 }, 200).sekunden, 0)
  // Ohne Standrohr, aber mit Pumpe und Saugausrüstung: Elbe (z -50) in 48 x 3 = 144 m
  const e = W(R, s, ort, { ...schlauch, pfpn_1000: 1, a_saugschlauch: 4, saugkorb: 1 }, 200)
  assert.equal(e.quelle, "gewaesser")
  assert.equal(e.meter, 144)
  // Ein Saugschlauch reicht nicht
  assert.equal(W(R, s, ort, { ...schlauch, pfpn_1000: 1, a_saugschlauch: 1, saugkorb: 1 }, 200).quelle, "keine")
  // Schläuche zu kurz für den Hydranten: nur Tank
  const t = W(R, s, ort, { c_schlauch_15: 1, standrohr: 1, fahrzeug_tank_l: 750 }, 200)
  assert.equal(t.quelle, "tank")
  assert.equal(t.faktor, R.ZEITEN.nur_tankwasser)
})

test("Löschwasser: gekaufte Hydranten stehen an den Hydrantenplätzen", () => {
  let s = S.neuerStand(R, T0, 52)
  assert.equal(S._intern.hydrantenVon(R, s).length, 3)
  s = kaufe(s, { art: "ausbau", id: "hydrant_a" })
  const h = S._intern.hydrantenVon(R, s)
  assert.equal(h.length, 4)
  assert.deepEqual(h[3], R.HYDRANT_PLAETZE[0])
  // Ohne Platz auf der Karte lässt sich kein Hydrant kaufen
  const RO = Object.assign({}, R, { HYDRANT_PLAETZE: [] })
  const r = S.kaufe(S.neuerStand(RO, T0, 53), { art: "ausbau", id: "hydrant_b" }, T0, RO)
  assert.match(r.fehler, /Platz/)
})

/** Stand mit einem Tag voller erfolgreicher Katzeneinsätze; `fuenf` davon mit 5 Sternen */
function tagMit(anzahl, fuenf, extra) {
  // Mit einer Polizeikraft (Pflicht der Reihe vor dem ersten freigeschalteten Schritt)
  const s = mitPolizei(S, R, S.neuerStand(R, T0, 31), 1, T0)
  for (const a of Object.values(s.einsatzarten)) a.naechster = T0 + 1e12
  const tag = S._intern.tagVon(T0)
  s.tage = { [tag]: Object.assign({ anzahl, sterne: fuenf * 5 + (anzahl - fuenf) * 4, erfolgreich: anzahl, fuenf, arten: ["tier_katze"], abgerechnet: false }, extra) }
  return { nachts: S.fortschreiben(s, S._intern.tagesende(tag) + MIN, trocken, R), tag }
}

test("Freischaltung (Regel 3): Tagesdurchschnitt ab 4,9 schaltet genau die nächste Einsatzart frei", () => {
  const alle = tagMit(6, 6)
  assert.deepEqual(alle.nachts.tage[alle.tag].freigeschaltet, ["b_muelltonne"], "genau eine, die günstigste in der Reihe")
  assert.ok(alle.nachts.freigeschaltet.includes("b_muelltonne"))
  // 9 von 10 mit 5 Sternen, einer mit 4: Schnitt 4,9 reicht
  const knapp = tagMit(10, 9)
  assert.equal(knapp.nachts.tage[knapp.tag].durchschnitt, 4.9)
  assert.deepEqual(knapp.nachts.tage[knapp.tag].freigeschaltet, ["b_muelltonne"])
  // 5 von 6: Schnitt 4,8 reicht nicht
  const zuWenig = tagMit(6, 5)
  assert.equal(zuWenig.nachts.tage[zuWenig.tag].durchschnitt, 4.8)
  assert.deepEqual(zuWenig.nachts.tage[zuWenig.tag].freigeschaltet, [])
  // Ein verfallener Einsatz (0 Sterne) drückt den Schnitt
  const verfallen = tagMit(4, 3, { sterne: 15, erfolgreich: 3 })
  assert.ok(!verfallen.nachts.freigeschaltet.includes("b_muelltonne"))
  // Ein Tag ohne Einsatz schaltet nichts frei
  const leer = tagMit(0, 0)
  assert.deepEqual(leer.nachts.tage[leer.tag].freigeschaltet, [])
})

test("Freischaltung (Regel 3): eine gemeinsame Reihe über Feuerwehr und Polizei, ohne Level und ohne bestimmten Einsatz am Tag", () => {
  // Der Tag enthielt nur Katzeneinsätze; freigeschaltet wird trotzdem auch ein Polizeieinsatz, sobald er dran ist
  // Mit zwei Polizeikräften an der Polizeistation sind die beiden Polizei-Meilensteine am Anfang erledigt
  let s = mitPolizei(S, R, S.neuerStand(R, T0, 31), 2, T0)
  vorspulen(R, s, 0)
  const reihe = []
  // Danach sind die nächsten elf Schritte Einsätze (dann kommt der Wertstoffhof als Meilenstein)
  for (let i = 0; i < 11; i++) {
    for (const a of Object.values(s.einsatzarten)) a.naechster = T0 + 1e13
    const tag = S._intern.tagVon(s.bis + 1)
    const erwartet = S._intern.freischaltKandidaten(R, s)[0]
    if (i > 0) assert.equal(s.naechste_freischaltung, erwartet, "der Stand nennt, was als Nächstes kommt")
    s.tage = s.tage || {}
    s.tage[tag] = { anzahl: 2, sterne: 10, erfolgreich: 2, fuenf: 2, arten: ["tier_katze"], abgerechnet: false }
    // Erst laufen, dann weiter (07.12.2026): Die zuletzt freigeschaltete Art gilt als gelaufen
    if (s.neueste_freigabe) s.neueste_freigabe.gelaufen = true
    s = S.fortschreiben(s, S._intern.tagesende(tag) + MIN, trocken, R)
    assert.deepEqual(s.tage[tag].freigeschaltet, [erwartet], "Tag " + (i + 1))
    reihe.push(erwartet)
  }
  const orgs = new Set(reihe.map((id) => R.EINSATZARTEN[id].org))
  assert.ok(orgs.has("feuerwehr") && orgs.has("polizei"), reihe.join(", "))
  // Die Reihe folgt der festen FREISCHALTREIHE, und jeder Vorgänger war schon freigeschaltet
  assert.deepEqual(reihe, R.FREISCHALTREIHE.slice(3, 15).filter((x) => x.art).map((x) => x.art))
  for (let i = 1; i < reihe.length; i++) {
    const vor = R.EINSATZARTEN[reihe[i]].freischaltung.nach
    assert.ok(vor === "tier_katze" || vor === "p_ruhestoerung" || reihe.indexOf(vor) < i, reihe[i] + " nach " + vor)
  }
  // Einsatzarten mit alter Level-Angabe (b_brandserie ab 8) kommen auf Level 0 genauso dran
  assert.equal(s.level, 0)
  assert.ok(reihe.includes("b_brandserie"))
  // Jetzt steht der Wertstoffhof als Meilenstein an: kein Einsatz für den nächsten Tag, der Stand sagt, was zu bauen ist
  assert.deepEqual(S._intern.freischaltKandidaten(R, s), [])
  assert.equal(s.naechste_freischaltung, null)
  assert.deepEqual([s.naechster_schritt.typ, s.naechster_schritt.gebaeude, s.naechster_schritt.stufe, s.naechster_schritt.danach], ["bau", "deponie", 1, "b_wertstoffhof"])
})

test("Freischaltung: Elbe Springs folgt derselben Reihe, Gebäude-Voraussetzungen stehen als Meilenstein davor", () => {
  const elbe = S.neustart(S.neuerStand(R, T0, 31), T0, R)
  let s = S.fortschreiben(elbe.stand, T0 + MIN, trocken, R)
  assert.equal(s.reihe, 1, "Katze ist da, als Nächstes eine Kraft an der Dienststelle")
  assert.equal(s.naechster_schritt.typ, "kraefte")
  assert.deepEqual([s.naechster_schritt.org, s.naechster_schritt.kraefte, s.naechster_schritt.danach], ["polizei", 1, "b_muelltonne"])
  s = mitPolizei(S, R, s, 1, T0 + MIN)
  assert.equal(s.reihe, 3, "Ruhestörung gibt es von Anfang an")
  assert.equal(s.naechste_freischaltung, "b_muelltonne")
  // Mit der Reihe am Deponiebrand: ohne Deponie Stufe 4 ist der Meilenstein davor offen, nichts wird übersprungen
  s.reihe = R.FREISCHALTREIHE.findIndex((x) => x.id === "bau:deponie:4")
  s = S.fortschreiben(s, T0 + 2 * MIN, trocken, R)
  assert.equal(s.naechster_schritt.gebaeude, "deponie")
  assert.deepEqual(S._intern.freischaltKandidaten(R, s), [])
  for (const x of R.FREISCHALTREIHE.filter((y) => y.art && R.EINSATZARTEN[y.art].braucht_gebaeude)) {
    for (const [g, st] of Object.entries(R.EINSATZARTEN[x.art].braucht_gebaeude)) {
      const m = R.FREISCHALTREIHE.findIndex((y) => y.bau === g && y.stufe >= st)
      assert.ok(m >= 0 && m < x.nr - 1, x.art + " braucht " + g + " " + st)
    }
  }
})

test("Umstellung von der ersten Regel: damals freigeschaltete, nicht gekaufte Arten müssen neu verdient werden", () => {
  const s = S.neuerStand(R, T0, 31)
  delete s.freischaltregel
  const tag = S._intern.tagVon(T0 - 86400000)
  s.freigeschaltet.push("b_muelltonne", "b_hecke")
  s.tage = { [tag]: { anzahl: 26, sterne: 101, erfolgreich: 26, arten: ["tier_katze"], abgerechnet: true, freigeschaltet: ["b_muelltonne"] } }
  s.einsatzarten.b_hecke = { anzahl: 0, erfolgreich: 0, naechster: T0 + 1e12 }
  const n = S.fortschreiben(s, T0 + MIN, trocken, R)
  assert.ok(!n.freigeschaltet.includes("b_muelltonne"), "nicht gekauft: wieder gesperrt")
  assert.ok(n.freigeschaltet.includes("b_hecke"), "schon gekauft: bleibt")
  assert.ok(n.freigeschaltet.includes("tier_katze"), "Startarten bleiben")
  assert.deepEqual(n.tage[tag].freigeschaltet, [])
  assert.equal(n.freischaltregel, 3)
  // Nur einmal: was danach nach der neuen Regel freigeschaltet wird, bleibt
  n.freigeschaltet.push("b_muelltonne")
  assert.ok(S.fortschreiben(n, T0 + 2 * MIN, trocken, R).freigeschaltet.includes("b_muelltonne"))
})

test("Umstellung von Regel 2 auf Regel 3: Was freigeschaltet ist, bleibt", () => {
  const s = S.neuerStand(R, T0, 31)
  s.freischaltregel = 2
  s.freigeschaltet.push("b_muelltonne")
  const n = S.fortschreiben(s, T0 + MIN, trocken, R)
  assert.ok(n.freigeschaltet.includes("b_muelltonne"))
  assert.equal(n.freischaltregel, 3)
})

test("Aufzug-Einsatz: nach der Türöffnung, im Rathaus oder in der Arztpraxis, Notbefreiung mit Dreikantschlüssel", () => {
  const a = R.EINSATZARTEN.th_aufzug
  assert.equal(a.freischaltung.nach, "th_tuer")
  assert.equal(a.stichwort, "TH Aufzug")
  for (const o of a.orte) assert.ok(R.ORTE[o], o)
  assert.ok(R.GERAETE.aufzugschluessel)
  assert.deepEqual(a.mindestens.geraete[0].map((g) => Object.keys(g)[0]), ["aufzugschluessel", "tueroeffnung"])
  assert.equal(R.FAHRZEUGE.gw_l.norm, "DIN 14555-21")
})

test("Einsatzarten kostenlos: früher Bezahltes kommt einmal zurück (seit dem Neustart, nur aktive Arten)", () => {
  const s = S.kaufe(S.neuerStand(R, T0, 6), { art: "einsatzart", id: "p_ruhestoerung" }, T0, R).stand
  delete s.einsatzarten_erstattet
  s.neustart = { zeit: T0 - 1000 }
  s.ausgaben = [
    { zeit: T0 - 5000, betrag: 10, text: "einsatzart:p_ruhestoerung" }, // vor dem Neustart, schon erstattet
    { zeit: T0 - 500, betrag: 10, text: "einsatzart:p_ruhestoerung" },
    { zeit: T0 - 400, betrag: 13, text: "einsatzart:gibt_es_nicht_mehr" },
    { zeit: T0 - 300, betrag: 50, text: "geraet:klappleiter" },
  ]
  const a = S.fortschreiben(s, T0 + MIN, trocken, R)
  assert.deepEqual(a.einsatzarten_erstattet, { zeit: T0 + 1, betrag: 10 })
  const gut = a.ausgaben.filter((x) => x.text === "erstattung:einsatzarten")
  assert.equal(gut.length, 1)
  assert.equal(gut[0].betrag, -10)
  // Nur einmal, auch beim nächsten Fortschreiben
  const b = S.fortschreiben(a, T0 + 2 * MIN, trocken, R)
  assert.equal(b.ausgaben.filter((x) => x.text === "erstattung:einsatzarten").length, 1)
  // Das Kaufbuch schreibt die Münzen beim nächsten Speichern gut
  const kb = require("../lebenswelt/pb_hooks/einsatz/kaufbuch.js")
  const ab = kb.abgleich({ state: { muenzen: 5, einsatzAusgabenBekannt: T0 } }, b.ausgaben)
  assert.equal(ab.daten.state.muenzen, 15)
  // Ohne den Schalter nichts
  const c = S.fortschreiben(s, T0 + MIN, trocken, { ...R, EINSATZARTEN_KOSTENLOS: false })
  assert.equal(c.einsatzarten_erstattet, undefined)
})
