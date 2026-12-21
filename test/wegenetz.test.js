// Wegenetz mit Trassen (0.61.0): Dijkstra je Anfrage statt Floyd-Warshall, gerichtete Kanten (einweg), Kanten ohne
// Fußgänger (fuss: false), Raster für die Projektion. node --test test/*.test.js
const test = require("node:test")
const assert = require("node:assert/strict")
const R = require("../lebenswelt/pb_hooks/einsatz/regelwerk.js")
const S = require("../lebenswelt/pb_hooks/einsatz/simulation.js")
const { mitKarte } = require("../lebenswelt/pb_hooks/einsatz/karte.js")
const KARTE = require("./daten/elbe_karte.json")
const I = S._intern

/** Alle kürzesten Längen wie bis 0.59 (Floyd-Warshall, ungerichtet) als Vergleich */
function floyd(strassen) {
  const idx = {}
  strassen.knoten.forEach((n, i) => (idx[n.id] = i))
  const n = strassen.knoten.length
  const d = Array.from({ length: n }, (_, i) => Array.from({ length: n }, (_, j) => (i === j ? 0 : Infinity)))
  for (const e of strassen.kanten) {
    const a = idx[e.von]
    const b = idx[e.nach]
    d[a][b] = Math.min(d[a][b], e.laenge)
    d[b][a] = Math.min(d[b][a], e.laenge)
  }
  for (let m = 0; m < n; m++) for (let i = 0; i < n; i++) for (let j = 0; j < n; j++) if (d[i][m] + d[m][j] < d[i][j]) d[i][j] = d[i][m] + d[m][j]
  return d
}

/** Karte mit eigenem Straßennetz über der echten Karte von Elbe Springs */
const mit = (strassen) => mitKarte(R, Object.assign({}, KARTE.voll, { strassen }))

/**
 * Ring aus zwei Straßen von A (0, 0) nach B (10, 0): oben gerade über (5, 0), unten als Umweg über (5, 6). Die obere
 * Straße ist von A nach B eine Einbahnstraße.
 */
function ring(extra = {}) {
  const knoten = [
    { id: "a", x: 0, z: 0 },
    { id: "m", x: 5, z: 0 },
    { id: "b", x: 10, z: 0 },
    { id: "u1", x: 0, z: 6 },
    { id: "u2", x: 10, z: 6 },
  ]
  const kanten = [
    Object.assign({ von: "a", nach: "m", laenge: 5, einweg: true }, extra),
    Object.assign({ von: "m", nach: "b", laenge: 5, einweg: true }, extra),
    { von: "a", nach: "u1", laenge: 6 },
    { von: "u1", nach: "u2", laenge: 10 },
    { von: "u2", nach: "b", laenge: 6 },
  ]
  return { quelle: "Test", breite: 2, knoten, kanten }
}

test("Dijkstra rechnet dieselben Längen wie Floyd-Warshall auf allen Karten von Elbe Springs", () => {
  for (const [stufe, k] of Object.entries(KARTE)) {
    const E = mitKarte(R, k)
    const N = I.netz(E)
    const d = floyd(k.strassen)
    for (let i = 0; i < N.knoten.length; i += 3) {
      for (let j = 0; j < N.knoten.length; j++) {
        const p = N.knoten[i]
        const q = N.knoten[j]
        assert.ok(Math.abs(I.linienLaenge(I.strassenroute(E, p, q)) - d[i][j]) < 1e-9, `${stufe} ${p.id} -> ${q.id}`)
      }
    }
    // Das Netz bleibt dasselbe Objekt (Zeilen und Wege gemerkt), solange die Karte gleich ist
    assert.equal(N, I.netz(E))
  }
})

test("Ohne einweg und fuss ist das Netz zu Fuß dasselbe wie mit dem Auto (ältere App: alles wie bisher)", () => {
  const E = mitKarte(R, KARTE.voll)
  assert.equal(I.netz(E, "fuss"), I.netz(E))
  const p = E.ORTE.feuerwehrhaus
  const q = E.ORTE.elternhaus
  assert.deepEqual(I.gehroute(E, p, q), I.strassenroute(E, p, q))
})

test("Einbahnstraße: hin gerade, zurück außen herum; zu Fuß in beide Richtungen", () => {
  const E = mit(ring())
  const A = { x: 0, z: 0 }
  const B = { x: 10, z: 0 }
  assert.equal(S.strassenweg(E, A, B), 10)
  assert.equal(S.strassenweg(E, B, A), 22)
  assert.deepEqual(I.strassenroute(E, B, A).map((p) => [p.x, p.z]), [[10, 0], [10, 6], [0, 6], [0, 0]])
  // Mitten auf der Einbahnkante: nach vorn direkt, nach hinten nur über den Ring
  assert.equal(S.strassenweg(E, { x: 2, z: 0 }, { x: 4, z: 0 }), 2)
  assert.equal(S.strassenweg(E, { x: 4, z: 0 }, { x: 2, z: 0 }), 1 + 5 + 6 + 10 + 6 + 2)
  // Zu Fuß gilt die Einbahn nicht (Gehweg auf beiden Seiten)
  assert.notEqual(I.netz(E, "fuss"), I.netz(E))
  assert.equal(I.linienLaenge(I.gehroute(E, B, A)), 10)
})

test("Kante ohne Fußgänger (Autobahn): Autos fahren darüber, zu Fuß geht es außen herum", () => {
  const E = mit(ring({ einweg: false, fuss: false }))
  const A = { x: 0, z: 0 }
  const B = { x: 10, z: 0 }
  assert.equal(S.strassenweg(E, A, B), 10)
  assert.equal(S.strassenweg(E, B, A), 10)
  assert.equal(I.linienLaenge(I.gehroute(E, A, B)), 22)
  // fussroute nimmt sie ebenso (Abkürzung über Hof nur am Anfang und Ende, hier zu weit)
  const fern = mitKarte(R, Object.assign({}, KARTE.voll, { strassen: ring({ einweg: false, fuss: false }) }))
  const lang = I.linienLaenge(I.fussroute(fern, { x: -20, z: 0 }, { x: 30, z: 0 }))
  assert.ok(lang >= 20 + 22 + 20 - 1e-9, `zu Fuß ${lang}`)
})

test("Ohne Weg in Fahrtrichtung (Sackgasse hinter einer Einbahnkante) notfalls wie zu Fuß", () => {
  const strassen = {
    quelle: "Test",
    breite: 2,
    knoten: [
      { id: "a", x: 0, z: 0 },
      { id: "b", x: 4, z: 0 },
    ],
    kanten: [{ von: "a", nach: "b", laenge: 4, einweg: true }],
  }
  const E = mit(strassen)
  assert.equal(S.strassenweg(E, { x: 4, z: 0 }, { x: 0, z: 0 }), 4)
  assert.deepEqual(I.strassenroute(E, { x: 4, z: 0 }, { x: 0, z: 0 }).map((p) => [p.x, p.z]), [[4, 0], [0, 0]])
})

test("Großes Netz: Raster für die Projektion findet dieselbe Kante wie die Liste, Wege wie Floyd-Warshall", () => {
  const knoten = []
  const kanten = []
  for (let i = 0; i < 30; i++)
    for (let j = 0; j < 20; j++) {
      knoten.push({ id: i + ":" + j, x: i * 2 + 1, z: j * 2 + 1 })
      if (i) kanten.push({ von: i - 1 + ":" + j, nach: i + ":" + j, laenge: 2 })
      if (j && (i % 4 === 0 || j % 5 === 0)) kanten.push({ von: i + ":" + (j - 1), nach: i + ":" + j, laenge: 2 })
    }
  const strassen = { quelle: "Raster", breite: 2, knoten, kanten }
  const E = mit(strassen)
  const N = I.netz(E)
  assert.ok(N.raster, "ab 200 Kanten mit Raster")
  let r = 3
  const zz = () => ((r = (r * 1103515245 + 12345) % 2147483648) / 2147483648)
  for (let k = 0; k < 400; k++) {
    const p = { x: -3 + zz() * 66, z: -3 + zz() * 46 }
    const liste = I.projektion(Object.assign({}, N, { raster: null }), p)
    assert.deepEqual(I.projektion(N, p), liste)
  }
  const d = floyd(strassen)
  for (let k = 0; k < 200; k++) {
    const i = Math.floor(zz() * knoten.length)
    const j = Math.floor(zz() * knoten.length)
    assert.ok(Math.abs(S.strassenweg(E, knoten[i], knoten[j]) - d[i][j]) < 1e-9)
  }
})

test("Laufzeit: 600 Knoten ohne n³ (erste Anfrage unter 100 ms)", () => {
  const knoten = []
  const kanten = []
  for (let i = 0; i < 600; i++) {
    knoten.push({ id: "k" + i, x: (i % 40) * 2, z: Math.floor(i / 40) * 2 })
    if (i % 40) kanten.push({ von: "k" + (i - 1), nach: "k" + i, laenge: 2 })
    if (i >= 40 && i % 8 === 0) kanten.push({ von: "k" + (i - 40), nach: "k" + i, laenge: 2 })
  }
  const E = mit({ quelle: "Groß", breite: 2, knoten, kanten })
  const t = Date.now()
  S.strassenweg(E, { x: 0, z: 0 }, { x: 78, z: 28 })
  assert.ok(Date.now() - t < 100, `${Date.now() - t} ms`)
})
