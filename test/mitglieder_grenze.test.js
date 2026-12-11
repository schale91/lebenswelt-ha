// Mitglieder-Grenze der Feuerwehr (Wunsch von Alex, 11.12.2026): node --test test/*.test.js
// Jede Gerätehaus-Stufe hat zwei Spinde je Sitzplatz der Fahrzeuge auf ihren Stellplätzen (Spielannahme; DIN 14092-1,
// DGUV Information 205-008). Ist die Feuerwehr voll, tritt niemand mehr ein; wer schon Mitglied ist, bleibt immer.
const test = require("node:test")
const assert = require("node:assert/strict")
const R = require("../lebenswelt/pb_hooks/einsatz/regelwerk.js")
const S = require("../lebenswelt/pb_hooks/einsatz/simulation.js")
const { vorspulen } = require("./reihe_hilfe.js")

const T0 = Date.UTC(2026, 11, 11, 9) // Freitag, 10 Uhr Ortszeit
const MIN = 60000
const I = S._intern
const L = R.FREISCHALTREIHE
const GH = R.GEBAEUDE.geraetehaus

/** Elbe Springs zum Start: drei Feuerwehrleute, Unterstand am Dorfplatz */
function start() {
  return S.neustart(S.neuerStand(R, T0, 1), T0, R).stand
}

/** n Einwohnerinnen und Einwohner ohne Dienst mit eigenem Haus (wie nach einer Einladung) */
function mitBuergern(s, n) {
  const vorlage = s.personal.find((p) => p.haus)
  for (let i = 0; i < n; i++) {
    s.zaehler += 1
    const p = JSON.parse(JSON.stringify(vorlage))
    p.id = "b" + s.zaehler
    p.name = "Probe " + s.zaehler
    p.org = "buerger"
    delete p.mitglied
    p.lehrgang_laeuft = null
    s.personal.push(p)
  }
  return s
}

/** n Feuerwehrleute mehr (als hätten sie schon immer dazugehört, z. B. ein alter Stand) */
function mitFeuerwehr(s, n) {
  mitBuergern(s, n)
  for (const p of s.personal.slice(-n)) p.org = "feuerwehr"
  return s
}

const eintreten = (s, p) => S.kaufe(s, { art: "mitgliedschaft", id: "feuerwehr", ziel: p.id }, s.bis || T0, R)
const buerger = (s) => s.personal.filter((p) => p.org === "buerger" && !(p.mitglied || []).length)

test("Regelwerk: Spinde je Stufe nach den Sitzplätzen auf den Stellplätzen, steigend, mit Quelle", () => {
  assert.deepEqual(GH.map((st) => st.mitglieder_max), [12, 18, 36, 72, 126])
  // Unterstand: ein Staffelfahrzeug (1/5); ab dem Gerätehaus je Stellplatz ein Gruppenfahrzeug (1/8)
  assert.equal(GH[0].mitglieder_max, (1 + 5) * R.MITGLIEDER_PLATZ.spinde_je_sitzplatz)
  for (const st of GH.slice(1)) assert.equal(st.mitglieder_max, st.stellplaetze * R.MITGLIEDER_PLATZ.sitzplaetze_je_stellplatz * R.MITGLIEDER_PLATZ.spinde_je_sitzplatz)
  assert.equal(R.MITGLIEDER_PLATZ.sitzplaetze_je_stellplatz, 1 + 8)
  assert.equal(R.MITGLIEDER_PLATZ.spinde_je_sitzplatz, 2)
  assert.equal(R.MITGLIEDER_PLATZ.spielannahme, true)
  assert.ok(R.QUELLEN[R.MITGLIEDER_PLATZ.quelle].url.startsWith("https://"))
  assert.ok(R.QUELLEN[R.MITGLIEDER_PLATZ.quelle_2024].url.startsWith("https://"))
  assert.ok(R.EINWOHNER.start_feuerwehr <= GH[0].mitglieder_max, "die Startkräfte passen in den Unterstand")
  // Wie die Einwohnerzahl gilt die Grenze nur in Elbe Springs, das alte Dorf bleibt unbegrenzt
  assert.equal(I.mitgliederPlatz(R, { welt: "dorf", gebaeude: { geraetehaus: 0 } }), null)
})

test("Grenze: Ist die Feuerwehr voll, tritt niemand mehr ein; nach dem Ausbau wieder", () => {
  let s = start()
  assert.equal(I.feuerwehrZahl(s), 3)
  assert.equal(I.mitgliederPlatz(R, s), 12)
  mitFeuerwehr(s, 9)
  mitBuergern(s, 2)
  assert.equal(I.feuerwehrZahl(s), 12)
  const p = buerger(s)[0]
  const r = eintreten(s, p)
  assert.match(r.fehler, /Die Feuerwehr ist voll: 12 Spinde/)
  assert.match(r.fehler, /Kleines Gerätehaus: Platz für 18 Mitglieder/)
  // Kleines Gerätehaus bauen: Während des Baus bleibt es voll, fertig gibt es sechs Plätze mehr
  s = S.kaufe(s, { art: "gebaeude", id: "geraetehaus" }, T0, R).stand
  assert.match(eintreten(s, p).fehler, /voll/)
  s = S.fortschreiben(s, s.baustellen.find((b) => b.ziel === "geraetehaus").ende + MIN, () => "trocken", R)
  assert.equal(s.gebaeude.geraetehaus, 1)
  assert.equal(I.mitgliederPlatz(R, s), 18)
  const k = eintreten(s, s.personal.find((x) => x.id === p.id))
  assert.ok(!k.fehler, k.fehler)
  assert.equal(I.feuerwehrZahl(k.stand), 13)
  // Andere Mitgliedschaften und Einwohner ohne Feuerwehr sind nicht begrenzt
  assert.equal(I.feuerwehrVoll(R, k.stand), null)
})

test("Grenze: Wohnhaus mit Feuerwehrmitglied geht nicht mehr, ohne Dienst schon; Häuser im Bau belegen einen Spind", () => {
  const s = start()
  s.level = 30
  vorspulen(R, s, 30)
  mitFeuerwehr(s, 9)
  const voll = S.kaufe(s, { art: "wohnhaus", bewohner: { org: "feuerwehr", beruf: "ohne", name: "Neu Person", anrede: "Frau" } }, T0, R)
  assert.match(voll.fehler || "", /voll/)
  const ohne = S.kaufe(s, { art: "wohnhaus", bewohner: { org: "buerger", beruf: "ohne", name: "Neu Person", anrede: "Frau" } }, T0, R)
  assert.ok(!ohne.fehler, ohne.fehler)
  // Elf Feuerwehrleute und ein Haus im Bau mit dem zwölften: voll
  const t = start()
  mitFeuerwehr(t, 8)
  t.baustellen.push({ art: "haus", ziel: "h999", bewohner: { org: "feuerwehr", beruf: "ohne" }, ende: T0 + 3600000 })
  assert.equal(I.feuerwehrZahl(t), 12)
  assert.ok(I.feuerwehrVoll(R, t))
})

test("Altstand über der Grenze: niemand fliegt raus, es kommt nur niemand dazu", () => {
  let s = start()
  mitFeuerwehr(s, 17) // 20 Feuerwehrleute im Unterstand (12 Spinde)
  mitBuergern(s, 1)
  const ids = s.personal.filter((p) => p.org === "feuerwehr").map((p) => p.id)
  assert.equal(ids.length, 20)
  s = S.fortschreiben(s, T0 + 3 * 24 * 3600000, () => "trocken", R)
  assert.deepEqual(s.personal.filter((p) => p.org === "feuerwehr").map((p) => p.id), ids, "alle bleiben")
  const r = eintreten(s, buerger(s)[0])
  // 21 brauchen Platz: erst die Grundausstattung (36) reicht
  assert.match(r.fehler, /12 Spinde/)
  assert.match(r.fehler, /Gerätehaus Grundausstattungsfeuerwehr: Platz für 36/)
  s.gebaeude.geraetehaus = 2
  assert.ok(!eintreten(s, buerger(s)[0]).fehler)
})

test("Reihe ohne Sackgasse: jeder Kräfte-Meilenstein der Feuerwehr passt in eine baubare Gerätehaus-Stufe", () => {
  for (const x of L.filter((y) => y.kraefte && y.org === "feuerwehr")) {
    const st = GH.findIndex((g) => g.mitglieder_max >= x.kraefte)
    assert.ok(st >= 0, x.id + ": keine Stufe mit genug Spinden")
    // Das Gerätehaus hängt an keinem Meilenstein, keiner Stufe der Reihe und keinem Viertel
    assert.ok(GH.slice(0, st + 1).every((g) => g.ab_level === undefined), x.id)
  }
  assert.ok(!R.ORGANISATIONEN.feuerwehr.ab_level)
  assert.ok(!Object.values(R.VIERTEL).some((v) => v.orte.indexOf(R.GEBAEUDE_ORT.geraetehaus) >= 0))
})

test("Reihe ohne Sackgasse: Durchlauf der ganzen Reihe, an jedem Feuerwehr-Meilenstein ist der Ausbau der nächste Schritt", () => {
  let s = start()
  s.muenzen = 1e9
  const ausgebaut = []
  for (const [i, x] of L.entries()) {
    s.reihe = i
    if (x.bau) s.gebaeude[x.bau] = Math.max(s.gebaeude[x.bau] || 0, x.stufe)
    if (x.viertel && (s.viertel || []).indexOf(x.viertel) < 0) s.viertel = (s.viertel || []).concat([x.viertel])
    if (!(x.kraefte && x.org === "feuerwehr")) continue
    // Wie in der App: Stand neu rechnen, dann zeigt der nächste Schritt, ob erst ausgebaut werden muss
    s = S.fortschreiben(s, s.bis + MIN, () => "trocken", R)
    s.reihe = i
    let n = s.naechster_schritt
    let schleife = 0
    while (I.feuerwehrZahl(s) < x.kraefte) {
      assert.ok(schleife++ < 100, x.id + ": hängt")
      mitBuergern(s, 1)
      const r = eintreten(s, buerger(s)[0])
      if (!r.fehler) {
        s = r.stand
        n = s.naechster_schritt
        continue
      }
      assert.match(r.fehler, /voll/, x.id)
      // Der nächste Schritt sagt, welche Stufe reicht; die lässt sich bauen
      assert.equal(n.id, x.id)
      assert.ok(n.erst_ausbauen, x.id + ": kein Hinweis auf den Ausbau")
      assert.ok(n.erst_ausbauen.platz >= x.kraefte)
      while ((s.gebaeude.geraetehaus || 0) < n.erst_ausbauen.stufe) {
        const k = S.kaufe(s, { art: "gebaeude", id: "geraetehaus" }, s.bis, R)
        assert.ok(!k.fehler, x.id + ": " + k.fehler)
        const b = k.stand.baustellen.find((y) => y.ziel === "geraetehaus")
        s = S.fortschreiben(k.stand, b.ende + MIN, () => "trocken", R)
        s.reihe = i
      }
      ausgebaut.push(x.id + "→" + s.gebaeude.geraetehaus)
    }
    assert.ok(I.schrittErledigt(s, x, R), x.id)
  }
  // 4, 6 und 9 passen in den Unterstand, 20 erst in die Grundausstattung (Kleines Gerätehaus: 18)
  assert.deepEqual(ausgebaut, ["kraefte:feuerwehr:20→2"])
})
