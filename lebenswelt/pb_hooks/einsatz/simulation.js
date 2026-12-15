// Simulation des Einsatzspiels: reine Funktionen ohne PocketBase, damit sie in Node getestet werden kann.
//
// fortschreiben(stand, bis, umwelt, R) schreibt den Stand ereignisweise bis zum Zeitpunkt `bis` (ms) fort:
// neue Einsätze erzeugen, disponieren, Eintreffen (Folgeeinsätze), Ende mit Bewertung. Alles, was für spätere
// Ereignisse nötig ist, steht im Stand. Deshalb ergibt fortschreiben(fortschreiben(s, t1), t2) dasselbe wie
// fortschreiben(s, t2). Der Zufall ist deterministisch (Startwert, Einsatzart, laufende Nummer).
//
// Kein Zugriff auf Claude oder andere KI: das Spiel kostet im Betrieb kein Guthaben.
// Hinweis für PocketBase (goja): bewusst ohne ?. und ??.

const MIN = 60 * 1000
const STD = 60 * MIN
const TRAGEN_SLOTS_JE_PERSON = 2 // spielwert: was eine Einsatzkraft zu Fuß aus dem Lager mitnehmen kann
const POLIZEI_REAKTION_S = 30 // spielwert: Streife an der Dienststelle bricht auf
const ZU_FUSS_POLIZEI_MS = 1.4
const VERGEBLICH_MS = 10 * MIN // spielwert: wer umsonst zum Gerätehaus kam, ist so lange gebunden

// ---------- Hilfen ----------

function kopie(o) {
  return JSON.parse(JSON.stringify(o))
}

/** Deterministischer Zufall (mulberry32) aus einer Zeichenkette. */
function zufall(saat) {
  let h = 1779033703 ^ saat.length
  for (let i = 0; i < saat.length; i++) {
    h = Math.imul(h ^ saat.charCodeAt(i), 3432918353)
    h = (h << 13) | (h >>> 19)
  }
  let a = h >>> 0
  return function () {
    a |= 0
    a = (a + 0x6d2b79f5) | 0
    let t = Math.imul(a ^ (a >>> 15), 1 | a)
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

/** Ortszeit Deutschland (MEZ/MESZ) ohne Zeitzonendatenbank: Sommerzeit vom letzten Sonntag im März bis zum letzten im Oktober, 1 Uhr UTC. */
function ortszeit(ms) {
  const d = new Date(ms)
  const jahr = d.getUTCFullYear()
  const letzterSonntag = (monat) => {
    const t = new Date(Date.UTC(jahr, monat + 1, 0, 1))
    t.setUTCDate(t.getUTCDate() - t.getUTCDay())
    return t.getTime()
  }
  const sommer = ms >= letzterSonntag(2) && ms < letzterSonntag(9)
  const l = new Date(ms + (sommer ? 2 : 1) * STD)
  return { stunde: l.getUTCHours(), minute: l.getUTCMinutes(), wochentag: l.getUTCDay(), monat: l.getUTCMonth() + 1, tag: l.getUTCDate(), jahr: l.getUTCFullYear() }
}

/** Versatz der Ortszeit (Mitteleuropa, mit Sommerzeit) zu UTC in ms. */
const TAG_XP_MAX = 150
const TAGE_BEHALTEN = 21

function ortsversatz(ms) {
  const jahr = new Date(ms).getUTCFullYear()
  const letzterSonntag = (monat) => {
    const t = new Date(Date.UTC(jahr, monat + 1, 0, 1))
    t.setUTCDate(t.getUTCDate() - t.getUTCDay())
    return t.getTime()
  }
  return (ms >= letzterSonntag(2) && ms < letzterSonntag(9) ? 2 : 1) * STD
}

/** Kalendertag in Ortszeit als JJJJ-MM-TT. */
function tagVon(ms) {
  return new Date(ms + ortsversatz(ms)).toISOString().slice(0, 10)
}

/** Ende eines Kalendertags (Mitternacht Ortszeit) in ms. */
function tagesende(tag) {
  const mitternachtUtc = Date.parse(tag + "T00:00:00Z") + 24 * STD
  const grob = mitternachtUtc - ortsversatz(mitternachtUtc)
  return mitternachtUtc - ortsversatz(grob)
}

/** Zahl mit einer Nachkommastelle und deutschem Komma, für Texte im Protokoll. */
function komma(n) {
  return n.toFixed(1).replace(".", ",")
}

/** Level der Lebenswelt aus allen XP, wie levelAusXp in der App (Start bei 0, Schritt n auf n + 1 kostet round(100 · (n + 1)^1,4)). */
function levelAusXp(xp) {
  let level = 0
  let rest = Math.max(0, Number(xp) || 0)
  for (;;) {
    const schritt = Math.round(100 * Math.pow(level + 1, 1.4))
    if (rest < schritt) return level
    rest -= schritt
    level++
  }
}

// ---------- Freischaltreihe (Wunsch vom 17.11.2026) ----------

/**
 * Stufe des Einsatzspiels (0 bis 30): folgt nur aus dem Fortschritt in der Freischaltreihe (s.reihe = Index des
 * nächsten Schritts). Sie ersetzt das Level der Lebenswelt bei allen Grenzen des Einsatzspiels (ab_level im Regelwerk).
 */
function stufeVon(R, s) {
  const L = R.FREISCHALTREIHE
  if (!L || !L.length) return 0
  const i = Math.max(0, Math.floor(Number(s.reihe) || 0))
  return i < L.length ? L[i].fortschritt : L[L.length - 1].fortschritt
}

/** Reicht der Fortschritt in der Reihe für diese alte Level-Grenze? Das echte Level zählt hier nicht mehr. */
function stufeReicht(R, s, ab) {
  return !ab || stufeVon(R, s) >= ab
}

/**
 * Der Schritt, nach dem eine alte Level-Grenze erreicht ist: der letzte Schritt vor dem ersten mit fortschritt >= ab.
 * null, wenn es von Anfang an frei ist.
 */
function schrittVorStufe(R, ab) {
  const L = R.FREISCHALTREIHE || []
  const i = L.findIndex((x) => x.fortschritt >= ab)
  return i > 0 ? L[i - 1] : i < 0 && L.length ? L[L.length - 1] : null
}

/** Text für eine Sperre, die an der Reihe hängt (statt „Erst ab Level N“). */
function reiheText(R, ab) {
  const x = schrittVorStufe(R, ab)
  return x ? "Kommt in der Freischaltreihe nach „" + schrittName(R, x) + "“." : "Noch nicht dran."
}

/** Name eines Reihen-Schritts: Einsatzart oder „Gebäude bauen“. */
function schrittName(R, x) {
  if (x.art || (x.kraefte && !x.bau)) return x.name
  if (x.viertel) return x.name + " erschließen"
  return x.name + " bauen" + (x.kraefte ? " und " + x.kraefte + (x.kraefte === 1 ? " Kraft" : " Kräfte") + " dort" : "")
}

// ---------- Viertel von Elbe Springs (17.11.2026) ----------

/** Mitglieder einer Organisation (Hauptorganisation oder zusätzliche Mitgliedschaft). */
function mitglieder(s, org) {
  return (s.personal || []).filter((p) => istMitglied(p, org)).length
}

/**
 * Platz für Mitglieder der Feuerwehr (Spinde im Gerätehaus, 11.12.2026) in der Stufe (Standard: aktuelle Stufe; ein
 * laufender Ausbau zählt erst, wenn er fertig ist). null: keine Grenze (Regelwerk ohne Spinde oder das alte Dorf; wie
 * die Einwohnerzahl gilt die Grenze nur in Elbe Springs).
 */
function mitgliederPlatz(R, s, stufe) {
  if (s.welt !== "elbe") return null
  const L = R.GEBAEUDE && R.GEBAEUDE.geraetehaus
  const st = L && L[stufe === undefined ? (s.gebaeude && s.gebaeude.geraetehaus) || 0 : stufe]
  return st && st.mitglieder_max !== undefined ? st.mitglieder_max : null
}

/** Mitglieder der Feuerwehr, dazu wer mit einem Haus im Bau als Feuerwehrmitglied einzieht (belegt schon einen Spind). */
function feuerwehrZahl(s) {
  return mitglieder(s, "feuerwehr") + (s.baustellen || []).filter((b) => b.bewohner && b.bewohner.org === "feuerwehr").length
}

/** Erste Gerätehaus-Stufe über der aktuellen mit Platz für mindestens n Mitglieder: {stufe, name, platz} oder null. */
function platzStufe(R, s, n) {
  const L = (R.GEBAEUDE && R.GEBAEUDE.geraetehaus) || []
  const jetzt = (s.gebaeude && s.gebaeude.geraetehaus) || 0
  for (let i = jetzt + 1; i < L.length; i++) if (L[i].mitglieder_max !== undefined && L[i].mitglieder_max >= n) return { stufe: i, name: L[i].name, platz: L[i].mitglieder_max }
  return null
}

/**
 * Warum niemand mehr in die Feuerwehr eintreten kann (alle Spinde belegt), sonst null. Wer schon Mitglied ist, bleibt
 * immer, auch über der Grenze (ältere Stände); es kommt nur niemand dazu, bis das Gerätehaus ausgebaut ist.
 */
function feuerwehrVoll(R, s) {
  const max = mitgliederPlatz(R, s)
  if (max === null || feuerwehrZahl(s) < max) return null
  const n = platzStufe(R, s, feuerwehrZahl(s) + 1)
  return "Die Feuerwehr ist voll: " + max + " Spinde im Gerätehaus sind belegt. " + (n ? "Erst das Gerätehaus ausbauen (" + n.name + ": Platz für " + n.platz + " Mitglieder)." : "Mehr Platz gibt es nicht.")
}

/** Ist das Viertel erschlossen? Außerhalb von Elbe Springs gibt es keine Viertel, dort zählt alles als offen. */
function viertelOffen(R, s, id) {
  if (s.welt !== "elbe" || !R.VIERTEL || !R.VIERTEL[id]) return true
  return (s.viertel || []).indexOf(id) >= 0
}

/** Viertel, in dem ein Ort des Regelwerks liegt (nur Viertel, die erst erschlossen werden), oder null. */
function viertelVonOrt(R, ort) {
  for (const [id, v] of Object.entries(R.VIERTEL || {})) if ((v.orte || []).indexOf(ort) >= 0) return id
  return null
}

/**
 * Ältere Stände kennen s.viertel nicht. Übernahme (einmal, nichtzerstörend): offen ist, was die App bisher nach dem
 * Level gezeigt hat (alt_ab), dazu jedes Viertel, in dem schon etwas steht (Werkstatt, Bauhof oder THW im Gewerbe, mehr
 * Wohnhäuser als im ersten Wohnviertel). Danach hängt nichts mehr am Level.
 */
function viertelFelder(R, s) {
  if (Array.isArray(s.viertel) || !R.VIERTEL) return
  const offen = []
  for (const [id, v] of Object.entries(R.VIERTEL)) {
    const gebaut = (v.orte || []).some((o) => Object.entries(R.GEBAEUDE_ORT || {}).some(([g, ort]) => ort === o && ((s.gebaeude || {})[g] || 0) >= 1))
    const wohnen = v.wohnhaeuser && (s.haeuser || []).length > (R.WOHNHAEUSER_START || 0)
    if ((v.alt_ab !== undefined && (s.level || 0) >= v.alt_ab) || gebaut || wohnen) offen.push(id)
  }
  s.viertel = offen
}

/** Grund, warum ein Viertel (noch) nicht erschlossen werden kann, oder null. */
function viertelSperre(R, s, id) {
  const v = R.VIERTEL && R.VIERTEL[id]
  if (!v) return "Dieses Viertel gibt es nicht."
  if (s.welt !== "elbe") return "Viertel gibt es nur in Elbe Springs."
  if (viertelOffen(R, s, id)) return "Schon erschlossen."
  const i = reiheIndex(R, "viertel:" + id)
  if (i >= 0 && (Number(s.reihe) || 0) >= i) return null
  if (!stufeReicht(R, s, v.ab)) return reiheText(R, v.ab)
  return null
}

/** Einwohner, die die Reihe bis zum nächsten Schritt verlangt (Hauptorganisationen; DRK, DLRG und THW sind Ehrenamt). */
function reiheEinwohner(R, s) {
  const L = R.FREISCHALTREIHE || []
  // Die drei Feuerwehrleute vom Start zählen immer mit
  const je = { feuerwehr: (R.EINWOHNER && R.EINWOHNER.start_feuerwehr) || 0 }
  for (const x of L.slice(0, Math.min(L.length, (Number(s.reihe) || 0) + 1))) if (x.kraefte && ["drk", "dlrg", "thw"].indexOf(x.org) < 0) je[x.org] = Math.max(je[x.org] || 0, x.kraefte)
  return Object.values(je).reduce((n, k) => n + k, 0)
}

/** Warum es eine Organisation noch nicht gibt: Was in der Reihe vor ihrem Meilenstein noch kommt. */
function orgText(R, org) {
  const o = R.ORGANISATIONEN[org]
  const L = R.FREISCHALTREIHE || []
  const i = reiheIndex(R, "bau:" + o.gebaeude + ":1")
  if (i > 0) return o.name + " kommt in der Freischaltreihe nach „" + schrittName(R, L[i - 1]) + "“."
  return reiheText(R, o.ab_level)
}

/** Index eines Schritts in der Reihe (-1, wenn es ihn nicht gibt). */
function reiheIndex(R, id) {
  return (R.FREISCHALTREIHE || []).findIndex((x) => x.id === id)
}

/** Ist der Schritt erledigt? Einsatzart freigeschaltet oder aktiv, Gebäude steht in der Stufe. */
function schrittErledigt(s, x, R) {
  // Einsatzarten eines Viertels von Elbe Springs (Bahnhof) gibt es anderswo nicht: dort zählen sie als erledigt
  if (x.art && R.EINSATZARTEN[x.art] && R.EINSATZARTEN[x.art].viertel && s.welt !== "elbe") return true
  if (x.art) return s.einsatzarten[x.art] !== undefined || s.freigeschaltet.indexOf(x.art) >= 0
  if (x.viertel) return s.welt !== "elbe" || (s.viertel || []).indexOf(x.viertel) >= 0
  if (x.bau && ((s.gebaeude || {})[x.bau] || 0) < x.stufe) return false
  return !x.kraefte || mitglieder(s, x.org) >= x.kraefte
}

/** Einen Einsatz-Schritt freischalten; Großlagen werden dabei gleich aktiv (sie werden nicht gekauft). */
function schrittFreischalten(R, s, x, t) {
  if (x.grosslage) aktiviereArt(R, s, x.art, t)
  else s.freigeschaltet.push(x.art)
  s.neueste_freigabe = { art: x.art, zeit: t, gelaufen: false }
}

/**
 * Erst laufen, dann weiter (Wunsch vom 07.12.2026): Die nächste Einsatzart wird erst freigeschaltet, wenn die neueste
 * (zuletzt im Tagesabschluss oder mit einem gemerkten Tag freigeschaltete) mindestens einmal abgeschlossen wurde; die
 * Sterne sind egal, verfallen zählt nicht. Startarten zählen nicht als Freischaltung. s.neueste_freigabe:
 * { art, zeit, gelaufen } oder null. Ältere Stände: einmal aus den Tagesabschlüssen und eingelösten Tagen ableiten.
 */
function neuesteFreigabe(R, s) {
  if (s.neueste_freigabe !== undefined) return s.neueste_freigabe
  let beste = null
  for (const [tag, d] of Object.entries(s.tage || {}))
    for (const id of d.freigeschaltet || []) {
      const zeit = tagesende(tag)
      if (R.EINSATZARTEN[id] && (!beste || zeit >= beste.zeit)) beste = { art: id, zeit }
    }
  for (const x of s.eingeloest || []) if (R.EINSATZARTEN[x.id] && (!beste || x.zeit >= beste.zeit)) beste = { art: x.id, zeit: x.zeit }
  if (beste) {
    const st = s.einsatzarten[beste.art]
    beste.gelaufen = Boolean((st && st.erfolgreich > 0) || (s.abgeschlossen || []).some((e) => e.art === beste.art && e.status === "abgeschlossen"))
  }
  s.neueste_freigabe = beste
  return beste
}

/** Einsatzart, die erst einmal laufen muss, bevor die nächste kommt (null: nichts im Weg). */
function wartetAufLauf(R, s) {
  const n = neuesteFreigabe(R, s)
  if (!n || n.gelaufen || !R.EINSATZARTEN[n.art]) return null
  // Nicht mehr da (weder übernommen noch freigeschaltet): kann nicht laufen, hält also auch nichts auf
  if (s.einsatzarten[n.art] === undefined && s.freigeschaltet.indexOf(n.art) < 0) return null
  return n.art
}

/**
 * Fassung der Reihe (15.12.2026, REIHE_FASSUNG im Regelwerk): Kamen seit der Fassung des Stands Schritte mitten in die
 * Reihe (REIHE_NEU), zeigt der gespeicherte Zeiger auf einen anderen Schritt als gemeint. Umrechnung einmal je Fassung:
 * Der Zeiger kommt auf den Schritt, der in der alten Reihe als Nächstes dran war; liegen die neuen Schritte direkt davor,
 * auf den ersten von ihnen (wer genau an der Stelle steht, macht als Nächstes das Neue). Neue Schritte, die damit schon
 * hinter dem Zeiger liegen, gelten als erreicht: ein Viertel ist dann erschließbar, eine Einsatzart freigeschaltet (sie
 * lässt sich übernehmen, Einsätze gibt es erst mit ihrem Viertel). Nichtzerstörend, danach ohne Wirkung.
 */
function reiheFassung(R, s) {
  const L = R.FREISCHALTREIHE
  const ziel = R.REIHE_FASSUNG || 1
  const alt = Number.isInteger(s.reihe_fassung) ? s.reihe_fassung : 1
  if (!L || alt >= ziel) {
    if (L && s.reihe_fassung === undefined) s.reihe_fassung = ziel
    return
  }
  const neu = new Set()
  for (let f = alt + 1; f <= ziel; f++) for (const id of (R.REIHE_NEU || {})[f] || []) neu.add(id)
  const altL = L.filter((x) => !neu.has(x.id))
  const k = Math.max(0, Math.floor(Number(s.reihe) || 0))
  let i = k < altL.length ? L.findIndex((x) => x.id === altL[k].id) : L.length
  if (k > 0) while (i > 0 && neu.has(L[i - 1].id)) i--
  for (const x of L.slice(0, i)) if (neu.has(x.id) && x.art && !x.grosslage && s.freigeschaltet && !(s.einsatzarten || {})[x.art] && s.freigeschaltet.indexOf(x.art) < 0) s.freigeschaltet.push(x.art)
  s.reihe = i
  s.reihe_fassung = ziel
}

/**
 * Zeiger der Reihe weiterschieben: erledigte Schritte überspringen (auch alte Stände, deren Freischaltungen und Gebäude
 * zählen), Guthaben aus gemerkten 5-Sterne-Tagen einlösen, an einem offenen Meilenstein anhalten. Nichtzerstörend und
 * idempotent: ohne Guthaben und ohne neues Gebäude ändert sich nichts. t: Zeitpunkt (für Großlagen).
 */
function reiheWeiter(R, s, t) {
  const L = R.FREISCHALTREIHE
  if (!L) return
  if (!(s.reihe >= 0)) s.reihe = 0
  s.reihe = Math.floor(s.reihe)
  reiheFassung(R, s)
  if (!(s.freischalt_guthaben >= 0)) s.freischalt_guthaben = 0
  while (s.reihe < L.length) {
    const x = L[s.reihe]
    if (schrittErledigt(s, x, R)) {
      s.reihe += 1
      continue
    }
    if (!x.art || !s.freischalt_guthaben || wartetAufLauf(R, s)) break
    s.freischalt_guthaben -= 1
    schrittFreischalten(R, s, x, t)
    s.eingeloest = (s.eingeloest || []).concat([{ id: x.art, zeit: t }]).slice(-10)
    s.reihe += 1
  }
  if (s.reihe >= L.length) s.freischalt_guthaben = 0
  s.stufe = stufeVon(R, s)
}

function preis(R, roh) {
  if (!roh) return 0
  return Math.max(R.PREIS_MINIMUM || 10, Math.round(roh * R.PREISFAKTOR))
}

// ---------- Wege ----------

/**
 * Wegenetz (Trassen und Wegenetz, 15.12.2026, docs/ELBE_SPRINGS_NEUE_VIERTEL.md im App-Repo, AP 3). Bis 0.59 rechnete
 * netz() alle kürzesten Wege auf einmal (Floyd-Warshall, n³ Schritte: 147 Knoten 37 ms, 600 Knoten 0,4 s, 1200 Knoten
 * 4 s). Jetzt rechnet es je Startknoten erst, wenn er gebraucht wird (Dijkstra mit Halde, n log n), und merkt sich die
 * Zeile. Die Längen sind dieselben.
 *
 * Kanten dürfen gerichtet sein (`einweg: true`, nur von `von` nach `nach`, etwa eine Richtungsfahrbahn der Autobahn)
 * und für Fußgänger gesperrt (`fuss: false`). Zu Fuß und mit dem Rad (modus "fuss") gilt `einweg` nicht, man geht auf
 * dem Gehweg in beide Richtungen; Kanten mit `fuss: false` fehlen dort. Ohne diese Angaben (ältere App) sind beide Netze
 * dasselbe und alles rechnet wie bisher.
 */
let netzCache = null
function netz(R, modus) {
  const fuss = modus === "fuss"
  if (!netzCache || netzCache.quelle !== R.STRASSEN) netzCache = { quelle: R.STRASSEN, kfz: null, fuss: null }
  const art = fuss ? "fuss" : "kfz"
  if (netzCache[art]) return netzCache[art]
  const roh = R.STRASSEN.kanten
  const besonders = roh.some((e) => e.einweg === true || e.fuss === false)
  if (!besonders && netzCache[fuss ? "kfz" : "fuss"]) return (netzCache[art] = netzCache[fuss ? "kfz" : "fuss"])
  const k = R.STRASSEN.knoten
  const idx = {}
  k.forEach((n, i) => (idx[n.id] = i))
  const kanten = roh.filter((e) => !(fuss && e.fuss === false)).map((e) => ({ a: idx[e.von], b: idx[e.nach], l: e.laenge, einweg: !fuss && e.einweg === true }))
  // Nachbarn je Knoten als flache Liste [Ziel, Länge, Ziel, Länge, ...]
  const aus = k.map(() => [])
  for (const e of kanten) {
    aus[e.a].push(e.b, e.l)
    if (!e.einweg) aus[e.b].push(e.a, e.l)
  }
  const N = { quelle: R.STRASSEN, modus: art, knoten: k, kanten, aus, zeilen: new Array(k.length), raster: kantenRaster(k, kanten) }
  netzCache[art] = N
  return N
}

/** Kürzeste Wege von Knoten i zu allen (Dijkstra mit binärer Halde), gemerkt: d (Länge) und vor (Vorgänger) */
function wegZeile(N, i) {
  let z = N.zeilen[i]
  if (z) return z
  const n = N.knoten.length
  const d = new Float64Array(n).fill(Infinity)
  const vor = new Int32Array(n).fill(-1)
  const fertig = new Uint8Array(n)
  // Halde aus Paaren (Länge, Knoten); doppelte Einträge werden beim Herausnehmen übersprungen
  const hl = []
  const hk = []
  const rein = (l, v) => {
    let c = hl.length
    hl.push(l)
    hk.push(v)
    while (c > 0) {
      const p = (c - 1) >> 1
      if (hl[p] < hl[c] || (hl[p] === hl[c] && hk[p] <= hk[c])) break
      ;[hl[p], hl[c]] = [hl[c], hl[p]]
      ;[hk[p], hk[c]] = [hk[c], hk[p]]
      c = p
    }
  }
  const raus = () => {
    const v = hk[0]
    const ll = hl.pop()
    const lk = hk.pop()
    if (hl.length) {
      hl[0] = ll
      hk[0] = lk
      let c = 0
      for (;;) {
        const a = 2 * c + 1
        const b = a + 1
        let m = c
        if (a < hl.length && (hl[a] < hl[m] || (hl[a] === hl[m] && hk[a] < hk[m]))) m = a
        if (b < hl.length && (hl[b] < hl[m] || (hl[b] === hl[m] && hk[b] < hk[m]))) m = b
        if (m === c) break
        ;[hl[m], hl[c]] = [hl[c], hl[m]]
        ;[hk[m], hk[c]] = [hk[c], hk[m]]
        c = m
      }
    }
    return v
  }
  d[i] = 0
  rein(0, i)
  while (hl.length) {
    const u = raus()
    if (fertig[u]) continue
    fertig[u] = 1
    const nb = N.aus[u]
    for (let x = 0; x < nb.length; x += 2) {
      const v = nb[x]
      const l = d[u] + nb[x + 1]
      if (l < d[v]) {
        d[v] = l
        vor[v] = u
        rein(l, v)
      }
    }
  }
  z = { d, vor }
  N.zeilen[i] = z
  return z
}

/** Länge des kürzesten Wegs von Knoten i nach j (Infinity, wenn es in Fahrtrichtung keinen gibt) */
function wegLaenge(N, i, j) {
  return wegZeile(N, i).d[j]
}

/** Knoten des kürzesten Wegs von i nach j, mit beiden; leer ohne Weg */
function wegKnoten(N, i, j) {
  const z = wegZeile(N, i)
  if (z.d[j] === Infinity) return []
  const aus = []
  for (let v = j; v >= 0; v = v === i ? -1 : z.vor[v]) aus.push(v)
  return aus.reverse()
}

/**
 * Raster über die Kanten (Zellen zu 4 Einheiten), damit projektion nicht jede Kante prüfen muss. Bei wenigen Kanten
 * lohnt es nicht, dann bleibt es bei der Liste.
 */
const RASTER_ZELLE = 4
function kantenRaster(knoten, kanten) {
  if (kanten.length < 200) return null
  let x0 = Infinity
  let z0 = Infinity
  let x1 = -Infinity
  let z1 = -Infinity
  for (const n of knoten) {
    x0 = Math.min(x0, n.x)
    z0 = Math.min(z0, n.z)
    x1 = Math.max(x1, n.x)
    z1 = Math.max(z1, n.z)
  }
  const sp = Math.floor((x1 - x0) / RASTER_ZELLE) + 1
  const re = Math.floor((z1 - z0) / RASTER_ZELLE) + 1
  const zellen = new Map()
  kanten.forEach((e, i) => {
    const a = knoten[e.a]
    const b = knoten[e.b]
    const ci0 = Math.floor((Math.min(a.x, b.x) - x0) / RASTER_ZELLE)
    const ci1 = Math.floor((Math.max(a.x, b.x) - x0) / RASTER_ZELLE)
    const cj0 = Math.floor((Math.min(a.z, b.z) - z0) / RASTER_ZELLE)
    const cj1 = Math.floor((Math.max(a.z, b.z) - z0) / RASTER_ZELLE)
    for (let ci = ci0; ci <= ci1; ci++)
      for (let cj = cj0; cj <= cj1; cj++) {
        const s = ci + cj * sp
        let l = zellen.get(s)
        if (!l) zellen.set(s, (l = []))
        l.push(i)
      }
  })
  return { x0, z0, sp, re, zellen }
}

/** Abstand von p zur Kante i: Anteil t und Abstand */
function kantenAbstand(N, i, p) {
  const e = N.kanten[i]
  const a = N.knoten[e.a]
  const b = N.knoten[e.b]
  const dx = b.x - a.x
  const dz = b.z - a.z
  const t = Math.max(0, Math.min(1, ((p.x - a.x) * dx + (p.z - a.z) * dz) / (dx * dx + dz * dz || 1)))
  return { t, ab: Math.hypot(p.x - (a.x + t * dx), p.z - (a.z + t * dz)) }
}

/** Nächster Punkt auf dem Straßennetz: Kante, Anteil und Abstand (bei gleichem Abstand die Kante mit kleinerer Nummer). */
function projektion(N, p) {
  let best = null
  const pruefe = (i) => {
    const r = kantenAbstand(N, i, p)
    if (!best || r.ab < best.ab || (r.ab === best.ab && i < best.kante)) best = { kante: i, t: r.t, ab: r.ab }
  }
  const G = N.raster
  const ci = G ? Math.floor((p.x - G.x0) / RASTER_ZELLE) : 0
  const cj = G ? Math.floor((p.z - G.z0) / RASTER_ZELLE) : 0
  if (!G || ci < 0 || cj < 0 || ci >= G.sp || cj >= G.re) {
    for (let i = 0; i < N.kanten.length; i++) pruefe(i)
    return best
  }
  // Ringe um die Zelle von p: p liegt irgendwo in seiner Zelle, Zellen im Ring r also mindestens r - 1 Zellen weit weg
  const gesehen = new Set()
  const grenze = Math.max(G.sp, G.re)
  for (let r = 0; r <= grenze; r++) {
    if (best && best.ab < (r - 1) * RASTER_ZELLE) break
    for (let i = ci - r; i <= ci + r; i++)
      for (let j = cj - r; j <= cj + r; j++) {
        if (Math.max(Math.abs(i - ci), Math.abs(j - cj)) !== r || i < 0 || j < 0 || i >= G.sp || j >= G.re) continue
        for (const k of G.zellen.get(i + j * G.sp) || [])
          if (!gesehen.has(k)) {
            gesehen.add(k)
            pruefe(k)
          }
      }
  }
  return best
}

/**
 * Wege ändern sich nur mit der Karte: Ergebnis je Art, Start und Ziel merken. Der Speicher hängt am Wegenetz und
 * verschwindet mit ihm, wenn eine andere Karte kommt.
 */
function gemerkt(R, art, p, q, rechne) {
  const N = netz(R)
  if (!N.merk) N.merk = new Map()
  const k = art + "|" + p.x + "," + p.z + "|" + q.x + "," + q.z
  let v = N.merk.get(k)
  if (v === undefined) {
    v = rechne()
    if (N.merk.size > 50000) N.merk.clear()
    N.merk.set(k, v)
  }
  return v
}

/**
 * Bester Weg zwischen den Projektionen von p und q über das Netz N: Länge auf dem Netz und Knotenfolge. Auf einer
 * Einbahnkante geht es nur nach vorn (zu e.b) weg und nur von hinten (aus e.a) hinein.
 */
function besterWeg(N, a, b) {
  const ea = N.kanten[a.kante]
  const eb = N.kanten[b.kante]
  let bestL = Infinity
  let best = null
  if (a.kante === b.kante && (!ea.einweg || b.t >= a.t)) return { l: Math.abs(a.t - b.t) * ea.l, knoten: null }
  const starts = [[ea.b, (1 - a.t) * ea.l]]
  if (!ea.einweg) starts.unshift([ea.a, a.t * ea.l])
  const ziele = [[eb.a, b.t * eb.l]]
  if (!eb.einweg) ziele.push([eb.b, (1 - b.t) * eb.l])
  for (const [ka, da] of starts)
    for (const [kb, db] of ziele) {
      const l = da + wegLaenge(N, ka, kb) + db
      if (l < bestL) {
        bestL = l
        best = [ka, kb]
      }
    }
  return { l: bestL, knoten: best }
}

/** Weg über das Straßennetz in Welteinheiten (mit Zufahrt als Luftlinie). */
function strassenweg(R, p, q) {
  return gemerkt(R, "weg", p, q, () => strassenwegRoh(R, p, q))
}

function strassenwegRoh(R, p, q, modus) {
  let N = netz(R, modus)
  const a = projektion(N, p)
  const b = projektion(N, q)
  let w = besterWeg(N, a, b)
  // In Fahrtrichtung kein Weg (Einbahnkanten ohne Wendemöglichkeit): dann notfalls wie auf dem Gehweg
  if (w.l === Infinity && N.modus !== "fuss") return strassenwegRoh(R, p, q, "fuss")
  return a.ab + w.l + b.ab
}

/** Dieselbe Route als Punktfolge: Zufahrt, Straße (Knoten), Abfahrt. Die App zeichnet die Wege danach. */
function strassenroute(R, p, q) {
  return gemerkt(R, "route", p, q, () => strassenrouteRoh(R, p, q))
}

function strassenrouteRoh(R, p, q, modus) {
  const N = netz(R, modus)
  const a = projektion(N, p)
  const b = projektion(N, q)
  const ea = N.kanten[a.kante]
  const eb = N.kanten[b.kante]
  const auf = (e, t) => ({ x: N.knoten[e.a].x + (N.knoten[e.b].x - N.knoten[e.a].x) * t, z: N.knoten[e.a].z + (N.knoten[e.b].z - N.knoten[e.a].z) * t })
  const pa = auf(ea, a.t)
  const pb = auf(eb, b.t)
  const w = besterWeg(N, a, b)
  if (!w.knoten && w.l !== Infinity) return ohneDoppelte([p, pa, pb, q])
  if (w.l === Infinity) return N.modus !== "fuss" ? strassenrouteRoh(R, p, q, "fuss") : ohneDoppelte([p, q])
  const mitte = wegKnoten(N, w.knoten[0], w.knoten[1]).map((k) => ({ x: N.knoten[k].x, z: N.knoten[k].z }))
  return ohneDoppelte([p, pa].concat(mitte).concat([pb, q]))
}

/** Aufeinanderfolgende gleiche Punkte entfernen. */
function ohneDoppelte(punkte) {
  return punkte.filter((x, i) => i === 0 || luftlinie(x, punkte[i - 1]) > 0.01)
}

function luftlinie(p, q) {
  return Math.hypot(p.x - q.x, p.z - q.z)
}

/** Abstand eines Punkts zu einer Linie aus Punkten. */
function abstandZurLinie(p, linie) {
  let best = Infinity
  for (let i = 1; i < linie.length; i++) {
    const a = linie[i - 1]
    const b = linie[i]
    const dx = b.x - a.x
    const dz = b.z - a.z
    const t = Math.max(0, Math.min(1, ((p.x - a.x) * dx + (p.z - a.z) * dz) / (dx * dx + dz * dz || 1)))
    best = Math.min(best, Math.hypot(p.x - (a.x + t * dx), p.z - (a.z + t * dz)))
  }
  return best
}

function linienLaenge(punkte) {
  let l = 0
  for (let i = 1; i < punkte.length; i++) l += luftlinie(punkte[i - 1], punkte[i])
  return l
}

/**
 * Weg zu Fuß und mit dem Rad: auf dem Gehweg entlang der Straßen. Nur am Anfang und am Ende darf über Hof, Platz oder
 * Garten abgekürzt werden, höchstens ZEITEN.abkuerzung_max_m Meter (z. B. vom Gehweg über den Hof zum Feuerwehrhaus),
 * und nur, wo die gerade Linie kein Wasser, kein Gebäude und keine Baustelle quert (SPERRFLAECHEN der Karte).
 * Bis 0.47 stand die Grenze in Karteneinheiten (30); in Elbe Springs mit 10 m je Einheit waren das 300 m, und zu Fuß
 * ging es fast immer gerade, auch über die Aue.
 */
function fussroute(R, p, q) {
  return gemerkt(R, "fuss", p, q, () => fussrouteRoh(R, p, q))
}

/** Höchste Abkürzung in Karteneinheiten */
function abkuerzungMax(R) {
  const Z = R.ZEITEN || {}
  if (typeof Z.abkuerzung_max_m === "number") return Z.abkuerzung_max_m / (R.METER_JE_EINHEIT || 1)
  return Z.abkuerzung_max || 0
}

/** Schneidet die Strecke p–q das Innere des Rechtecks f? (Liang-Barsky) */
function schneidetFlaeche(p, q, f) {
  const dx = q.x - p.x
  const dz = q.z - p.z
  let t0 = 0
  let t1 = 1
  const kanten = [
    [-dx, p.x - f.x0],
    [dx, f.x1 - p.x],
    [-dz, p.z - f.z0],
    [dz, f.z1 - p.z],
  ]
  for (const [a, b] of kanten) {
    if (a === 0) {
      if (b <= 0) return false
    } else {
      const t = b / a
      if (a < 0) t0 = Math.max(t0, t)
      else t1 = Math.min(t1, t)
      if (t0 >= t1) return false
    }
  }
  return t1 - t0 > 1e-6
}

/** Geht es von p gerade nach q, ohne Wasser, Gebäude oder Baustelle zu queren? */
function geradeFrei(R, p, q) {
  const flaechen = R.SPERRFLAECHEN || []
  for (const f of flaechen) if (schneidetFlaeche(p, q, f)) return false
  return true
}

/**
 * Route auf dem Gehweg: wie strassenroute, aber Einbahnkanten in beide Richtungen und ohne Kanten mit fuss: false. Ohne
 * solche Kanten ist es dieselbe Route (und derselbe Speicher).
 */
function gehroute(R, p, q) {
  if (netz(R, "fuss") === netz(R)) return strassenroute(R, p, q)
  return gemerkt(R, "geh", p, q, () => strassenrouteRoh(R, p, q, "fuss"))
}

function fussrouteRoh(R, p, q) {
  const nah = abkuerzungMax(R)
  if (luftlinie(p, q) <= nah && geradeFrei(R, p, q)) return [p, q]
  let best = gehroute(R, p, q)
  let bestL = linienLaenge(best)
  const N = netz(R, "fuss")
  const vorn = N.knoten.filter((k) => luftlinie(p, k) <= nah && geradeFrei(R, p, k))
  const hinten = N.knoten.filter((k) => luftlinie(q, k) <= nah && geradeFrei(R, k, q))
  const pruefe = (route) => {
    const l = linienLaenge(route)
    if (l < bestL - 0.01) {
      best = route
      bestL = l
    }
  }
  for (const k of hinten) pruefe(ohneDoppelte(gehroute(R, p, k).concat([q])))
  for (const k of vorn) pruefe(ohneDoppelte([p].concat(gehroute(R, k, q))))
  for (const a of vorn) for (const b of hinten) pruefe(ohneDoppelte([p].concat(gehroute(R, a, b)).concat([q])))
  return best
}

/** Länge des Wegs zu Fuß oder mit dem Rad (fussroute). */
function fussweg(R, p, q) {
  return gemerkt(R, "fussweg", p, q, () => linienLaenge(fussroute(R, p, q)))
}

/** Alle Orte einer Einsatzart: die festen (orte) und die Zufallsorte ihrer Gruppen aus der Karte (ort_gruppen). */
function orteVon(R, art) {
  const aus = (art.orte || []).slice()
  for (const g of art.ort_gruppen || []) {
    const liste = (R.ZUFALLSORTE && R.ZUFALLSORTE[g]) || []
    for (let i = 0; i < liste.length; i++) aus.push("zufall:" + g + ":" + i)
  }
  return aus
}

/** Höhe in Metern über NHN an einem Punkt (bilinear aus dem Geländeraster der Karte); ohne Raster null. */
function hoeheBei(R, x, z) {
  const g = R.GELAENDE
  if (!g) return null
  const fx = Math.max(0, Math.min(g.spalten - 1.000001, (x - g.x0) / g.raster))
  const fz = Math.max(0, Math.min(g.reihen - 1.000001, (z - g.z0) / g.raster))
  const i = Math.floor(fx)
  const j = Math.floor(fz)
  const u = fx - i
  const v = fz - j
  const h = (a, b) => g.nhn[b * g.spalten + a]
  return (h(i, j) * (1 - u) + h(i + 1, j) * u) * (1 - v) + (h(i, j + 1) * (1 - u) + h(i + 1, j + 1) * u) * v
}

/**
 * Ort aus der Auswahl ziehen. Mit tief_gewicht und Geländehöhen zählt ein Ort umso mehr, je tiefer er unter dem
 * Mittel der Auswahl liegt (Gewicht 1 + tief_gewicht × Meter darunter, mindestens 0,2). Sonst gleich verteilt.
 */
function waehleOrt(R, s, art, auswahl, r) {
  const k = art.tief_gewicht
  if (!k || !R.GELAENDE || auswahl.length < 2) return auswahl[Math.floor(r() * auswahl.length)]
  const h = auswahl.map((o) => {
    const p = punktVon(R, s, o)
    return p ? hoeheBei(R, p.x, p.z) : null
  })
  const bekannt = h.filter((x) => x !== null)
  if (!bekannt.length) return auswahl[Math.floor(r() * auswahl.length)]
  const mittel = bekannt.reduce((a, b) => a + b, 0) / bekannt.length
  const w = h.map((x) => (x === null ? 1 : Math.max(0.2, 1 + k * (mittel - x))))
  let rest = r() * w.reduce((a, b) => a + b, 0)
  for (let i = 0; i < auswahl.length; i++) {
    rest -= w[i]
    if (rest <= 0) return auswahl[i]
  }
  return auswahl[auswahl.length - 1]
}

/** Lesbarer Name eines Orts (Zufallsorte nach ihrer Gruppe). */
function ortName(R, ort) {
  if (R.ORTE[ort]) return R.ORTE[ort].name || ort
  if (String(ort).indexOf("punkt:") === 0) return "auf der Straße"
  if (String(ort).indexOf("zufall:") === 0) return (R.ZUFALLSORT_NAMEN && R.ZUFALLSORT_NAMEN[ort.split(":")[1]]) || "im Dorf"
  return ""
}

function punktVon(R, stand, ort) {
  if (R.ORTE[ort]) return R.ORTE[ort]
  // Angemeldete Ereignisse an einer festen Stelle (Brand im Müllfahrzeug dort, wo es gerade hält): "punkt:x:z"
  if (String(ort).indexOf("punkt:") === 0) {
    const teile = ort.split(":")
    const x = Number(teile[1])
    const z = Number(teile[2])
    return isFinite(x) && isFinite(z) ? { x, z } : null
  }
  if (String(ort).indexOf("zufall:") === 0) {
    const teile = ort.split(":")
    const liste = (R.ZUFALLSORTE && R.ZUFALLSORTE[teile[1]]) || []
    return liste[Number(teile[2])] || null
  }
  if (String(ort).indexOf("baustelle:") === 0) {
    const id = ort.slice(10)
    const b = (stand.baustellen || []).concat(stand.bauchronik || []).find((x) => x.id === id)
    if (b) return b.ort
  }
  const bp = bauplatz(R, ort)
  return bp
}

/** Darf diese Einsatzart an diesem Ort stattfinden? In Schutzzonen nur harmlose Arten (Katze, Ruhestörung …). */
function ortErlaubt(R, s, art, ort) {
  const zonen = R.SCHUTZZONEN || []
  if (!zonen.length || !art || art.harmlos) return true
  const p = punktVon(R, s, ort)
  if (!p) return true
  return !zonen.some((z) => Math.hypot(p.x - z.x, p.z - z.z) < z.r)
}

/** Platz i eines Neubaugebiets: aus der Karte, sonst im Raster ab dem Ursprung */
function nbPlatz(nb, i) {
  if (nb.plaetze && nb.plaetze[i]) return nb.plaetze[i]
  return { x: nb.ursprung.x + (i % nb.spalten) * nb.raster, z: nb.ursprung.z + Math.floor(i / nb.spalten) * nb.raster }
}

function bauplatz(R, id) {
  for (const b of R.BAUPLAETZE) if (b.id === id) return b
  for (const nb of R.NEUBAUGEBIETE) {
    if (id.indexOf(nb.id + "_") !== 0) continue
    const i = Number(id.slice(nb.id.length + 1))
    if (!(i >= 0 && i < nb.spalten * nb.reihen)) return null
    const p = nbPlatz(nb, i)
    return { id, x: p.x, z: p.z, preis: nb.preis, neubaugebiet: nb.id }
  }
  return null
}

// ---------- Wetter ----------

/** Wetter zu einem Zeitpunkt aus dem gespeicherten Verlauf, sonst aus der Jahreszeit. */
function wetterBei(verlauf, ms) {
  let w = null
  for (const e of verlauf || []) if (e.ab <= ms) w = e.wetter
  if (w) return w
  const m = ortszeit(ms).monat
  if (m === 12 || m <= 2) return "nass"
  if (m >= 6 && m <= 8) return "hitze"
  return "trocken"
}

// ---------- Echte Wetterwarnungen (DWD) ----------

/** Regel für eine Warnung ({ name, stufe }): die erste, deren Muster im Namen vorkommt und deren Mindeststufe erreicht ist. */
function warnungsRegel(R, w) {
  const D = R.DWD_WARNUNGEN
  if (!D || !w) return null
  const name = String(w.name || "").toUpperCase()
  return D.regeln.find((r) => r.muster.some((m) => name.indexOf(m) >= 0) && (Number(w.stufe) || 0) >= (r.stufe_min || 0)) || null
}

/** Spielwetter aus den Warnungen, die zum Zeitpunkt gelten (die wichtigste Regel zuerst), sonst null. */
function wetterAusWarnungen(R, warnungen, t) {
  let best = null
  let rang = Infinity
  for (const w of warnungen || []) {
    if (!(w.ab <= t && t < w.bis)) continue
    const r = warnungsRegel(R, w)
    const i = r ? R.DWD_WARNUNGEN.regeln.indexOf(r) : -1
    if (r && i < rang) {
      rang = i
      best = r.wetter
    }
  }
  return best
}

/** Wetter zum Zeitpunkt: eine gültige Warnung geht vor, sonst der Verlauf aus der Wetter-Entität. */
function wetterMitWarnungen(R, warnungen, verlauf, t) {
  return wetterAusWarnungen(R, warnungen, t) || wetterBei(verlauf, t)
}

/**
 * Neue Warnungen, die begonnen haben, setzen passende Einsätze an: Die nächste Meldung der Einsatzart kommt dann
 * spätestens einige Minuten nach Beginn (nur gekaufte Einsatzarten; Stufe und Wetter prüft die Meldung selbst).
 * Jede Warnung wirkt einmal (warnungen_gesehen). Vor dem Fortschreiben aufrufen.
 */
function warnungenAusloesen(R, stand, warnungen, jetzt) {
  if (!warnungen || !warnungen.length || !R.DWD_WARNUNGEN) return stand
  const s = kopie(stand)
  const gesehen = (s.warnungen_gesehen || []).slice()
  for (const w of warnungen.slice().sort((a, b) => a.ab - b.ab || (a.id < b.id ? -1 : 1))) {
    if (gesehen.indexOf(w.id) >= 0 || w.ab > jetzt) continue
    gesehen.push(w.id)
    const regel = warnungsRegel(R, w)
    // Schon vorbei, bevor die Welt das letzte Mal lief: nichts nachholen
    if (!regel || w.bis <= s.bis) continue
    const beginn = Math.max(w.ab, s.bis)
    for (const a of regel.ausloesen) {
      const st = s.einsatzarten[a.art]
      if (!st || (Number(w.stufe) || 0) < (a.stufe_min || 0)) continue
      const r = zufall(s.zufall + ":warnung:" + w.id + ":" + a.art)
      const faellig = beginn + Math.round((a.min[0] + (a.min[1] - a.min[0]) * r()) * MIN)
      st.naechster = Math.min(st.naechster, faellig)
    }
  }
  s.warnungen_gesehen = gesehen.slice(-50)
  return s
}

/** Warnungen aus den Zuständen der DWD-Sensoren (Attribute warning_<n>_name, _level, _start, _end): id, name, stufe, ab, bis. */
function dwdAus(zustaende) {
  const aus = []
  for (const z of zustaende) {
    const a = z.attributes || {}
    for (let i = 1; i <= (Number(a.warning_count) || 0); i++) {
      const name = String(a["warning_" + i + "_name"] || "")
      const ab = Date.parse(a["warning_" + i + "_start"])
      if (!name || !Number.isFinite(ab)) continue
      const ende = Date.parse(a["warning_" + i + "_end"])
      const id = name + "|" + ab
      if (aus.some((x) => x.id === id)) continue
      aus.push({ id: id, name: name, stufe: Number(a["warning_" + i + "_level"]) || 0, ab: ab, bis: Number.isFinite(ende) ? ende : ab + 6 * 3600 * 1000 })
    }
  }
  return aus
}

// ---------- Stand ----------

/** Neuer, leerer Stand. "Katze auf Baum" ist von Anfang an gekauft (Entscheidung vom 13.10.2026). */
function neuerStand(R, jetzt, saat) {
  const s = {
    version: 2,
    // Freischaltung: je 5-Sterne-Tag (Tagesdurchschnitt ab 4,9) die nächste Einsatzart, ohne Level (Regel 3)
    freischaltregel: 3,
    level: 0,
    // Freischaltreihe (17.11.2026): Index des nächsten Schritts, gemerkte 5-Sterne-Tage vor einem Meilenstein, Stufe
    reihe: 0,
    freischalt_guthaben: 0,
    stufe: 0,
    // Erschlossene Viertel von Elbe Springs (ohne die, die es von Anfang an gibt)
    viertel: [],
    bis: jetzt,
    // Lage von Elbe Springs (Stadtumbau 0.48.0): neu angelegt schon in der Lage der Karte
    lage: R.KARTE_LAGE === STADT_LAGE ? STADT_LAGE : undefined,
    zufall: saat === undefined ? jetzt % 100000 : saat,
    einsatzarten: {},
    freigeschaltet: [],
    neueste_freigabe: null,
    haeuser: [],
    personal: [],
    fahrzeuge: [],
    lager: { feuerwehr: {}, polizei: {}, werkstatt: {}, bauhof: {} },
    pflege: [],
    gebaeude: { geraetehaus: 0, dienststelle: 0, sportplatz: 0, werkstatt: 0, bauhof: 0 },
    ausbau: [],
    neubaugebiete: [],
    laufend: [],
    abgeschlossen: [],
    ausgaben: [],
    baustellen: [],
    bauchronik: [],
    zaehler: 0,
  }
  for (const [id, a] of Object.entries(R.EINSATZARTEN)) {
    if (a.start || a.start_polizei) s.freigeschaltet.push(id)
    if (a.start) aktiviereArt(R, s, id, jetzt)
  }
  reiheWeiter(R, s, jetzt)
  return s
}

function aktiviereArt(R, s, id, jetzt) {
  const a = R.EINSATZARTEN[id]
  const r = zufall(s.zufall + ":" + id + ":start")
  s.einsatzarten[id] = { gekauft: jetzt, naechster: jetzt + Math.round(a.intervall_min * MIN * (0.3 + 0.7 * r())), nr: 0, anzahl: 0, erfolgreich: 0, beste_sterne: 0 }
}

// ---------- Gebiete im Nebel ----------

/** Liegt ein Ort in einem freien Gebiet? Orte ohne bekannte Lage zählen als frei. */
function ortImFreien(R, s, ort) {
  // Elbe Springs: In Vierteln, die noch nicht erschlossen sind, entsteht nichts
  const v = viertelVonOrt(R, ort)
  if (v && !viertelOffen(R, s, v)) return false
  if (!R.GEBIETE) return true
  const p = punktVon(R, s, ort)
  return !p || gebietFrei(R, s, gebietAn(R, p.x, p.z))
}

/** Schlüssel "i:j" des Quadrats an einem Weltpunkt, oder null ohne Gebietsraster. */
function gebietAn(R, x, z) {
  const G = R.GEBIETE
  if (!G) return null
  return Math.floor((x - G.ursprung.x) / G.raster) + ":" + Math.floor((z - G.ursprung.z) / G.raster)
}

function gebietTeile(key) {
  const [i, j] = String(key).split(":").map(Number)
  return { i, j }
}

/** Abstand zum Startgebiet in Quadraten (0 = Startgebiet). */
function gebietRing(R, key) {
  const { i, j } = gebietTeile(key)
  const st = R.GEBIETE.start
  return Math.max(Math.max(0, st.i0 - i, i - st.i1), Math.max(0, st.j0 - j, j - st.j1))
}

/** Ist das Quadrat frei (Startgebiet oder gekauft)? Ohne Gebietsraster ist alles frei. */
function gebietFrei(R, s, key) {
  if (!R.GEBIETE || key === null) return true
  return gebietRing(R, key) === 0 || (s.gebiete || []).indexOf(key) >= 0
}

/** Warum ein Quadrat nicht gekauft werden kann, oder null. */
function gebietSperre(R, s, key) {
  const G = R.GEBIETE
  if (!G) return "Hier gibt es keine Gebiete."
  const { i, j } = gebietTeile(key)
  if (!Number.isInteger(i) || !Number.isInteger(j) || i < G.grenze.i0 || i > G.grenze.i1 || j < G.grenze.j0 || j > G.grenze.j1) return "Dieses Gebiet gibt es nicht."
  if (gebietFrei(R, s, key)) return "Schon frei."
  const nachbarn = [[1, 0], [-1, 0], [0, 1], [0, -1]].some(([di, dj]) => gebietFrei(R, s, i + di + ":" + (j + dj)))
  if (!nachbarn) return "Erst ein angrenzendes Gebiet freischalten."
  const ring = G.ringe[Math.min(G.ringe.length - 1, gebietRing(R, key))]
  if (!stufeReicht(R, s, ring.ab_level)) return reiheText(R, ring.ab_level)
  return null
}

/** Preis (roh) eines Quadrats nach seinem Ring. */
function gebietPreis(R, key) {
  const G = R.GEBIETE
  return G.ringe[Math.min(G.ringe.length - 1, gebietRing(R, key))].preis
}

// ---------- Bestand ----------

function frei(obj, t) {
  return !obj.belegt_bis || obj.belegt_bis <= t
}

function hatLehrgang(p, id, t) {
  return p.lehrgaenge[id] !== undefined && p.lehrgaenge[id] <= t
}

function verfuegbar(p, t) {
  return frei(p, t) && !(p.lehrgang_laeuft && p.lehrgang_laeuft.bis > t) && !imKrankenhaus(p, t)
}

function imKrankenhaus(p, t) {
  return Boolean(p.krankenhaus && p.krankenhaus.bis > t)
}

/**
 * Nach einem Einsatz: Hat sich jemand leicht verletzt? Fest nach Einsatz und Person (zufall), Chance aus dem
 * Regelwerk, höher bei Brand und technischer Hilfe. Niemand stirbt: Die Person liegt im Krankenhaus und ist danach
 * wieder da. Gibt die Verletzten zurück.
 */
const verletzungenAn = (R, s) => Boolean(R.KRANKENHAUS) && stufeReicht(R, s, R.KRANKENHAUS.ab_level)

/** Vor der Krankenhaus-Stufe der Reihe liegt niemand im Krankenhaus: alte Aufenthalte enden sofort */
function krankenhausVorLevel(R, s) {
  if (verletzungenAn(R, s)) return
  for (const p of s.personal) if (p.krankenhaus) p.krankenhaus = null
}
function verletzungen(R, s, e, ende) {
  const K = R.KRANKENHAUS
  // Verletzungen gibt es erst ab der Stufe, ab der es das Krankenhaus gibt (Entscheidung vom 19.10.2026, seit 17.11.2026
  // an der Freischaltreihe statt am Level)
  if (!K || !e.plan || !verletzungenAn(R, s)) return []
  const faktor = Object.entries(K.chance_faktor || {}).reduce((f, [k, v]) => (String(e.art).indexOf(k) === 0 ? Math.max(f, v) : f), 1)
  const kh = R.GEBIETE && Object.entries(R.GEBIETE.besonders || {}).find(([, g]) => g.art === "krankenhaus")
  const dorf = stufeReicht(R, s, K.ab_level) && (!kh || (s.gebiete || []).indexOf(kh[0]) >= 0)
  const aus = []
  for (const x of e.plan.personen) {
    const p = s.personal.find((q) => q.id === x.id)
    if (!p || imKrankenhaus(p, ende)) continue
    const r = zufall(s.zufall + ":" + e.id + ":verletzt:" + p.id)
    if (r() >= K.chance * faktor) continue
    const grund = K.gruende[Math.floor(r() * K.gruende.length)]
    p.krankenhaus = { bis: ende + Math.round((dorf ? K.dauer_h.dorf : K.dauer_h.stadt) * STD), grund, ort: dorf ? K.name_dorf : K.name_stadt, seit: ende, einsatz: e.id }
    aus.push(p.id)
  }
  return aus
}

/** Gehört die Person zu dieser Organisation (Hauptorganisation oder zusätzliche Mitgliedschaft)? */
function istMitglied(p, org) {
  return p.org === org || (p.mitglied || []).indexOf(org) >= 0
}

/** Zufallsorte an Wohnhäusern (ZUFALLSORT_BEWOHNT, z. B. keller) zählen nur, wo ein Haus steht. */
function ortBewohnt(R, s, ort) {
  if (String(ort).indexOf("zufall:") !== 0) return true
  const g = ort.split(":")[1]
  if ((R.ZUFALLSORT_BEWOHNT || []).indexOf(g) < 0) return true
  const p = punktVon(R, s, ort)
  return Boolean(
    p &&
      (s.haeuser || []).some((h) => {
        const b = bauplatz(R, h.bauplatz)
        return b && Math.hypot(b.x - p.x, b.z - p.z) < 1
      }),
  )
}

/** Werktags in der Arbeitszeit (Ortszeit)? bis: anderes Ende (Pendler mit dem Zug) */
function inArbeitszeit(R, t, bis) {
  const z = ortszeit(t)
  const a = R.ARBEITSZEIT || { tage: [], von: 0, bis: 0 }
  return a.tage.indexOf(z.wochentag) >= 0 && z.stunde >= a.von && z.stunde < (bis === undefined ? a.bis : bis)
}

/**
 * Pendler mit dem Zug (Bahnhof, 15.12.2026): Ist in Elbe Springs der Bahnhof erschlossen, sind Pendler werktags schon
 * um BAHN.pendler_bis zurück statt am Ende der Arbeitszeit. undefined: wie bisher.
 */
function pendlerBis(R, s) {
  return R.BAHN && s && s.welt === "elbe" && R.VIERTEL && R.VIERTEL.bahnhof && viertelOffen(R, s, "bahnhof") ? R.BAHN.pendler_bis : undefined
}

/** Hat die Person gerade Schicht? Der Schichtplan wiederholt sich, versetzt je Person. */
function inSchicht(R, p, t) {
  const b = R.BERUFE[p.beruf]
  if (!b || !b.schichtplan) return false
  const plan = b.schichtplan
  const versatz = (parseInt(String(p.id).replace(/\D/g, ""), 10) || 0) % plan.length
  const tag = Math.floor((t + ortsversatz(t)) / (24 * STD))
  const h = ortszeit(t).stunde
  const heute = R.SCHICHTEN[plan[(tag + versatz) % plan.length]]
  const gestern = R.SCHICHTEN[plan[(tag + versatz + plan.length - 1) % plan.length]]
  if (heute && h >= heute[0] && h < Math.min(24, heute[1])) return true
  return Boolean(gestern && gestern[1] > 24 && h < gestern[1] - 24)
}

/**
 * Kann die Person zum Zeitpunkt t für diese Organisation ausrücken? Die Polizei an der Dienststelle ist immer besetzt
 * (wie bisher). Für die Feuerwehr zählen Beruf und Schicht: Pendler fehlen in der Arbeitszeit, wer Schicht hat, auch.
 */
/** Läuft gerade der Wachdienst der DLRG (Wachturm gebaut, Sommerwochenende, Uhrzeit)? */
function wachdienstAktiv(R, s, t) {
  const W = R.WACHDIENST
  const st = W && R.GEBAEUDE.wachstation && R.GEBAEUDE.wachstation[s.gebaeude.wachstation || 0]
  if (!st || !st.wachdienst || !orgFrei(R, s, "dlrg")) return false
  const z = ortszeit(t)
  return W.tage.indexOf(z.wochentag) >= 0 && W.monate.indexOf(z.monat) >= 0 && z.stunde >= W.von && z.stunde < W.bis
}

/** Sitzt die Person gerade auf dem Wachturm? Die ersten Mitglieder (nach Nummer) mit Rettungsschwimmabzeichen. */
function aufWache(R, s, p, t) {
  if (!s || !istMitglied(p, "dlrg") || !wachdienstAktiv(R, s, t)) return false
  const wache = s.personal.filter((q) => istMitglied(q, "dlrg") && hatLehrgang(q, "rs_bronze", t)).sort((a, b) => Number(a.id.slice(1)) - Number(b.id.slice(1))).slice(0, R.WACHDIENST.personen)
  return wache.some((q) => q.id === p.id)
}

function einsatzbereitFuer(R, p, org, t, s) {
  if (!verfuegbar(p, t) || !istMitglied(p, org)) return false
  // Wer auf dem Wachturm sitzt, fehlt allen anderen
  if (org !== "dlrg" && aufWache(R, s, p, t)) return false
  if (org === "polizei" && p.org === "polizei") return true
  if (org === "rettungsdienst" && p.org === "rettungsdienst") {
    // Stufe 1 der Rettungswache ist nur tagsüber besetzt
    const st = s && R.GEBAEUDE.rettungswache && R.GEBAEUDE.rettungswache[s.gebaeude.rettungswache || 0]
    if (st && st.tagdienst) {
      const h = ortszeit(t).stunde
      return h >= st.tagdienst[0] && h < st.tagdienst[1]
    }
    return true
  }
  const b = R.BERUFE[p.beruf] || {}
  if (b.abwesend && inArbeitszeit(R, t, pendlerBis(R, s))) return false
  if (b.schichtplan && b.org !== org && inSchicht(R, p, t)) return false
  return true
}

/** Fitness der Person (Start 50, ohne Angabe ebenfalls 50). */
function fitnessVon(R, p) {
  return typeof p.fitness === "number" ? p.fitness : (R.FITNESS ? R.FITNESS.start : 50)
}

/** Tempo zu Fuß und mit dem Rad: 1 bei Startfitness. */
function fitnessTempo(R, p) {
  return R.FITNESS ? 1 + (R.FITNESS.tempo * (fitnessVon(R, p) - R.FITNESS.start)) / 100 : 1
}

/** Faktor auf die Arbeitszeit vor Ort: 1 bei Startfitness, unter 1 schneller. */
function fitnessArbeit(R, p) {
  return R.FITNESS ? 1 + (R.FITNESS.arbeit * (fitnessVon(R, p) - R.FITNESS.start)) / 100 : 1
}

/** Nächster Trainingstermin nach t (Ortszeit, Tage und Stunde aus FITNESS.training). */
function naechstesTraining(R, t) {
  const tr = R.FITNESS.training
  let tag = tagVon(t)
  for (let i = 0; i < 9; i++) {
    const beginn = tagesende(tag) - 24 * STD
    const termin = beginn + tr.stunde * STD
    if (termin > t && tr.tage.indexOf(ortszeit(termin).wochentag) >= 0) return termin
    tag = tagVon(tagesende(tag) + STD)
  }
  return t + 7 * 24 * STD
}

/** Trainingsabend: Mitglieder im Sportverein trainieren, am Trimm-dich-Pfad auch alle anderen; sonst baut Fitness ab. */
function training(R, s, t) {
  const F = R.FITNESS
  const stufe = R.GEBAEUDE.sportplatz[s.gebaeude.sportplatz || 0] || {}
  const winter = F.winter_monate.indexOf(ortszeit(t).monat) >= 0 && !stufe.licht
  const runde = (x) => Math.round(x * 10) / 10
  for (const p of s.personal) {
    const f = fitnessVon(R, p)
    let gewinn = 0
    if (verfuegbar(p, t)) {
      if (p.sportverein) gewinn = winter || !stufe.fitness ? F.joggen : stufe.fitness
      else if (stufe.trimm && !winter) gewinn = F.trimm
    }
    if (gewinn) p.fitness = runde(Math.min(F.max, f + gewinn))
    else if (f > F.start) p.fitness = runde(Math.max(F.start, f - F.abbau))
  }
  s.training_letztes = t
  s.training_naechster = naechstesTraining(R, t)
}

/** Gerät in Pflege an einem Ort (Fahrzeug-ID oder "lager:<org>"). */
function inPflege(s, wo, geraet, t) {
  let n = 0
  for (const e of s.pflege) if (e.wo === wo && e.geraet === geraet && e.bis > t) n += e.anzahl
  return n
}

function bestandVon(s, wo, liste, t) {
  const b = {}
  for (const [g, n] of Object.entries(liste)) {
    const frei = n - inPflege(s, wo, g, t)
    if (frei > 0) b[g] = frei
  }
  return b
}

function addiere(ziel, quelle) {
  for (const k in quelle) ziel[k] = (ziel[k] || 0) + quelle[k]
  return ziel
}

/** Erfüllt der Bestand eine Liste von Gruppen (jede Gruppe: eine Alternative vollständig vorhanden)? Gibt die fehlenden Gruppen zurück. */
function fehlendeGruppen(gruppen, bestand) {
  const fehlt = []
  for (const g of gruppen || []) {
    const ok = g.some((alt) => Object.entries(alt).every(([id, n]) => (bestand[id] || 0) >= n))
    if (!ok) fehlt.push(g)
  }
  return fehlt
}

function gruppenText(R, g) {
  return g
    .map((alt) =>
      Object.entries(alt)
        .map(([id, n]) => (n > 1 ? n + " × " : "") + ((R.GERAETE[id] || R.MERKMALE[id] || { name: id }).name))
        .join(" und "),
    )
    .join(" oder ")
}

function zaehleQualifikation(personen, id, t) {
  return personen.filter((p) => hatLehrgang(p, id, t)).length
}

function fehlendeQualifikation(q, personen, t) {
  const fehlt = []
  for (const [id, n] of Object.entries(q || {})) if (zaehleQualifikation(personen, id, t) < n) fehlt.push([id, n])
  return fehlt
}

/** Merkmale aus MERKMALE, die ein Fahrzeugtyp mitbringt (je Regelwerk einmal gerechnet). */
let merkmalCache = null
function merkmaleVonTyp(R, typ) {
  if (!merkmalCache || merkmalCache.quelle !== R.MERKMALE) merkmalCache = { quelle: R.MERKMALE, je: {} }
  if (!merkmalCache.je[typ]) merkmalCache.je[typ] = Object.entries(R.MERKMALE || {}).filter(([, mk]) => mk.aus && mk.aus.fahrzeug && mk.aus.fahrzeug.indexOf(typ) >= 0).map(([id]) => id)
  return merkmalCache.je[typ]
}

/** Merkmale, die aus Fahrzeugen und Lage folgen. */
function merkmale(R, fahrzeuge) {
  const m = {}
  for (const f of fahrzeuge) {
    const typ = R.FAHRZEUGE[f.typ]
    if (typ.wasser_l) {
      m.fahrzeug_wasser = (m.fahrzeug_wasser || 0) + 1
      m.fahrzeug_tank_l = (m.fahrzeug_tank_l || 0) + typ.wasser_l
    }
    if (typ.pumpe_l_min) m.fahrzeug_pumpe = 1
    if (f.typ === "dlak") m.dlak_fahrzeug = 1
    if (f.typ === "elw1") m.elw_fahrzeug = 1
    if (f.typ === "tlf3000") m.tlf_fahrzeug = 1
    if (f.typ === "mzb") m.boot_fahrzeug = 1
    // weitere Merkmale aus MERKMALE (z. B. Rettungswagen)
    for (const id of merkmaleVonTyp(R, f.typ)) m[id] = 1
  }
  return m
}

// ---------- Löschwasser ----------

/** Hydranten im Ort: feste aus der Karte plus gekaufte an den Hydrantenplätzen. */
function hydrantenVon(R, s) {
  const liste = (R.HYDRANTEN || []).slice()
  for (const id of s.ausbau || []) {
    const e = R.AUSBAU[id] && R.AUSBAU[id].effekt
    const platz = e && e.hydrant_platz !== undefined && (R.HYDRANT_PLAETZE || [])[e.hydrant_platz]
    if (platz) liste.push(platz)
  }
  return liste
}

/** Nächster Punkt auf einem Linienzug. */
function naechsterPunkt(p, punkte) {
  let best = { x: punkte[0][0], z: punkte[0][1] }
  let bestD = Infinity
  for (let i = 1; i < punkte.length; i++) {
    const [ax, az] = punkte[i - 1]
    const [bx, bz] = punkte[i]
    const dx = bx - ax
    const dz = bz - az
    const l2 = dx * dx + dz * dz || 1
    const u = Math.max(0, Math.min(1, ((p.x - ax) * dx + (p.z - az) * dz) / l2))
    const q = { x: ax + u * dx, z: az + u * dz }
    const d = Math.hypot(q.x - p.x, q.z - p.z)
    if (d < bestD) {
      bestD = d
      best = q
    }
  }
  return best
}

/**
 * Wasserversorgung für einen Brand mit Strahlrohren. Gewählt wird die schnellste Quelle: Hydrant (mit Standrohr) oder
 * offenes Gewässer (Pumpe, zwei A-Saugschläuche, Saugkorb), sofern die B- und C-Schläuche bis dorthin reichen.
 * Mit Wasser im Tank wird sofort gelöscht und die Versorgung parallel aufgebaut; Verzug entsteht erst, wenn der Tank
 * vorher leer ist. Gibt {quelle, x, z, meter, sekunden (Verzug), faktor, text} zurück.
 */
function wasserversorgung(R, s, ort, b, loeschLMin) {
  const Z = R.ZEITEN
  const m = R.METER_JE_EINHEIT
  let schlauch = 0
  for (const [id, n] of Object.entries(b)) {
    const g = R.GERAETE[id]
    if (g && g.kategorie === "schlauch" && g.effekt && (g.effekt.groesse === "B" || g.effekt.groesse === "C")) schlauch += g.effekt.laenge_m * n
  }
  const wege = []
  if (b.standrohr) {
    for (const h of hydrantenVon(R, s)) {
      const meter = Math.hypot(h.x - ort.x, h.z - ort.z) * m
      if (meter <= schlauch) wege.push({ quelle: "hydrant", x: h.x, z: h.z, meter: Math.round(meter), aufbau: Z.wasser_hydrant_s + meter / Z.leitung_m_s, text: "Hydrant in " + Math.round(meter) + " m" })
    }
  }
  const pumpe = b.fahrzeug_pumpe || Object.keys(b).some((id) => b[id] > 0 && R.GERAETE[id] && R.GERAETE[id].kategorie === "pumpe" && R.GERAETE[id].effekt && R.GERAETE[id].effekt.pumpe_l_min)
  if (pumpe && (b.a_saugschlauch || 0) >= 2 && b.saugkorb) {
    for (const g of R.GEWAESSER || []) {
      if (!g.punkte || g.punkte.length < 2) continue
      const p = naechsterPunkt(ort, g.punkte)
      const meter = Math.hypot(p.x - ort.x, p.z - ort.z) * m
      // Echter Elbpegel: Bei Niedrigwasser liegt das Wasser tiefer, die Saugleitung wird länger
      const niedrig = R.PEGEL && s.pegel && s.pegel.stufe === "niedrig" && (g.id === "elbe" || /elbe/i.test(g.name))
      const extra = niedrig ? R.PEGEL.ansaugen_niedrig_s : 0
      if (meter <= schlauch) wege.push({ quelle: "gewaesser", x: p.x, z: p.z, meter: Math.round(meter), aufbau: Z.wasser_ansaugen_s + extra + meter / Z.leitung_m_s, text: "Wasser aus " + g.name + " in " + Math.round(meter) + " m" + (niedrig ? " (Niedrigwasser, lange Saugleitung)" : "") })
    }
  }
  wege.sort((x, y) => x.aufbau - y.aufbau)
  const tankS = b.fahrzeug_tank_l && loeschLMin > 0 ? (b.fahrzeug_tank_l / loeschLMin) * 60 : 0
  const w = wege[0]
  if (w) {
    const sekunden = Math.round(Math.max(0, w.aufbau - tankS))
    return { quelle: w.quelle, x: w.x, z: w.z, meter: w.meter, sekunden, text: w.text + (tankS && sekunden < w.aufbau ? ", bis dahin aus dem Tank" : "") }
  }
  if (tankS) return { quelle: "tank", sekunden: 0, faktor: Z.nur_tankwasser, text: "nur Tankwasser, keine Wasserversorgung in Reichweite" }
  return { quelle: "keine", sekunden: 0, faktor: Z.ohne_wasser, text: "kein Löschwasser in Reichweite" }
}

// ---------- Zeiten der Einsatzkräfte ----------

function ausbauEffekt(R, s, schluessel) {
  let summe = 0
  for (const id of s.ausbau) {
    const e = R.AUSBAU[id] && R.AUSBAU[id].effekt
    if (e && e[schluessel] !== undefined) summe += e[schluessel]
  }
  return summe
}

/** Stufe einer Sirene (0: keine): Grundstufe des Standorts oder die höchste gebaute Stufe. */
function sireneStufe(R, s, sid) {
  const st = R.SIRENEN && R.SIRENEN.standorte[sid]
  if (!st) return 0
  let n = st.grundstufe || 0
  for (const id of s.ausbau) {
    const a = R.AUSBAU[id]
    if (a && a.sirene && a.sirene.standort === sid && a.sirene.stufe > n) n = a.sirene.stufe
  }
  return n
}

/** Alle Sirenen im Dorf mit Lage, Reichweite und Verzug (nurAkku: bei Stromausfall). */
function sirenenVon(R, s, nurAkku) {
  const aus = []
  if (!R.SIRENEN) return aus
  for (const sid of Object.keys(R.SIRENEN.standorte)) {
    const n = sireneStufe(R, s, sid)
    const o = R.ORTE[R.SIRENEN.standorte[sid].ort]
    const st = R.SIRENEN.stufen[n]
    if (!n || !o || !st || (nurAkku && !st.akku)) continue
    aus.push({ id: sid, x: o.x, z: o.z, stufe: n, radius: st.radius, verzug_s: st.verzug_s })
  }
  return aus
}

/** Nachtruhe (Ortszeit): Eine entfernte Sirene weckt nicht jeden. */
function nachtruhe(R, t) {
  const n = R.SIRENEN.nacht
  const h = ortszeit(t).stunde
  return n.von > n.bis ? h >= n.von || h < n.bis : h >= n.von && h < n.bis
}

/** Sekunden vom Alarm, bis jemand mit Sirenenalarm an diesem Punkt losgeht: die am besten hörbare Sirene zählt. */
function sirenenReaktion(R, s, punkt, t) {
  const H = R.SIRENEN.hoeren
  const nacht = nachtruhe(R, t) ? H.nacht_s : 0
  let best = H.ohne_s
  for (const si of sirenenVon(R, s, false)) {
    const d = luftlinie(punkt, si)
    if (d > si.radius) continue
    const nah = d <= si.radius * H.nah_anteil
    best = Math.min(best, si.verzug_s + (nah ? H.nah_s : H.fern_s + nacht))
  }
  return best
}

/** Anteil des Dorfes (feste Orte und Bauplätze), den die Sirenen erreichen (nurAkku: bei Stromausfall). */
function sirenenAbdeckung(R, s, nurAkku) {
  const si = sirenenVon(R, s, nurAkku)
  const punkte = Object.values(R.ORTE).filter((o) => o.fest).concat(R.BAUPLAETZE || [])
  if (!punkte.length) return 0
  return punkte.filter((p) => si.some((x) => luftlinie(p, x) <= x.radius)).length / punkte.length
}

function ausbauFaktor(R, s, schluessel) {
  let f = 1
  for (const id of s.ausbau) {
    const e = R.AUSBAU[id] && R.AUSBAU[id].effekt
    if (e && e[schluessel] !== undefined) f *= e[schluessel]
  }
  return f
}

/** Wann ist die Person nach dem Alarm umgezogen am Gerätehaus? */
// ---------- Baustellen ----------

/** Ältere Stände kennen noch keine Baustellen. */
function bauFelder(s) {
  if (!s.baustellen) s.baustellen = []
  if (!s.bauchronik) s.bauchronik = []
  if (!s.tage) s.tage = {}
  if (!s.gebiete) s.gebiete = []
  // Version 2: Bewohner mit Beruf, Level, Sportplatz. Wer schon da war, bleibt "wie bisher" verfügbar.
  if (!s.version || s.version < 2) {
    for (const p of s.personal || []) if (!p.beruf) p.beruf = "frei"
    s.version = 2
  }
  if (s.level === undefined) s.level = 0
  for (const g of ["sportplatz", "werkstatt", "bauhof", "rettungswache", "drk_unterkunft", "wachstation", "thw_unterkunft", "deponie"]) if (s.gebaeude && s.gebaeude[g] === undefined) s.gebaeude[g] = 0
  for (const o of ["werkstatt", "bauhof", "rettungsdienst", "drk", "dlrg", "thw"]) if (s.lager && !s.lager[o]) s.lager[o] = {}
}

// ---------- Stadtumbau Elbe Springs (0.48.0) ----------

/**
 * Lage der Stadt seit dem Stadtumbau (02.12.2026, docs/einsatzspiel/STADTUMBAU.md): Links der Aue von oben nach unten
 * Wache, Mein Alltag, Ortsmitte, Wohnviertel; der Kirchweg rechts auf dem alten Platz der Wache. Jedes Viertel ist als
 * Ganzes gewandert, mit der Straße vor seinen Häusern. Verschiebung in Kacheln für einen Punkt der alten Lage, oder null.
 */
const STADT_LAGE = 2
function stadtumbauVerschiebung(x, z) {
  if (x < 12 && z >= 6 && z < 14) return [0, 10] // Mein Alltag mit der Nordstraße davor
  if (x < 12 && z >= 14 && z < 24) return [0, 20] // Wohnviertel mit der Mittelstraße davor
  if (x >= 20 && x < 32 && z >= 14 && z < 24) return [-20, -8] // Wache mit der Mittelstraße davor
  if (x < 12 && z >= 34 && z < 44) return [20, -20] // Kirchweg mit der Südrandstraße davor
  return null
}

/** Punkt der alten Lage in der neuen (gerundet wie gespeichert) */
function stadtumbauPunkt(x, z) {
  const v = stadtumbauVerschiebung(x, z)
  return v ? [Math.round((x + v[0]) * 100) / 100, Math.round((z + v[1]) * 100) / 100] : [x, z]
}

/**
 * Zieht einen Stand von Elbe Springs einmal in die neue Lage um, sobald die Karte der App die neue Lage hat
 * (R.KARTE_LAGE, karte.js): So passen gespeicherte Punkte immer zur Karte, mit der gerechnet wird. Umgezogen wird jeder
 * gespeicherte Punkt: Einsatzorte "punkt:x:z", Orte von Baustellen und Bauchronik, Wege, Halte und Wasserstellen
 * laufender Einsätze, angemeldete Ereignisse und Fahrten der Müllabfuhr. Ids (Orte, Bauplätze, Zufallsorte) bleiben,
 * die neue Karte sagt, wo sie jetzt liegen. Danach steht s.lage = 2; ein zweiter Aufruf ändert nichts.
 */
function stadtumbau(R, s) {
  if (!s || s.welt !== "elbe" || (Number(s.lage) || 0) >= STADT_LAGE || R.KARTE_LAGE !== STADT_LAGE) return false
  const zahl = (v) => typeof v === "number" && isFinite(v)
  const ort = (o) => {
    const m = /^punkt:(-?[\d.]+):(-?[\d.]+)$/.exec(o)
    if (!m) return o
    const [x, z] = stadtumbauPunkt(Number(m[1]), Number(m[2]))
    return "punkt:" + Math.round(x * 10) / 10 + ":" + Math.round(z * 10) / 10
  }
  const geh = (v, tiefe) => {
    if (!v || typeof v !== "object" || tiefe > 12) return
    if (Array.isArray(v)) {
      for (let i = 0; i < v.length; i++) {
        const x = v[i]
        if (Array.isArray(x) && x.length === 2 && zahl(x[0]) && zahl(x[1])) v[i] = stadtumbauPunkt(x[0], x[1])
        else if (typeof x === "string") v[i] = x.indexOf("punkt:") === 0 ? ort(x) : x
        else geh(x, tiefe + 1)
      }
      return
    }
    if (zahl(v.x) && zahl(v.z)) {
      const [x, z] = stadtumbauPunkt(v.x, v.z)
      v.x = x
      v.z = z
    }
    for (const k of Object.keys(v)) {
      const x = v[k]
      if (typeof x === "string") {
        if (x.indexOf("punkt:") === 0) v[k] = ort(x)
      } else if (x && typeof x === "object") geh(x, tiefe + 1)
    }
  }
  for (const k of Object.keys(s)) if (s[k] && typeof s[k] === "object") geh(s[k], 0)
  s.lage = STADT_LAGE
  return true
}

/** Gebäude einer Organisation (geraetehaus, dienststelle, werkstatt, bauhof). */
function gebaeudeVon(R, org) {
  return (R.ORGANISATIONEN && R.ORGANISATIONEN[org] && R.ORGANISATIONEN[org].gebaeude) || (org === "polizei" ? "dienststelle" : "geraetehaus")
}

/**
 * Ist die Organisation schon im Spiel? Seit 17.11.2026: wenn die Freischaltreihe ihren Meilenstein (ihr Gebäude bauen)
 * erreicht hat, oder wenn ihr Gebäude schon steht (ältere Stände behalten, was sie gebaut haben). Das Level zählt nicht.
 */
function orgFrei(R, s, org) {
  const o = R.ORGANISATIONEN && R.ORGANISATIONEN[org]
  if (!o || !o.ab_level) return true
  if (((s.gebaeude || {})[o.gebaeude] || 0) >= 1) return true
  const i = reiheIndex(R, "bau:" + o.gebaeude + ":1")
  return i >= 0 ? (Number(s.reihe) || 0) >= i : stufeReicht(R, s, o.ab_level)
}

/**
 * Gibt es die Organisation in dieser Welt schon? Sie ist frei (orgFrei) und ihr Gebäude gehört zur Welt (in Elbe
 * Springs gibt es zum Beispiel noch keine Wachstation der DLRG).
 */
function orgDa(R, s, org) {
  const o = R.ORGANISATIONEN && R.ORGANISATIONEN[org]
  return !o || (orgFrei(R, s, org) && (!o.gebaeude || (s.gebaeude || {})[o.gebaeude] !== undefined))
}

/**
 * Einsatzarten eines Viertels (Feld viertel, seit dem Bahnhof 15.12.2026) gibt es nur in Elbe Springs und nur, solange
 * das Viertel erschlossen ist; vorher entsteht kein Einsatz (auch nicht an einem Ersatzort).
 */
function artViertelOffen(R, s, art) {
  if (!art || !art.viertel) return true
  return s.welt === "elbe" && viertelOffen(R, s, art.viertel)
}

/** Einsatzarten, die man kauft (keine Folgeeinsätze, Großlagen oder Baustellen-Einsätze): Für sie zählt keine Grenze. */
const kaufArt = (a) => Boolean(a) && !a.folge_nur && !a.grosslage && !a.baustelle
/** Grenze einer Einsatzart: nur noch für Großlagen und Baustellen-Einsätze, die von selbst kommen (Stufe der Reihe). */
const artLevelReicht = (R, s, a) => kaufArt(a) || stufeReicht(R, s, a.ab_level)

/**
 * Was der nächste 5-Sterne-Tag freischaltet: die Einsatzart des nächsten Schritts der Freischaltreihe, oder nichts,
 * wenn davor ein Meilenstein (Gebäude bauen) steht oder die Reihe zu Ende ist. Als Liste wie früher (für Tests).
 */
function freischaltKandidaten(R, s) {
  const L = R.FREISCHALTREIHE || []
  let i = Math.max(0, Math.floor(Number(s.reihe) || 0))
  while (i < L.length && schrittErledigt(s, L[i], R)) i++
  const x = L[i]
  return x && x.art ? [x.art] : []
}

/**
 * Einsatzarten kosten seit dem 16.11.2026 nichts. Was vorher für Einsatzarten bezahlt wurde, kommt einmal zurück
 * (Wunsch von Alex): alle Käufe "einsatzart:<id>" im Kaufbuch seit dem Neustart in Elbe Springs (davor hat der Neustart
 * schon alles erstattet), sofern die Einsatzart noch aktiv ist. Die Gutschrift steht als negative Ausgabe im Kaufbuch;
 * auf dem Server rechnet das Kaufbuch sie beim nächsten Speichern des Spielstands an, auf dem Handy lokal.ts.
 */
function erstatteEinsatzarten(R, s, jetzt) {
  if (!R.EINSATZARTEN_KOSTENLOS || s.einsatzarten_erstattet) return
  const ab = s.neustart && s.neustart.zeit ? s.neustart.zeit : 0
  let betrag = 0
  for (const a of s.ausgaben || []) {
    const m = /^einsatzart:(.+)$/.exec(String(a.text || ""))
    if (m && a.betrag > 0 && a.zeit > ab && s.einsatzarten[m[1]]) betrag += a.betrag
  }
  s.einsatzarten_erstattet = { zeit: jetzt, betrag }
  if (betrag) s.ausgaben.push({ zeit: jetzt, betrag: -betrag, text: "erstattung:einsatzarten" })
}

/**
 * Merkt im Stand, was als Nächstes kommt (für die App). naechste_freischaltung: Einsatzart, die der nächste 5-Sterne-Tag
 * freischaltet (null, wenn ein Meilenstein davor steht; so zeigen ältere Apps nichts Falsches). naechster_schritt: der
 * nächste Schritt der Reihe mit Nummer, Art (einsatz, grosslage, bau), Guthaben und bei einem Meilenstein der Einsatz danach.
 */
function naechsteFreischaltung(R, s) {
  s.naechste_freischaltung = freischaltKandidaten(R, s)[0] || null
  // Am Ende der Reihe kommt nichts mehr, dann wartet auch nichts
  s.wartet_auf_lauf = !R.FREISCHALTREIHE || s.reihe < R.FREISCHALTREIHE.length ? wartetAufLauf(R, s) : null
  const L = R.FREISCHALTREIHE
  if (!L) return
  s.stufe = stufeVon(R, s)
  const x = L[s.reihe]
  if (!x) {
    s.naechster_schritt = null
    return
  }
  const typ = x.art ? (x.grosslage ? "grosslage" : "einsatz") : x.viertel ? "viertel" : x.bau ? "bau" : "kraefte"
  const n = { nr: x.nr, von: L.length, id: x.id, typ, name: x.name, guthaben: s.freischalt_guthaben || 0 }
  if (x.org) n.org = x.org
  if (x.art) n.art = x.art
  if (x.bau) {
    n.gebaeude = x.bau
    n.stufe = x.stufe
  }
  if (x.kraefte) {
    n.kraefte = x.kraefte
    n.kraefte_jetzt = mitglieder(s, x.org)
    // Reicht der Platz im Gerätehaus nicht, ist der Ausbau der nächste Schritt (keine Sackgasse, 11.12.2026)
    const max = x.org === "feuerwehr" ? mitgliederPlatz(R, s) : null
    if (max !== null) {
      n.platz = max
      const st = x.kraefte > max ? platzStufe(R, s, x.kraefte) : null
      if (st) n.erst_ausbauen = { gebaeude: "geraetehaus", stufe: st.stufe, name: st.name, platz: st.platz }
    }
  }
  if (x.viertel) {
    n.viertel = x.viertel
    n.preis = preis(R, R.VIERTEL[x.viertel].preis)
  }
  if (!x.art) {
    const danach = L.slice(s.reihe + 1).find((y) => y.art && !schrittErledigt(s, y, R))
    if (danach) n.danach = danach.art
  }
  s.naechster_schritt = n
}

/**
 * Früher kamen Großlagen ab Level 30 von selbst. Seit 17.11.2026 stehen sie am Ende der Freischaltreihe und werden dort
 * an 5-Sterne-Tagen freigeschaltet (reiheWeiter, tagesabschluss). Was schon aktiv ist, bleibt aktiv.
 */
function levelFreischalten(R, s, jetzt) {
  viertelFelder(R, s)
  reiheWeiter(R, s, jetzt || s.bis)
}

/** Standort einer Organisation: Ort der aktuellen Gebäudestufe (z. B. RTW-Stellplatz am Feuerwehrhaus) oder GEBAEUDE_ORT. */
function standortVon(R, s, org) {
  const geb = gebaeudeVon(R, org)
  const st = R.GEBAEUDE[geb] && R.GEBAEUDE[geb][s.gebaeude[geb] || 0]
  const id = (st && st.ort) || (R.GEBAEUDE_ORT && R.GEBAEUDE_ORT[geb]) || "feuerwehrhaus"
  return R.ORTE[id] || R.ORTE.feuerwehrhaus
}

/** Personen einer Organisation, auch in Häusern, die noch gebaut werden (für Stellen). */
function orgZahl(s, org) {
  return s.personal.filter((p) => p.org === org).length + (s.baustellen || []).filter((b) => b.bewohner && b.bewohner.org === org).length
}

/**
 * Wer bringt den Notarzt? Eigenes NEF (mit Notarztvertrag, freiem Fahrzeug und Fahrer), tagsüber der
 * Rettungshubschrauber, sonst der Notarzt aus der Stadt. Gibt {quelle, name, eintreffen, fahrzeug?, fahrer?} zurück.
 */
function notarztPlan(R, s, e, alarm, besetzt) {
  const art = R.EINSATZARTEN[e.art]
  const Rt = R.RETTUNG
  if (!art.notarzt || !Rt) return null
  const ort = punktVon(R, s, e.ort)
  const wahl = []
  if (ausbauEffekt(R, s, "notarzt") > 0) {
    const nef = s.fahrzeuge.find((f) => R.FAHRZEUGE[f.typ].nef && frei(f, alarm) && besetzt.indexOf(f.id) < 0)
    const fahrer = nef && s.personal.find((p) => besetzt.indexOf(p.id) < 0 && einsatzbereitFuer(R, p, "rettungsdienst", alarm, s) && hatLehrgang(p, R.FAHRZEUGE[nef.typ].fahrer, alarm))
    if (nef && fahrer) {
      const tempo = (R.FAHRZEUGE[nef.typ].tempo_kmh / 3.6) * R.ZEITEN.sonderrechte_tempo
      const weg = strassenweg(R, standortVon(R, s, "rettungsdienst"), ort)
      const eintreffen = alarm + (R.ORGANISATIONEN.rettungsdienst.reaktion_s + R.ZEITEN.ausruecken_s) * 1000 + Math.round(((weg * R.METER_JE_EINHEIT) / tempo) * 1000)
      wahl.push({ quelle: "nef", name: "Notarzt mit dem eigenen NEF", eintreffen, fahrzeug: nef.id, fahrer: fahrer.id })
    }
  }
  if (!dunkel(R, alarm)) wahl.push({ quelle: "rth", name: Rt.rth_name, eintreffen: alarm + Math.round((Rt.rth_min + ausbauEffekt(R, s, "rth_min")) * MIN) })
  wahl.push({ quelle: "stadt", name: "Notarzt aus der Stadt", eintreffen: alarm + Rt.notarzt_stadt_min * MIN })
  wahl.sort((a, b) => a.eintreffen - b.eintreffen)
  return wahl[0]
}

/** Kann das DRK verpflegen? Feldküche mit Zugfahrzeug frei und jemand mit Verpflegungsausbildung, der nicht schon mitfährt. */
function drkVerpflegung(R, s, t, schon) {
  if (!orgFrei(R, s, "drk")) return false
  const ids = schon.map((p) => p.id)
  const kueche = s.fahrzeuge.find((f) => f.typ === "feldkueche" && frei(f, t))
  const zug = kueche && s.fahrzeuge.find((f) => (R.FAHRZEUGE.feldkueche.voraussetzung_fahrzeug || []).indexOf(f.typ) >= 0 && frei(f, t))
  return Boolean(zug && s.personal.some((p) => ids.indexOf(p.id) < 0 && einsatzbereitFuer(R, p, "drk", t, s) && hatLehrgang(p, "verpflegungshelfer", t)))
}

/** Wiederherstellung des Fahrzeugs nach dem Transport (Desinfizieren, Auffüllen), in ms. */
function wiederherstellungMs(R, s, art, leute, t) {
  let min = R.RETTUNG.wiederherstellung_min * ausbauFaktor(R, s, "wiederherstellung_faktor")
  if (art.infektion) min *= R.RETTUNG.infektion_faktor * (leute.some((p) => hatLehrgang(p, "desinfektor", t)) ? 0.5 : 1)
  return Math.round(min * MIN)
}

/** Ein öffentlicher Defibrillator in der Nähe der Einsatzstelle? */
function aedInDerNaehe(R, s, ort) {
  for (const id of s.ausbau) {
    const e = R.AUSBAU[id] && R.AUSBAU[id].effekt
    const o = e && e.aed_ort && R.ORTE[e.aed_ort]
    if (o && luftlinie(o, ort) <= R.RETTUNG.aed_umkreis) return true
  }
  return false
}

/**
 * Wie es dem Patienten geht (kein Tod im Spiel): Minuten vom Notruf bis zur Versorgung, Erste Hilfe davor zählt zur
 * Hälfte, bei Reanimation helfen Telefonreanimation und ein Defibrillator in der Nähe.
 */
function patientErgebnis(R, s, e) {
  const art = R.EINSATZARTEN[e.art]
  const Rt = R.RETTUNG
  const pl = e.plan
  const notruf = e.notruf || e.meldung
  let versorgt = pl.eintreffen
  if (pl.notarzt && pl.notarzt.eintreffen < versorgt) versorgt = pl.notarzt.eintreffen
  let ohne = (versorgt - notruf) / MIN
  const hilfen = []
  if (e.erste_hilfe && e.erste_hilfe < versorgt) {
    ohne -= (Rt.erste_hilfe_anteil * (versorgt - e.erste_hilfe)) / MIN
    hilfen.push("Erste Hilfe vor Ort")
  }
  if (art.reanimation && ausbauEffekt(R, s, "telefonreanimation") > 0) {
    ohne -= Rt.telefon_bonus_min
    hilfen.push("Telefonreanimation")
  }
  if (art.reanimation && aedInDerNaehe(R, s, punktVon(R, s, e.ort))) {
    ohne -= Rt.aed_bonus_min
    hilfen.push("Defibrillator in der Nähe")
  }
  ohne = Math.max(0, ohne)
  const grenzen = Rt.patient[art.patient] || Rt.patient.gelb
  const ergebnis = ohne <= grenzen[0] ? "stabil" : ohne <= grenzen[1] ? "verzoegert" : "verschlechtert"
  const text = { stabil: "stabil übergeben", verzoegert: "mit Verzögerung übergeben", verschlechtert: "Zustand hat sich verschlechtert" }[ergebnis]
  return { dringlichkeit: art.patient, ergebnis, text, minuten: Math.round(ohne * 10) / 10, hilfen }
}

/** Glätte und Schnee wirken auf gestreuten Straßen wie Nässe (Winterdienst des Bauhofs). */
function wetterGestreut(s, w, t) {
  return (w === "glaette" || w === "schnee") && s.gestreut_bis && t < s.gestreut_bis ? "nass" : w
}

/** Offene Einsätze, die eine Straße blockieren (Panne, Bergung, Reinigung), und Müllautos nahe einem der Punkte. */
function sperrungenAmWeg(R, s, punkte, t, ohne) {
  const r = R.BAU.verkehr.radius
  const aus = []
  for (const x of s.laufend) {
    const a = R.EINSATZARTEN[x.art]
    if (!a || !a.sperrt || x.id === ohne || x.meldung > t || t >= (x.ende || x.verfall)) continue
    const p = punktVon(R, s, x.ort)
    if (p && punkte.some((q) => q && luftlinie(q, p) <= r)) aus.push({ name: a.name, ort: p })
  }
  for (const p of muellautosBei(s, t)) if (punkte.some((q) => q && luftlinie(q, p) <= r)) aus.push({ name: "Müllauto", ort: p })
  return aus
}

/** Wo steht oder fährt das Müllauto einer Abfuhr zum Zeitpunkt t? null vor dem Start und nach der Ankunft. */
function muellautoPunkt(plan, t) {
  if (!plan || t < plan.start || t >= plan.ende) return null
  for (const h of plan.halte || []) if (h.an <= t && t < h.ab) return { x: h.x, z: h.z }
  for (const w of plan.wege || []) {
    if (!(w.ab <= t && t < w.an)) continue
    const punkte = w.punkte.map((q) => ({ x: q[0], z: q[1] }))
    return punktAufLinie(punkte, (linienLaenge(punkte) * (t - w.ab)) / Math.max(1, w.an - w.ab))
  }
  return null
}

/** Alle Müllautos, die gerade in der Stadt unterwegs sind (aus stand.muell, geplant von muell.js). */
function muellautosBei(s, t) {
  const aus = []
  for (const T of Object.values((s.muell && s.muell.termine) || {})) {
    const p = T.abfuhr ? muellautoPunkt(T.abfuhr, t) : null
    if (p) aus.push(p)
  }
  return aus
}

function bauPhasen(R, b) {
  if (b.phasen && R.BAU["phasen_" + b.phasen]) return R.BAU["phasen_" + b.phasen]
  return b.klein ? R.BAU.phasen_klein : R.BAU.phasen
}

/** Phase einer Baustelle zum Zeitpunkt t (null: noch nicht begonnen oder fertig). */
function bauPhase(R, b, t) {
  if (t < b.start || t >= b.ende) return null
  const anteil = (t - b.start) / Math.max(1, b.ende - b.start)
  let summe = 0
  for (const ph of bauPhasen(R, b)) {
    summe += ph.anteil
    if (anteil < summe) return ph
  }
  const alle = bauPhasen(R, b)
  return alle[alle.length - 1]
}

/** Wird am Gerätehaus bzw. an der Dienststelle gebaut (Behelfsbetrieb)? Abnahme und kleine Ausbauten zählen nicht. */
function behelfAktiv(R, s, gebaeude, t) {
  return (s.baustellen || []).some((b) => {
    const am = (b.art === "gebaeude" && b.ziel === gebaeude) || (b.art === "ausbau" && !b.klein && R.AUSBAU[b.ziel] && R.AUSBAU[b.ziel].gebaeude === gebaeude)
    const ph = am && bauPhase(R, b, t)
    return Boolean(ph && ph.id !== "abnahme")
  })
}

/** Baustellen in lauten Phasen nahe einem der Punkte (Baustellenampel, Baufahrzeuge auf der Straße). */
function baustellenAmWeg(R, s, punkte, t) {
  const r = R.BAU.verkehr.radius
  return (s.baustellen || []).filter((b) => {
    const ph = bauPhase(R, b, t)
    return ph && ph.laut && punkte.some((p) => p && luftlinie(p, b.ort) <= r)
  })
}

/**
 * Hindernisse direkt an einer Route (Punktfolge): Baustellen in lauten Phasen und offene Einsätze, die die Straße
 * sperren (Panne, Unfall). Zu Fuß und mit dem Rad wird davor gewartet, mit dem Auto vorsichtig vorbeigefahren.
 * Am Ziel selbst zählt nichts (eine Baustelle am Gerätehaus hat ihren eigenen Behelfsbetrieb).
 */
function hindernisseAmWeg(R, s, route, t) {
  const r = R.BAU.verkehr.weg_radius || 12
  const ziel = route[route.length - 1]
  const aus = []
  const nimm = (p, name) => {
    if (p && luftlinie(p, ziel) > 4 && abstandZurLinie(p, route) <= r) aus.push({ x: p.x, z: p.z, name })
  }
  for (const b of s.baustellen || []) {
    const ph = bauPhase(R, b, t)
    if (ph && ph.laut) nimm(b.ort, "Baustelle")
  }
  for (const x of s.laufend) {
    const a = R.EINSATZARTEN[x.art]
    if (a && a.sperrt && x.meldung <= t && t < (x.ende || x.verfall)) nimm(punktVon(R, s, x.ort), a.name)
  }
  for (const p of muellautosBei(s, t)) nimm(p, "Müllauto")
  return aus
}

/** Neue Baustelle anlegen; die Baufirma hat R.BAU.parallel_max Kolonnen, weitere Aufträge warten. */
function beginneBau(R, s, jetzt, b) {
  bauFelder(s)
  const kolonnen = []
  for (let i = 0; i < R.BAU.parallel_max; i++) kolonnen.push(jetzt)
  for (const x of s.baustellen.slice().sort((p, q) => p.start - q.start)) {
    let i = 0
    for (let k = 1; k < kolonnen.length; k++) if (kolonnen[k] < kolonnen[i]) i = k
    kolonnen[i] = Math.max(kolonnen[i], x.ende)
  }
  const start = Math.max(jetzt, Math.min.apply(null, kolonnen))
  s.zaehler += 1
  const neu = Object.assign({ id: "b" + s.zaehler, start, ende: start + Math.round(b.bauzeit_h * STD), gekauft: jetzt, wetter_geprueft: false, verzug_ms: 0 }, b)
  delete neu.bauzeit_h
  s.baustellen.push(neu)
  // Baustellen-Einsätze werden mit der ersten Baustelle aktiv
  for (const [id, a] of Object.entries(R.EINSATZARTEN)) if (a.baustelle && !s.einsatzarten[id] && stufeReicht(R, s, a.ab_level)) aktiviereArt(R, s, id, start)
  return neu
}

/** Ist am Ziel schon eine Baustelle offen? */
function imBau(s, art, ziel) {
  return (s.baustellen || []).some((b) => b.art === art && b.ziel === ziel)
}

/** Baustelle fertig: Wirkung eintragen, in die Bauchronik übernehmen. */
function fertigstellen(R, s, b, t) {
  if (b.art === "gebaeude") s.gebaeude[b.ziel] = b.stufe
  else if (b.art === "ausbau") {
    if (s.ausbau.indexOf(b.ziel) < 0) s.ausbau.push(b.ziel)
  } else if (b.art === "haus") {
    const h = s.haeuser.find((x) => x.id === b.ziel)
    if (h) {
      h.im_bau = false
      const bw = b.bewohner || { org: "feuerwehr", beruf: "frei" }
      const p = neuePerson(s, bw.org, h.id, t, bw)
      // Nach dem Neustart in Elbe Springs ziehen die Bekannten aus dem Dorf als Erste wieder ein
      const wer = (s.rueckkehrer || []).shift()
      if (wer) {
        p.name = wer.name
        p.anrede = wer.anrede || ""
      }
      s.personal.push(p)
    }
  } else if (b.art === "haus_ausbau") {
    const h = s.haeuser.find((x) => x.id === b.ziel)
    const a = R.HAUS_AUSBAU[b.ausbau]
    if (h && a) {
      if (h.ausbau.indexOf(b.ausbau) < 0) h.ausbau.push(b.ausbau)
      const bw = b.bewohner || { org: "feuerwehr", beruf: "frei" }
      for (let i = 0; i < (a.bewohner || 0); i++) s.personal.push(neuePerson(s, bw.org, h.id, t, bw))
    }
  } else if (b.art === "neubaugebiet") {
    if (s.neubaugebiete.indexOf(b.ziel) < 0) s.neubaugebiete.push(b.ziel)
  }
  s.baustellen = s.baustellen.filter((x) => x !== b)
  s.bauchronik.push({ id: b.id, art: b.art, ziel: b.ziel, name: b.name, ort: b.ort, start: b.start, fertig: t, verzug_ms: b.verzug_ms })
  if (s.bauchronik.length > 30) s.bauchronik = s.bauchronik.slice(-30)
}

/** Einmal am Ende: Zeit, die bei schlechtem Wetter verloren ging, wird angehängt (stündlich abgetastet). */
function wetterVerzug(R, b, wetter) {
  let verlust = 0
  for (let t = b.start; t < b.ende; t += STD) verlust += (R.BAU.wetter_verzug[wetter(t)] || 0) * Math.min(STD, b.ende - t)
  return Math.round(verlust)
}

// ---------- Ausrüstung und Licht ----------

/** Wirkung der persönlichen Ausrüstung einer Person: Werte der jeweils gekauften Stufe, fehlende Werte neutral. */
function psaEffekt(R, p, org) {
  const tabelle = (org || p.org) === "polizei" ? R.PSA_POLIZEI : R.PSA_FEUERWEHR
  const e = { tempo: 1, stolpern: 0, arbeit: 1, arbeit_th: 1, nacht: 0, umziehen_s: 0, reaktion_s: 0 }
  for (const [teil, stufen] of Object.entries(tabelle || {})) {
    const st = stufen[Math.min(stufen.length - 1, (p.psa && p.psa[teil]) || 0)]
    const w = (st && st.effekt) || {}
    if (w.tempo !== undefined) e.tempo *= w.tempo
    if (w.stolpern !== undefined) e.stolpern += w.stolpern
    if (w.arbeit !== undefined) e.arbeit *= w.arbeit
    if (w.arbeit_th !== undefined) e.arbeit_th *= w.arbeit_th
    if (w.nacht !== undefined) e.nacht = Math.max(e.nacht, w.nacht)
    if (w.umziehen_s !== undefined) e.umziehen_s += w.umziehen_s
    if (w.reaktion_s !== undefined) e.reaktion_s += w.reaktion_s
  }
  // Fitness: schneller zu Fuß und bei der Arbeit (bei Startfitness neutral)
  e.tempo *= fitnessTempo(R, p)
  e.arbeit *= fitnessArbeit(R, p)
  return e
}

/** Ausrüstung eines Trupps: der Langsamste und Unsicherste bestimmen den Weg, die Arbeit im Mittel. */
function truppEffekt(R, leute, org) {
  const alle = leute.map((p) => psaEffekt(R, p, org))
  const mittel = (k) => alle.reduce((n, x) => n + x[k], 0) / Math.max(1, alle.length)
  return {
    tempo: Math.min.apply(null, alle.map((x) => x.tempo).concat([1])),
    stolpern: Math.max.apply(null, alle.map((x) => x.stolpern).concat([0])),
    arbeit: mittel("arbeit"),
    arbeit_th: mittel("arbeit_th"),
    nacht: Math.min.apply(null, alle.map((x) => x.nacht).concat([alle.length ? 1 : 0])),
  }
}

/** Ist es zum Zeitpunkt dunkel (Ortszeit, Sonnenzeiten je Monat)? */
function dunkel(R, t) {
  const z = ortszeit(t)
  const h = z.stunde + (z.minute || 0) / 60
  const sonne = (R.SONNE || [])[z.monat - 1]
  return sonne ? h < sonne[0] || h >= sonne[1] : false
}

/** Licht an der Einsatzstelle (0 bis 1): Flutlicht, Taschenlampen je Person oder Helmlampen bei allen. */
function licht(R, bestand, leute, trupp) {
  let l = trupp.nacht
  for (const [id, n] of Object.entries(bestand)) {
    const g = R.GERAETE[id]
    if (!g || !g.effekt || !g.effekt.nacht || !n) continue
    // Taschenlampen helfen erst, wenn jede Person eine hat
    const voll = g.effekt.nacht >= 1 ? true : n >= leute
    if (voll) l = Math.max(l, g.effekt.nacht)
  }
  return Math.min(1, l)
}

/**
 * Weg einer Einsatzkraft von zu Hause (in der Arbeitszeit vom Arbeitsplatz) zum Gerätehaus: zu Fuß und mit dem Rad
 * auf dem Gehweg, mit dem Auto auf der Straße. Gewählt wird, was am schnellsten ist. Liefert die Zeitpunkte für die
 * Darstellung: los (aus dem Haus), da (am Gerätehaus), halt (Hindernisse am Weg mit Wartezeit), umgezogen.
 */
function heimweg(R, s, p, alarm, wetter) {
  // In Bereitschaft am Gerätehaus (kam zu einem anderen Alarm und fuhr nicht mit): umgezogen, sitzt gleich auf; wer noch
  // auf dem Weg dorthin ist, ist fertig, sobald er ankommt (GLEICHZEITIG, 02.12.2026)
  const fw = amGeraetehaus(R, p, alarm)
  if (fw) return { umgezogen: Math.max(fw.ab, alarm + R.GLEICHZEITIG.bereitschaft_s * 1000), weg: null, bereitschaft: true }
  const haus = s.haeuser.find((h) => h.id === p.haus)
  const beruf = R.BERUFE[p.beruf] || {}
  const ag = beruf.arbeitgeber && R.ARBEITGEBER[p.arbeitgeber]
  // In der Arbeitszeit kommt, wer im Dorf arbeitet, vom Arbeitsplatz und muss erst die Arbeit unterbrechen
  const vonArbeit = Boolean(ag && R.ORTE[ag.ort] && inArbeitszeit(R, alarm))
  // Gerätehausbesetzung bei Unwetter: Wer nicht arbeitet, wartet schon am Gerätehaus
  const bereit = !vonArbeit && unwetterBereitschaft(R, s, alarm)
  let start = bereit ? R.ORTE.feuerwehrhaus : vonArbeit ? R.ORTE[ag.ort] : haus ? bauplatz(R, haus.bauplatz) : R.ORTE.feuerwehrhaus
  // Noch auf dem Heimweg vom letzten Einsatz: dreht um und kommt von dort, mit dem Rad oder Auto, auf dem sie oder er sitzt
  const rueck = !vonArbeit && !bereit && haus ? aufDemHeimweg(R, s, p, alarm) : null
  if (rueck) start = rueck.punkt
  const alarmierung = (haus && haus.alarmierung) || "sirene"
  // Mit Sirenenalarm hängt es daran, wie gut die nächste Sirene dort zu hören ist, wo die Person gerade ist
  const grund = bereit ? R.UNWETTER_BEREITSCHAFT.reaktion_s : alarmierung === "sirene" && R.SIRENEN ? sirenenReaktion(R, s, start, alarm) : R.ALARMIERUNG[alarmierung].reaktion_s
  const reaktion = Math.max(5, grund + ausbauEffekt(R, s, "reaktion_s"))
  const wf = R.WETTER[wetter] ? R.WETTER[wetter].tempo : 1
  const ziel = R.ORTE.feuerwehrhaus
  const unterwegs = luftlinie(start, ziel) > 1
  // Zu Fuß und mit dem Rad auf dem Gehweg (mit kurzen Abkürzungen), mit dem Auto über die Straße
  const routen = {}
  const routeFuer = (art) => {
    const k = art === "auto" ? "strasse" : "fuss"
    if (!routen[k]) {
      const punkte = !unterwegs ? [start, ziel] : k === "strasse" ? strassenroute(R, start, ziel) : fussroute(R, start, ziel)
      routen[k] = { m: linienLaenge(punkte) * R.METER_JE_EINHEIT, hindernisse: unterwegs ? hindernisseAmWeg(R, s, punkte, alarm) : [] }
    }
    return routen[k]
  }
  let beste = Infinity
  let wahl = null
  for (const art of rueck ? [rueck.mittel] : (haus && haus.ausbau.length ? haus.ausbau : []).concat(["zu_fuss"])) {
    const a = R.HAUS_AUSBAU[art]
    if (!a || !a.tempo_ms) continue
    let extra = rueck ? 0 : a.extra_s || 0
    if (art === "auto") extra += ausbauEffekt(R, s, "auto_extra_s")
    if (art === "fahrrad" || art === "ebike") extra += ausbauEffekt(R, s, "fahrrad_extra_s")
    if (vonArbeit) extra += beruf.extra_s || 0
    const ft = art === "auto" ? 1 : fitnessTempo(R, p)
    const warten_s = art === "auto" ? R.BAU.verkehr.fahrzeug_s : R.BAU.verkehr.zu_fuss_s
    const rt = routeFuer(art)
    const zeit = rt.m / (a.tempo_ms * wf * ft) + Math.max(0, extra) + rt.hindernisse.length * warten_s
    if (zeit < beste) {
      beste = zeit
      wahl = { art, extra: Math.max(0, extra), warten_s, hindernisse: rt.hindernisse }
    }
  }
  const stufe = R.GEBAEUDE.geraetehaus[s.gebaeude.geraetehaus]
  const behelf = behelfAktiv(R, s, "geraetehaus", alarm) ? R.BAU.behelf.umziehen_s : 0
  const umziehen = Math.max(10, stufe.umziehen_s + ausbauEffekt(R, s, "umziehen_s") + psaEffekt(R, p, "feuerwehr").umziehen_s + behelf)
  const umgezogen = alarm + Math.round((reaktion + beste + umziehen) * 1000)
  if (!unterwegs) return { umgezogen, weg: null }
  const los = alarm + Math.round((reaktion + wahl.extra) * 1000)
  return {
    umgezogen,
    weg: {
      von: { x: start.x, z: start.z },
      mittel: wahl.art,
      los,
      da: alarm + Math.round((reaktion + beste) * 1000),
      halt: wahl.hindernisse.map((h) => ({ x: h.x, z: h.z, s: wahl.warten_s, name: h.name })),
    },
  }
}

/**
 * Bereitschaft am Gerätehaus (p.am_fw = {seit, ab, bis, einsatz}): seit dem Alarm, fertig umgezogen ab `ab`, bis `bis`.
 * Gibt den Eintrag zurück, wenn die Person zum Zeitpunkt t dort ist oder schon auf dem Weg dorthin, sonst null.
 */
function amGeraetehaus(R, p, t) {
  const a = R.GLEICHZEITIG && p.am_fw
  return a && a.seit <= t && t < a.bis ? a : null
}

/**
 * Gleichzeitige Einsätze: Welche anderen Einsätze derselben Organisation binden zum Zeitpunkt t eigene Kräfte (alarmiert
 * oder vor Ort bis zur Einsatzbereitschaft)? Teile derselben Lage (Folgeeinsätze, Großlage) zählen nicht.
 */
function gleichzeitigMit(R, s, e, t) {
  const org = R.EINSATZARTEN[e.art].org
  const lage = (x) => {
    let y = x
    for (let i = 0; i < 5 && y && y.folge_von; i++) y = s.laufend.find((z) => z.id === y.folge_von) || { id: y.folge_von }
    return y ? y.id : x.id
  }
  const meine = lage(e)
  return s.laufend.filter((x) => {
    if (x === e || x.id === e.id || !R.EINSATZARTEN[x.art] || R.EINSATZARTEN[x.art].org !== org) return false
    // Wartende binden niemanden (es fehlt Gerät oder es ist niemand frei): kein Zweitalarm ihretwegen
    if (x.meldung > t || x.wartet || lage(x) === meine) return false
    if (x.status !== "alarmiert" && x.status !== "vor_ort") return false
    return Boolean(x.plan && !x.plan.extern && x.plan.einsatzbereit > t && (x.plan.personen || []).length)
  })
}

/**
 * Übernahme älterer Stände (bis 0.46.11) für gleichzeitige Einsätze, einmal (s.gleichzeitig = 1): Wer nach einem Alarm
 * umsonst am Gerätehaus war und deshalb noch gebunden ist (plan.vergeblich), ist ab jetzt dort in Bereitschaft statt
 * gebunden. Der Gerätewart schaut gleich nach, ob er Reservesätze packen kann. Sonst ändert sich am Stand nichts.
 */
function gleichzeitigUebernehmen(R, s) {
  if (!R.GLEICHZEITIG || s.gleichzeitig >= 1) return
  s.gleichzeitig = 1
  const imEinsatz = {}
  for (const e of s.laufend) for (const x of (e.plan && e.plan.personen) || []) if (e.plan.einsatzbereit > s.bis) imEinsatz[x.id] = true
  for (const e of s.laufend.concat((s.abgeschlossen || []).slice(-50))) {
    for (const v of (e.plan && e.plan.vergeblich) || []) {
      const p = s.personal.find((q) => q.id === v.id)
      if (v.seit !== undefined || !p || imEinsatz[p.id] || p.belegt_bis !== v.bis || !(v.bis > s.bis)) continue
      p.belegt_bis = s.bis
      p.am_fw = { seit: e.plan.alarm, ab: Math.max(e.plan.alarm, v.bis - VERGEBLICH_MS), bis: v.bis, einsatz: e.id }
    }
  }
  gwWecken(s, s.bis)
}

/** Punkt auf einer Linie im Abstand d vom Anfang. */
function punktAufLinie(punkte, d) {
  let rest = Math.max(0, d)
  for (let i = 1; i < punkte.length; i++) {
    const l = luftlinie(punkte[i - 1], punkte[i])
    if (rest <= l) {
      const u = l ? rest / l : 0
      return { x: punkte[i - 1].x + (punkte[i].x - punkte[i - 1].x) * u, z: punkte[i - 1].z + (punkte[i].z - punkte[i - 1].z) * u }
    }
    rest -= l
  }
  const z = punkte[punkte.length - 1]
  return { x: z.x, z: z.z }
}

/**
 * Wer nach einem Einsatz vom Gerätehaus heimgeht (p.zurueck_fw), ist eine Weile unterwegs: ohne Eile
 * (ZEITEN.heimweg_tempo) mit dem Verkehrsmittel, mit dem er kam. Liefert Punkt und Verkehrsmittel zum Zeitpunkt t oder
 * null, wenn die Person schon daheim ist. Die App zeigt denselben Weg.
 */
function aufDemHeimweg(R, s, p, t) {
  const z = p.zurueck_fw
  const haus = s.haeuser.find((h) => h.id === p.haus)
  if (!z || !haus || t < z.ab) return null
  const fw = R.ORTE.feuerwehrhaus
  const daheim = bauplatz(R, haus.bauplatz)
  const a = R.HAUS_AUSBAU[z.mittel] || R.HAUS_AUSBAU.zu_fuss
  const punkte = z.mittel === "auto" ? strassenroute(R, fw, daheim) : fussroute(R, fw, daheim)
  const L = linienLaenge(punkte)
  const dauer = ((L * R.METER_JE_EINHEIT) / (a.tempo_ms * ((R.ZEITEN && R.ZEITEN.heimweg_tempo) || 0.7))) * 1000
  if (t >= z.ab + dauer) return null
  return { mittel: R.HAUS_AUSBAU[z.mittel] ? z.mittel : "zu_fuss", punkt: punktAufLinie(punkte, (L * (t - z.ab)) / dauer), anteil: (t - z.ab) / dauer }
}

/** Gilt gerade eine Unwetterwarnung (stand.bereitschaft, vom Wetterabgleich) und hat die Wehr den Bereitschaftsraum? */
function unwetterBereitschaft(R, s, t) {
  if (!R.UNWETTER_BEREITSCHAFT || !(ausbauEffekt(R, s, "unwetter_bereitschaft") > 0)) return false
  return (s.bereitschaft || []).some((b) => b[0] <= t && t < b[1])
}

function feuerwehrBereit(R, s, p, alarm, wetter) {
  return heimweg(R, s, p, alarm, wetter).umgezogen
}

function hatRueckmeldung(R, s, p) {
  const haus = s.haeuser.find((h) => h.id === p.haus)
  return Boolean(haus && R.ALARMIERUNG[haus.alarmierung] && R.ALARMIERUNG[haus.alarmierung].rueckmeldung)
}

// ---------- Disposition ----------

function teilmengen(liste, max) {
  const ergebnis = [[]]
  for (const x of liste) {
    const n = ergebnis.length
    for (let i = 0; i < n; i++) if (ergebnis[i].length < max) ergebnis.push(ergebnis[i].concat([x]))
  }
  return ergebnis
}

/** Was ein Trupp zu Fuß aus dem Lager mitnimmt: zuerst, was für "mindestens" fehlt, dann für "optimal". */
function tragen(R, art, lager, schon, personen) {
  let platz = personen * TRAGEN_SLOTS_JE_PERSON
  const mit = {}
  const bestand = Object.assign({}, schon)
  const gruppen = (art.mindestens.geraete || []).concat(art.optimal && art.optimal.geraete ? art.optimal.geraete : [])
  for (const g of gruppen) {
    if (!fehlendeGruppen([g], bestand).length) continue
    for (const alt of g) {
      const bedarf = Object.entries(alt)
      const slots = bedarf.reduce((sum, [id, n]) => sum + (R.GERAETE[id] ? R.GERAETE[id].slots * Math.max(0, n - (bestand[id] || 0)) : Infinity), 0)
      // im Lager muss noch liegen, was über den vorhandenen Bestand hinaus gebraucht wird
      const da = bedarf.every(([id, n]) => R.GERAETE[id] && (lager[id] || 0) - (mit[id] || 0) >= Math.max(0, n - (bestand[id] || 0)))
      if (!da || slots > platz) continue
      for (const [id, n] of bedarf) {
        const noch = Math.max(0, n - (bestand[id] || 0))
        mit[id] = (mit[id] || 0) + noch
        bestand[id] = (bestand[id] || 0) + noch
      }
      platz -= slots
      break
    }
  }
  return mit
}

/**
 * Plant den Einsatz: wer rückt mit welchem Fahrzeug aus, wann ist er da, wie lange dauert die Arbeit.
 * Gibt {plan} oder {grund} (warum nicht ausgerückt werden kann) zurück.
 */
/** Bahnhof (0.62.0): Ausbaustufe des Viertels nach der Leiter der App (Karte viertel_stufen), ohne Angabe 0. */
function bahnStufe(R) {
  return (R.VIERTEL_STUFEN && R.VIERTEL_STUFEN.bahnhof) || 0
}

/** Fährt in dieser Stadt die Bahn? Nur in Elbe Springs mit erschlossenem Viertel Bahnhof. */
function bahnAktiv(R, s) {
  return Boolean(R.BAHN && s.welt === "elbe" && R.VIERTEL && R.VIERTEL.bahnhof && viertelOffen(R, s, "bahnhof"))
}

/**
 * Zeitfenster (Sekunden des Tages, Ortszeit), in denen die Schranke am Bahnübergang zu ist: vor_s vor bis nach_s nach
 * jeder Durchfahrt nach Fahrplan. Regionalbahn stündlich, ab Stufe halbstunde_ab_stufe halbstündlich, dazu Güterzüge.
 * Dieselben Zeiten fährt die App (app/src/stadt/bahn.ts).
 */
function schrankenFenster(R) {
  const B = R.BAHN
  const S = B.schranke
  const halb = bahnStufe(R) >= B.fahrplan.halbstunde_ab_stufe
  const f = []
  for (let h = 0; h < 24; h++)
    for (const z of B.fahrplan.rb)
      for (const plus of halb ? [0, 1800] : [0]) {
        const t = h * 3600 + ((z.bue_s + plus) % 3600)
        f.push([t - S.vor_s, t + S.nach_s.rb])
      }
  for (const z of B.fahrplan.gueter) f.push([z.bue_s - S.vor_s, z.bue_s + S.nach_s.gueter])
  return f
}

/** Ab wann ist die Schranke offen, wenn man um t (ms) am Bahnübergang ankommt? t selbst, wenn sie offen ist. */
function schrankeOffenAb(R, t) {
  const f = schrankenFenster(R)
  const tag = 86400 * 1000
  let jetzt = t
  for (let n = 0; n < 6; n++) {
    const anfang = jetzt - ((jetzt + ortsversatz(jetzt)) % tag)
    let weiter = false
    for (const [a, b] of f)
      for (const d of [-1, 0, 1]) {
        const von = anfang + (a + d * 86400) * 1000
        const bis = anfang + (b + d * 86400) * 1000
        if (jetzt >= von && jetzt < bis) {
          jetzt = bis
          weiter = true
        }
      }
    if (!weiter) break
  }
  return jetzt
}

/**
 * Kreuzt eine Route die Bahn an einem Bahnübergang (Karte bahnuebergaenge)? Anteil des Wegs bis dorthin (0..1) oder null.
 * Gezählt wird nur, wer über das Gleis fährt; wer nur bis an den Übergang kommt, wartet nicht.
 */
function bahnKreuzung(R, punkte) {
  const bue = R.BAHNUEBERGAENGE || []
  if (!bue.length || punkte.length < 2) return null
  let gesamt = 0
  for (let i = 1; i < punkte.length; i++) gesamt += luftlinie(punkte[i - 1], punkte[i])
  if (gesamt <= 0) return null
  const seite = (p, b) => (p.z < b.z - 1e-9 ? -1 : p.z > b.z + 1e-9 ? 1 : 0)
  let bis = 0
  for (let i = 1; i < punkte.length; i++) {
    const p = punkte[i - 1]
    const q = punkte[i]
    const l = luftlinie(p, q)
    for (const b of bue) {
      const sp = seite(p, b)
      if (!sp || seite(q, b) === sp) continue
      const t = (b.z - p.z) / (q.z - p.z)
      const x = p.x + (q.x - p.x) * t
      // Über das Gleis: Danach liegt die Route auf der anderen Seite (ein Knoten genau auf dem Gleis zählt mit)
      if (Math.abs(x - b.x) <= 1.2 && punkte.slice(i).some((r) => seite(r, b) === -sp)) return (bis + l * t) / gesamt
    }
    bis += l
  }
  return null
}

/**
 * Freigabe-Phase an der Bahn (art.freigabe): Erst wenn die Strecke gesperrt ist (sperren) oder der Bahnstrom aus und
 * geerdet ist (erden), darf gearbeitet werden. Erden macht der Notfallmanager der Bahn (Anfahrt, ab Stufe 3 vom
 * Stützpunkt im Stellwerk); ab erden_feuerwehr_ab_stufe hat die Feuerwehr eigene Erdungsausrüstung und erdet selbst,
 * sobald abgeschaltet ist und sie da ist. Gibt die Zeiten zurück oder null.
 */
function bahnFreigabe(R, s, art, alarm, eintreffen) {
  const B = R.BAHN
  if (!art.freigabe || !B) return null
  if (art.freigabe === "sperren") return { art: "sperren", frei: alarm + B.sperren_min * MIN, durch: "fahrdienstleitung", text: "Warten auf die Freigabe: Strecke gesperrt" }
  const stufe = bahnStufe(R)
  const N = B.notfallmanager
  const notfallmanager = alarm + (stufe >= N.stuetzpunkt_ab_stufe ? N.stuetzpunkt_min : N.anfahrt_min) * MIN
  const abgeschaltet = alarm + B.abschalten_min * MIN
  let frei = Math.max(abgeschaltet, notfallmanager) + B.erden_min * MIN
  let durch = "notfallmanager"
  if (art.org === "feuerwehr" && stufe >= B.erden_feuerwehr_ab_stufe) {
    const selbst = Math.max(abgeschaltet, eintreffen) + B.erden_feuerwehr_min * MIN
    if (selbst < frei) {
      frei = selbst
      durch = "feuerwehr"
    }
  }
  return { art: "erden", abgeschaltet, notfallmanager, frei, durch, text: "Warten auf die Freigabe: Bahnstrom aus und geerdet" }
}

function plane(R, s, e, alarm, umwelt) {
  const art = R.EINSATZARTEN[e.art]
  const org = art.org
  const wetter = e.wetter
  const wf = R.WETTER[wetter] ? R.WETTER[wetter].tempo : 1
  const ort = punktVon(R, s, e.ort)
  const geb = gebaeudeVon(R, org)
  const basis = standortVon(R, s, org)
  const personen = s.personal.filter((p) => einsatzbereitFuer(R, p, org, alarm, s))
  if (!personen.length) return externerPlan(R, s, e, alarm) || { grund: org === "polizei" ? "Keine Beamtin und kein Beamter verfügbar." : org === "feuerwehr" ? "Keine Einsatzkraft verfügbar." : "Niemand im Dienst." }

  // Bereitschaftszeit je Person: Feuerwehr von zu Hause, alle anderen sind an ihrem Gebäude im Dienst
  const reaktionS = (p) =>
    org === "polizei"
      ? POLIZEI_REAKTION_S + psaEffekt(R, p, "polizei").reaktion_s + (behelfAktiv(R, s, "dienststelle", alarm) ? R.BAU.behelf.reaktion_s : 0)
      : org === "dlrg" && aufWache(R, s, p, alarm)
        ? R.WACHDIENST.reaktion_s
        : ((R.ORGANISATIONEN && R.ORGANISATIONEN[org] && R.ORGANISATIONEN[org].reaktion_s) || 120) + (behelfAktiv(R, s, geb, alarm) ? R.BAU.behelf.reaktion_s : 0)
  const bereit = personen
    .map((p) => {
      if (org !== "feuerwehr") return { p, t: alarm + reaktionS(p) * 1000 }
      const h = heimweg(R, s, p, alarm, wetter)
      return h.bereitschaft ? { p, t: h.umgezogen, weg: h.weg, bereitschaft: true } : { p, t: h.umgezogen, weg: h.weg }
    })
    .sort((a, b) => a.t - b.t || (a.p.id < b.p.id ? -1 : 1))
  // Gleichzeitige Einsätze: Der Gerätewart lässt anderen den Vortritt, wenn genug andere kaum später fertig sind, und
  // bleibt am Gerätehaus, um für den nächsten Alarm umzupacken (die Reihenfolge zählt nur für die Auswahl)
  if (R.GLEICHZEITIG && org === "feuerwehr" && s.geraetewart) {
    const gwIds = geraetewarte(R, s).map((p) => p.id)
    const andere = bereit.filter((b) => gwIds.indexOf(b.p.id) < 0).length
    const ziel = Math.max((art.mindestens || {}).personen || 1, (art.optimal || {}).personen || 0)
    if (andere >= ziel) {
      const nach = R.GLEICHZEITIG.gw_nachrang_s * 1000
      const rang = (b) => b.t + (gwIds.indexOf(b.p.id) >= 0 ? nach : 0)
      bereit.sort((a, b) => rang(a) - rang(b) || a.t - b.t || (a.p.id < b.p.id ? -1 : 1))
    }
  }

  const fahrzeuge = s.fahrzeuge.filter((f) => R.FAHRZEUGE[f.typ].org === org && frei(f, alarm))
  const lager = bestandVon(s, "lager:" + org, s.lager[org] || {}, alarm)
  const falschparker = org === "feuerwehr" && s.laufend.some((x) => x.art === "p_falschparker" && x.status !== "abgeschlossen" && x.meldung <= alarm && !(x.plan && x.plan.arbeit_ende <= alarm) && !(x.umgesetzt && x.umgesetzt <= alarm))
  const zf = falschparker ? R.EINSATZARTEN.p_falschparker.wirkung.fahrzeit_faktor : 1
  const behelfAus = org === "feuerwehr" && behelfAktiv(R, s, "geraetehaus", alarm) ? R.BAU.behelf.ausruecken_s : 0
  const ausruecken = Math.max(0, R.ZEITEN.ausruecken_s + ausbauEffekt(R, s, "ausruecken_s") + (org === "rettungsdienst" ? ausbauEffekt(R, s, "rd_ausruecken_s") : 0) + behelfAus) * 1000
  const amWeg = baustellenAmWeg(R, s, [basis, ort], alarm).concat(sperrungenAmWeg(R, s, [basis, ort], alarm, e.id)).slice(0, 2)
  // Bahnübergang auf dem Weg (Bahnhof, 0.62.0): Anteil der Strecke bis zur Schranke, sonst null
  const bahnUe = bahnAktiv(R, s) ? bahnKreuzung(R, strassenroute(R, basis, ort)) : null
  // Gerätewart, der beim Alarm umpacken kann (nur Feuerwehr)
  const gw = org === "feuerwehr" && s.geraetewart ? gwAmAlarm(R, s, alarm) : null
  const mind = art.mindestens || {}
  const opt = art.optimal || {}
  // Vorprüfung: Fehlt Gerät sogar mit allen freien Fahrzeugen und dem ganzen Lager, hilft keine Auswahl (spart die
  // Suche über alle Kombinationen, etwa wenn ein Einsatz einen Tag lang auf das Ölbindemittel wartet)
  if ((mind.geraete || []).length) {
    const alles = {}
    for (const f of fahrzeuge) addiere(alles, bestandVon(s, f.id, f.beladung, alarm))
    addiere(alles, merkmale(R, fahrzeuge.filter((f) => !R.FAHRZEUGE[f.typ].gezogen && !R.FAHRZEUGE[f.typ].anhaenger && R.FAHRZEUGE[f.typ].tempo_kmh > 6)))
    addiere(alles, lager)
    const fehlt = fehlendeGruppen(mind.geraete, alles)
    if (fehlt.length) return externerPlan(R, s, e, alarm) || { grund: "Es fehlt: " + gruppenText(R, fehlt[0]) + "." }
  }

  let bester = null
  let naechsterGrund = null
  // Arbeit vor Ort je Kandidat. Jeder Faktor wird mit Grund vermerkt, damit das Protokoll erklärt, was Zeit gekostet hat.
  function arbeitFuer(k) {
    const vorhanden = k.leute.length
    const verzugMin = Math.max(0, (k.eintreffen - e.meldung) / MIN)
    const faktoren = []
    const merke = (grund, faktor, text) => {
      if (Math.abs(faktor - 1) >= 0.01) faktoren.push({ grund, faktor: Math.round(faktor * 100) / 100, text })
    }
    if (k.fussFaktor > 1.01) merke("zu_fuss", k.fussFaktor, "Weg zu Fuß: Stiefel, Wetter und Licht")
    if (k.bauVerzug) faktoren.push({ grund: "baustelle", sekunden: Math.round(k.bauVerzug / 1000), text: "Hindernis an der Strecke (" + amWeg.map((b) => b.name).join(", ") + ")" })
    if (behelfAus) faktoren.push({ grund: "behelf", sekunden: behelfAus + R.BAU.behelf.umziehen_s, text: "Behelfsbetrieb wegen Umbau am Gerätehaus" })
    if (k.umpacken && k.umpacken.verzug_s > 0) faktoren.push({ grund: "umpacken", sekunden: k.umpacken.verzug_s, text: umpackText(R, s, k.umpacken) })
    if (k.schranke) faktoren.push({ grund: "schranke", sekunden: Math.round(k.schranke / 1000), text: "Geschlossene Schranke am Bahnübergang" })
    merke("personen", Math.pow(Math.max(1, (opt.personen || vorhanden) / vorhanden), 0.5), vorhanden + " von optimal " + (opt.personen || vorhanden) + " Einsatzkräften")
    // Warnung der Bevölkerung: Wer die Sirene hört, ist schon draußen, wenn geräumt wird (bei Stromausfall nur mit Akku)
    if (art.warnung && R.SIRENEN) {
      const anteil = sirenenAbdeckung(R, s, Boolean(art.stromausfall))
      merke("sirene", 1 - R.SIRENEN.warnung.faktor_max * anteil, "Sirenen warnen " + Math.round(anteil * 100) + " % des Dorfes" + (art.stromausfall ? " (bei Stromausfall nur mit Akku)" : ""))
    }
    // Pegelmonitor: Ab erhöhtem Hochwasser hat die Wehr Sandsäcke schon gefüllt
    const vorsorge = ausbauEffekt(R, s, "hochwasser_arbeit")
    if (art.hochwasser && vorsorge && pegelReicht(R, s, "erhoeht")) merke("pegelmonitor", 1 + vorsorge, "Sandsäcke vorab gefüllt (Pegelmonitor)")
    const fehltOpt = fehlendeGruppen(opt.geraete, k.bestand)
    const fehltOptQ = fehlendeQualifikation(opt.qualifikation, k.leute, alarm)
    if (fehltOpt.length + fehltOptQ.length)
      merke(
        "geraete",
        1 + R.ZEITEN.fehlendes_geraet_arbeit * (fehltOpt.length + fehltOptQ.length),
        "ohne " + fehltOpt.map((g) => gruppenText(R, g)).concat(fehltOptQ.map(([id]) => R.LEHRGAENGE[id].name)).join("; "),
      )
    const sperren = []
    for (const r of art.regeln || []) {
      const regel = R.REGELN[r]
      if (regel.sperrt && !regelErfuellt(R, s, regel, k, e, alarm)) {
        sperren.push(r)
        merke(r, 1.5, regel.name + " fehlt, nur Außenangriff")
      }
    }
    // Löschleistung: ohne Verteiler nur ein Strahlrohr, mit Verteiler bis zu drei, je Rohr ein Trupp
    const rohreMoeglich = Math.min(k.bestand.verteiler ? R.ZEITEN.verteiler_abgaenge : 1, Math.max(1, Math.floor(vorhanden / R.ZEITEN.personen_je_rohr)))
    const rohre = []
    const sonstige = []
    for (const [id, n] of Object.entries(k.bestand)) {
      const g = R.GERAETE[id]
      if (!g || !g.effekt || !g.effekt.loeschen_l_min) continue
      for (let i = 0; i < n; i++) (g.kategorie === "strahlrohr" ? rohre : sonstige).push(g.effekt.loeschen_l_min)
    }
    rohre.sort((x, y) => y - x)
    sonstige.sort((x, y) => y - x)
    const loesch = rohre.slice(0, rohreMoeglich).reduce((n, x) => n + x, 0) + sonstige.slice(0, Math.max(0, vorhanden - Math.min(rohre.length, rohreMoeglich))).reduce((n, x) => n + x, 0)
    if (art.wachstum && loesch > 0) {
      const text = rohre.length > 1 && !k.bestand.verteiler ? "nur ein Strahlrohr, kein Verteiler" : "Löschleistung " + loesch + " l/min"
      merke("loeschen", Math.max(0.7, Math.min(2.5, Math.sqrt(200 / loesch))), text)
    }
    // Löschwasser: Ohne Strahlrohre (Löscher, Kübelspritze) braucht es keine Versorgung
    let wasser = null
    if (art.wachstum && rohre.length && loesch > 0) {
      wasser = wasserversorgung(R, s, ort, k.bestand, loesch)
      if (wasser.sekunden) faktoren.push({ grund: "wasser", sekunden: wasser.sekunden, text: "Wasserversorgung: " + wasser.text })
      if (wasser.faktor) merke("wasser", wasser.faktor, wasser.text)
    }
    const wasserMin = wasser ? wasser.sekunden / 60 : 0
    // Nach der ursprünglichen Frist breitet sich das Feuer nicht weiter aus (abgebrannt)
    const ausbreitungMin = Math.min(verzugMin, art.ablauf_min) + wasserMin
    if (art.wachstum && ausbreitungMin > 0) merke("ausbreitung", 1 + art.wachstum * ausbreitungMin, wasserMin ? "Feuer hat sich bis zum Eintreffen und bis zur Wasserversorgung ausgebreitet" : "Feuer hat sich bis zum Eintreffen ausgebreitet")
    const th = String(art.stichwort || "").indexOf("TH") === 0
    merke("ausruestung", k.te.arbeit * (th ? k.te.arbeit_th : 1), "persönliche Ausrüstung")
    if (dunkel(R, k.eintreffen)) merke("dunkel", 1 + (R.ZEITEN.nacht_arbeit - 1) * (1 - licht(R, k.bestand, vorhanden, k.te)), "Dunkelheit")
    let arbeit = faktoren.filter((f) => f.faktor && f.grund !== "zu_fuss").reduce((n, f) => n * f.faktor, art.arbeit_min)
    // Lange Einsätze: Mit Verpflegung durch das DRK (Feldküche und Feldkoch frei) geht die Arbeit danach schneller
    const Rt = R.RETTUNG
    if (Rt && Rt.verpflegung_ab_min && arbeit > Rt.verpflegung_ab_min && org !== "drk" && drkVerpflegung(R, s, alarm, k.leute)) {
      const vorher = arbeit
      arbeit = Rt.verpflegung_ab_min + (arbeit - Rt.verpflegung_ab_min) * Rt.verpflegung_faktor
      faktoren.push({ grund: "verpflegung", faktor: Math.round((arbeit / vorher) * 100) / 100, text: "Verpflegung durch das DRK" })
    }
    // Freigabe an der Bahn: Gearbeitet wird erst, wenn die Strecke gesperrt oder der Bahnstrom aus und geerdet ist
    const freigabe = bahnFreigabe(R, s, art, alarm, k.eintreffen)
    const warten = freigabe ? Math.max(0, freigabe.frei - k.eintreffen) : 0
    if (warten >= 1000) faktoren.push({ grund: "freigabe", sekunden: Math.round(warten / 1000), text: freigabe.text })
    const arbeitEnde = Math.max(k.eintreffen, freigabe ? freigabe.frei : 0) + Math.round(arbeit * MIN) + Math.round(wasserMin * MIN)
    return { faktoren, sperren, wasser, wasserMin, verzugMin, arbeitEnde, freigabe }
  }

  // Beladung je Fahrzeug nur einmal je Planung (ohne Geräte in der Pflege)
  const beladungen = {}
  const kandidaten = []
  const beladungFrei = (f) => beladungen[f.id] || (beladungen[f.id] = bestandVon(s, f.id, f.beladung, alarm))
  for (const auswahl of teilmengen(fahrzeuge, 4)) {
    const motor = auswahl.filter((f) => !R.FAHRZEUGE[f.typ].gezogen && !R.FAHRZEUGE[f.typ].anhaenger && R.FAHRZEUGE[f.typ].tempo_kmh > 6)
    // Anhänger nur mit Zugfahrzeug
    if (auswahl.some((a) => R.FAHRZEUGE[a.typ].anhaenger && !motor.some((f) => (R.FAHRZEUGE[a.typ].voraussetzung_fahrzeug || []).indexOf(f.typ) >= 0))) continue
    const sitze = motor.reduce((n, f) => n + R.FAHRZEUGE[f.typ].besatzung[0] + R.FAHRZEUGE[f.typ].besatzung[1], 0)
    const zuFuss = motor.length === 0
    const kapazitaet = zuFuss ? bereit.length : Math.min(sitze, bereit.length)
    // Wer mitkommt: die Ersten, dazu weitere, die innerhalb der Wartezeit fertig sind
    const minP = Math.max(1, mind.personen || 1)
    if (kapazitaet < minP && !zuFuss) {
      naechsterGrund = naechsterGrund || "Nicht genug Sitzplätze."
      continue
    }
    if (bereit.length < minP) {
      naechsterGrund = "Nur " + bereit.length + " von " + minP + " Einsatzkräften verfügbar."
      continue
    }
    const grenze = Math.max.apply(null, bereit.slice(0, minP).map((b) => b.t)) + R.ZEITEN.warten_auf_staerke_max_s * 1000
    // Ausgerückt wird höchstens mit der optimalen Stärke; wer darüber hinaus kommt, wird nicht gebraucht
    const ziel = Math.max(minP, opt.personen || minP)
    const trupp = bereit.filter((b, i) => i < minP || (b.t <= grenze && i < kapazitaet)).slice(0, Math.min(kapazitaet, ziel))
    const leute = trupp.map((b) => b.p)
    // Fahrer
    let fahrerFehlt = false
    const fahrerFrei = leute.slice()
    for (const f of motor) {
      const q = R.FAHRZEUGE[f.typ].fahrer
      if (!q) continue
      const i = fahrerFrei.findIndex((p) => hatLehrgang(p, q, alarm))
      if (i < 0) fahrerFehlt = true
      else fahrerFrei.splice(i, 1)
    }
    if (fahrerFehlt) {
      naechsterGrund = naechsterGrund || "Niemand mit Fahrberechtigung für das Fahrzeug."
      continue
    }
    // Geräte
    const grund = {}
    for (const f of auswahl) addiere(grund, beladungFrei(f))
    addiere(grund, merkmale(R, motor))
    // Mit Gerätewart: zusätzlich die Varianten, in denen er beim Alarm umpackt (sonst nur die eine wie bisher)
    const varianten = [null]
    if (gw) for (const v of umpackVarianten(R, s, alarm, art, auswahl, grund, lager, gw)) varianten.push(v)
    for (const um of varianten) {
    const bestand = um ? Object.assign({}, um.bestand) : grund
    let lagerJetzt = lager
    if (um) {
      lagerJetzt = Object.assign({}, lager)
      for (const [id, n] of Object.entries(um.aus_lager)) lagerJetzt[id] = (lagerJetzt[id] || 0) - n
    }
    const mit = zuFuss ? tragen(R, art, lagerJetzt, bestand, leute.length) : {}
    addiere(bestand, mit)
    const fehltG = fehlendeGruppen(mind.geraete, bestand)
    const fehltQ = fehlendeQualifikation(mind.qualifikation, leute, alarm)
    if (fehltG.length || fehltQ.length) {
      naechsterGrund = fehltG.length ? "Es fehlt: " + gruppenText(R, fehltG[0]) + "." : "Es fehlt die Qualifikation " + R.LEHRGAENGE[fehltQ[0][0]].name + "."
      continue
    }
    // Zeiten
    let abfahrt = Math.max.apply(null, trupp.map((b) => b.t)) + (zuFuss ? 0 : ausruecken)
    // Umpacken beim Alarm: Abfahrt erst, wenn der Gerätewart fertig ist und das Fahrzeug rollen kann
    let umpacken = null
    if (um) {
      // Er fängt an, sobald er am Gerätehaus ist (wie alle über den Heimweg; in der Arbeitszeit ist er schon dort)
      const da = bereit.find((b) => b.p.id === gw.id)
      const fertig = (da ? da.t : alarm + R.GERAETEWART.alarm_reaktion_s * 1000) + um.ms + (zuFuss ? 0 : ausruecken)
      const verzug = Math.max(0, fertig - abfahrt)
      abfahrt += verzug
      umpacken = { wer: gw.id, zuege: um.zuege, sekunden: Math.round(um.ms / 1000), verzug_s: Math.round(verzug / 1000) }
    }
    let tempo
    let weg
    if (zuFuss) {
      const handzug = auswahl.some((f) => R.FAHRZEUGE[f.typ].gezogen)
      tempo = org === "polizei" ? ZU_FUSS_POLIZEI_MS : handzug ? R.ZEITEN.handzugwagen_ms : R.ZEITEN.zu_fuss_mit_leiter_ms
      weg = fussweg(R, basis, ort)
    } else {
      const sonderrechte = motor.some((f) => R.FAHRZEUGE[f.typ].ohne_sonderrechte) ? 1 : R.ZEITEN.sonderrechte_tempo
      tempo = (Math.min.apply(null, motor.map((f) => R.FAHRZEUGE[f.typ].tempo_kmh)) / 3.6) * sonderrechte
      weg = strassenweg(R, basis, ort)
    }
    // Zu Fuß bestimmen Stiefel, Wetter und Licht das Tempo
    const te = truppEffekt(R, leute, org)
    let fussFaktor = 1
    if (zuFuss) {
      fussFaktor = (1 / te.tempo) * (1 + te.stolpern * ((R.ZEITEN.stolpern_wetter || {})[wetter] || 1))
      if (dunkel(R, abfahrt)) fussFaktor *= 1 + (R.ZEITEN.nacht_zu_fuss - 1) * (1 - licht(R, bestand, leute.length, te))
    }
    const bauVerzug = amWeg.length * (zuFuss ? R.BAU.verkehr.zu_fuss_s : R.BAU.verkehr.fahrzeug_s) * 1000
    const roh = Math.round(((weg * R.METER_JE_EINHEIT) / (tempo * wf)) * zf * fussFaktor * 1000) + bauVerzug
    // Am Bahnübergang: Ist die Schranke zu, wenn sie dort ankommen, warten sie bis zum Öffnen
    let schranke = 0
    if (bahnUe !== null) {
      const an = abfahrt + Math.round(roh * bahnUe)
      schranke = schrankeOffenAb(R, an) - an
    }
    const fahrzeit = roh + schranke
    const eintreffen = abfahrt + fahrzeit
    const kandidat = { auswahl, motor, trupp, leute, bestand, mit, abfahrt, fahrzeit, eintreffen, te, fussFaktor, bauVerzug, schranke }
    if (umpacken) kandidat.umpacken = umpacken
    kandidat.arbeit = arbeitFuer(kandidat)
    kandidaten.push(kandidat)
    }
  }
  // Wie eine Leitstelle: was am frühesten fertig ist. Liegen mehrere Auswahlen gleichauf (1 Minute oder 8 % der Dauer),
  // die mit weniger Fahrzeugen, dann mit mehr Leuten bis zur optimalen Stärke, dann die frühere.
  if (kandidaten.length) {
    let frueh = Infinity
    for (const k of kandidaten) frueh = Math.min(frueh, k.arbeit.arbeitEnde)
    const toleranz = Math.max(MIN, (frueh - alarm) * 0.08)
    // Gleichzeitige Einsätze: Die Leitstelle disponiert sparsam. Mit Fahrzeug, genauso früh am Einsatzort (1 Minute) und
    // bis sparsam_anteil der Zielzeit fertig gilt als gleich schnell; dann zählen wie sonst wenige Fahrzeuge. So bleiben
    // Fahrzeuge für den nächsten Alarm im Gerätehaus, ohne dass jemand länger läuft oder das Feuer weiter wächst.
    const G = R.GLEICHZEITIG && R.GLEICHZEITIG.sparsam_anteil > 0 ? R.GLEICHZEITIG : null
    let fruehAn = Infinity
    for (const k of kandidaten) fruehAn = Math.min(fruehAn, k.eintreffen)
    // Fehlende optimale Ausstattung und verletzte Regeln: Sparsam heißt nie schlechter ausgestattet als die schnellste Wahl
    let pvo
    const mangel = (k) => {
      if (k.mangel === undefined) {
        let n = fehlendeGruppen(opt.geraete, k.bestand).length + fehlendeQualifikation(opt.qualifikation, k.leute, alarm).length
        if (pvo === undefined) pvo = polizeiVorOrt(s, e, Infinity)
        for (const r of art.regeln || []) if (!R.REGELN[r].sperrt && !regelErfuellt(R, s, R.REGELN[r], k, e, alarm, pvo)) n++
        k.mangel = n
      }
      return k.mangel
    }
    const schnellste = G ? kandidaten.find((k) => k.arbeit.arbeitEnde === frueh) : null
    const sparsam = (k) => Boolean(G && k.motor.length && k.eintreffen <= fruehAn + MIN && k.arbeit.arbeitEnde <= e.meldung + G.sparsam_anteil * zielEnde(art) * MIN && mangel(k) <= mangel(schnellste))
    // Umpacken beim Alarm nur, wenn es ohne nicht ähnlich schnell geht (bei Gleichstand bleibt alles, wie es ist)
    const punkte = (k) => (gw ? [k.umpacken ? 1 : 0] : []).concat([k.auswahl.length, -Math.min(k.leute.length, opt.personen || 0), k.arbeit.arbeitEnde])
    for (const k of kandidaten) {
      if (k.arbeit.arbeitEnde > frueh + toleranz && !sparsam(k)) continue
      if (!bester) {
        bester = k
        continue
      }
      const a = punkte(k)
      const b = punkte(bester)
      for (let i = 0; i < a.length; i++) {
        if (a[i] < b[i]) {
          bester = k
          break
        }
        if (a[i] > b[i]) break
      }
    }
  }
  if (!bester) return externerPlan(R, s, e, alarm) || { grund: naechsterGrund || "Keine passende Ausrüstung." }

  const { faktoren, sperren, wasser, wasserMin, verzugMin, arbeitEnde, freigabe } = bester.arbeit
  let zurueck = arbeitEnde + Math.round(bester.fahrzeit * R.ZEITEN.rueckfahrt_faktor / R.ZEITEN.sonderrechte_tempo)
  // Rettungsdienst: Transport ins Krankenhaus, Übergabe, Rückfahrt, danach Wiederherstellung
  let transport = null
  let wiederherstellung = 0
  if (art.patient && R.RETTUNG && bester.motor.length) {
    const Rt = R.RETTUNG
    transport = { ab: arbeitEnde, klinik: arbeitEnde + Rt.transport_min * MIN, zurueck: arbeitEnde + (2 * Rt.transport_min + Rt.uebergabe_min) * MIN }
    zurueck = transport.zurueck
    wiederherstellung = wiederherstellungMs(R, s, art, bester.leute, alarm)
  }
  // Notarzt: eigenes NEF fährt mit (und begleitet den Transport), sonst Hubschrauber oder Notarzt aus der Stadt
  const notarzt = notarztPlan(R, s, e, alarm, bester.leute.map((p) => p.id).concat(bester.auswahl.map((f) => f.id)))
  // Ohne Rückmeldung kommen alle Alarmierten zum Gerätehaus, auch wer nicht mehr gebraucht wird
  const imTrupp = {}
  for (const b of bester.trupp) imTrupp[b.p.id] = true
  const einsatzbereit = zurueck + (bester.motor.length ? (transport ? wiederherstellung : R.ZEITEN.einsatzbereit_s * 1000) : 0)
  // Gleichzeitige Einsätze (GLEICHZEITIG): Wer nicht mitfährt, bleibt in Bereitschaft am Gerätehaus, bis die Fahrzeuge
  // zurück sind (mindestens bereitschaft_min, höchstens bereitschaft_max_min), und ist für den nächsten Alarm gleich da.
  // Wer schon in Bereitschaft war, bleibt es, auch mit Rückmeldung.
  const G = R.GLEICHZEITIG
  const vergeblichBis = (b) => (G ? Math.min(b.t + G.bereitschaft_max_min * MIN, Math.max(b.t + G.bereitschaft_min * MIN, einsatzbereit)) : b.t + VERGEBLICH_MS)
  const vergeblich = org === "feuerwehr"
    ? bereit
        .filter((b) => !imTrupp[b.p.id] && (!hatRueckmeldung(R, s, b.p) || (G && b.bereitschaft)))
        .map((b) => {
          const v = { id: b.p.id, bis: vergeblichBis(b) }
          if (b.weg) v.mittel = b.weg.mittel
          if (G) {
            v.ab = b.t
            v.seit = alarm
          }
          return v
        })
    : []
  // Der Weg zum Gerätehaus (für die Darstellung: Gehweg, Fahrrad, Auto, Halt an Hindernissen); aus der Bereitschaft ohne Weg
  const personenPlan = bester.trupp.map((b) => {
    const x = b.weg ? { id: b.p.id, umgezogen: b.t, weg: b.weg } : { id: b.p.id, umgezogen: b.t }
    if (b.bereitschaft) x.bereitschaft = true
    return x
  })
  const fahrzeugePlan = bester.auswahl.map((f) => f.id)
  if (notarzt && notarzt.fahrzeug) {
    personenPlan.push({ id: notarzt.fahrer, umgezogen: alarm })
    fahrzeugePlan.push(notarzt.fahrzeug)
  }
  const ergebnis = {
    plan: {
      alarm,
      personen: personenPlan,
      fahrzeuge: fahrzeugePlan,
      mitgenommen: bester.mit,
      bestand: bester.bestand,
      zu_fuss: bester.motor.length === 0,
      abfahrt: bester.abfahrt,
      fahrzeit: bester.fahrzeit,
      eintreffen: bester.eintreffen,
      arbeit_ende: arbeitEnde,
      zurueck,
      einsatzbereit,
      verzug_min: Math.round(verzugMin * 10) / 10,
      transport,
      notarzt: notarzt ? { quelle: notarzt.quelle, name: notarzt.name, eintreffen: notarzt.eintreffen } : null,
      wasser: wasser ? (wasser.x === undefined ? { quelle: wasser.quelle, sekunden: wasser.sekunden } : { quelle: wasser.quelle, x: wasser.x, z: wasser.z, meter: wasser.meter, sekunden: wasser.sekunden }) : null,
      faktoren,
      gesperrt: sperren,
      vergeblich,
    },
  }
  // Freigabe an der Bahn: Zeiten fürs Lagebild (gesperrt, abgeschaltet, Notfallmanager da, frei, wer geerdet hat)
  if (freigabe) {
    const f = { art: freigabe.art, frei: freigabe.frei, durch: freigabe.durch, warten_s: Math.max(0, Math.round((freigabe.frei - bester.eintreffen) / 1000)) }
    if (freigabe.abgeschaltet) f.abgeschaltet = freigabe.abgeschaltet
    if (freigabe.notfallmanager) f.notfallmanager = freigabe.notfallmanager
    ergebnis.plan.freigabe = f
  }
  // Der Gerätewart hat umgepackt (wird beim Alarmieren ausgeführt, belege)
  if (bester.umpacken) ergebnis.plan.umgepackt = bester.umpacken
  return ergebnis
}

/**
 * Grundversorgung von außen (EXTERN): Kann im Dorf niemand ausrücken, übernimmt die Einheit von außerhalb mit fester
 * Anfahrt. Ohne Personen und Fahrzeuge im Dorf, höchstens max_sterne. Nur für Organisationen mit EXTERN-Eintrag, sobald es sie gibt (orgFrei).
 */
function externerPlan(R, s, e, alarm) {
  const art = R.EINSATZARTEN[e.art]
  const x = R.EXTERN && R.EXTERN[art.org]
  if (!x || !orgFrei(R, s, art.org)) return null
  const eintreffen = alarm + x.anfahrt_min * MIN
  const arbeitEnde = eintreffen + Math.round((art.arbeit_min || 0) * MIN)
  return {
    plan: {
      alarm,
      extern: x.name,
      personen: [],
      fahrzeuge: [],
      mitgenommen: {},
      bestand: {},
      zu_fuss: false,
      abfahrt: alarm,
      fahrzeit: eintreffen - alarm,
      eintreffen,
      arbeit_ende: arbeitEnde,
      zurueck: arbeitEnde,
      einsatzbereit: arbeitEnde,
      verzug_min: Math.round(((eintreffen - e.meldung) / MIN) * 10) / 10,
      wasser: null,
      faktoren: [{ grund: "extern", sekunden: x.anfahrt_min * 60, text: x.name + " mit langer Anfahrt" }],
      gesperrt: [],
      vergeblich: [],
      notarzt: (function () {
        const na = notarztPlan(R, Object.assign({}, s, { ausbau: [] }), e, alarm, [])
        return na ? { quelle: na.quelle, name: na.name, eintreffen: na.eintreffen } : null
      })(),
    },
  }
}

// ---------- Regeln und Bewertung ----------

function polizeiVorOrt(s, e, bis) {
  for (const x of s.laufend.concat(s.abgeschlossen)) {
    if (x.folge_von !== e.id) continue
    const org = x.art.indexOf("p_") === 0
    if (org && x.plan && x.plan.eintreffen <= bis) return true
  }
  return false
}

function regelErfuellt(R, s, regel, k, e, t, pvo) {
  const p = regel.pruefung || {}
  if (p.personen_mindestens && k.leute.length < p.personen_mindestens) return false
  if (p.qualifikation && fehlendeQualifikation(p.qualifikation, k.leute, t).length) return false
  const bestand = Object.assign({}, k.bestand)
  if (pvo === undefined ? polizeiVorOrt(s, e, Infinity) : pvo) bestand.polizei_vor_ort = 1
  if (p.geraete && fehlendeGruppen(p.geraete, bestand).length) return false
  if (p.polizei_vor_ort && !bestand.polizei_vor_ort) return false
  if (p.hrt_je_trupp) {
    const trupps = Math.floor((k.bestand.pressluftatmer || 0) / 2)
    if ((k.bestand.hrt || 0) < trupps * p.hrt_je_trupp) return false
  }
  return true
}

/** Minuten von der Meldung bis zum Einsatzende für volle Sterne. */
function zielEnde(art) {
  return art.ziel_ende_min || (art.ziel_eintreffen_min || art.ablauf_min) + (art.arbeit_min || 0)
}

function bewerte(R, s, e) {
  const art = R.EINSATZARTEN[e.art]
  const pl = e.plan
  const leute = pl.personen.map((x) => s.personal.find((p) => p.id === x.id)).filter(Boolean)
  const k = { leute, bestand: Object.assign({}, pl.bestand) }
  if (polizeiVorOrt(s, e, pl.arbeit_ende)) k.bestand.polizei_vor_ort = 1
  const abzuege = []
  const ziehe = (grund, sterne, text) => abzuege.push({ grund, sterne, text })
  // Zeit bis zum Einsatzende gegen das Ziel der Einsatzart; die Faktoren aus der Planung erklären, was gedauert hat
  // Folgeeinsätze, die so lange laufen wie ihr Auslöser (Absperren, Ausleuchten), zählen mit ihrem Eintreffen: Wie
  // lange der Brand dauert, liegt nicht an ihnen
  const nachEintreffen = Boolean(art.dauer_wie_ausloeser && pl.eintreffen)
  const dauerMin = ((nachEintreffen ? pl.eintreffen : pl.arbeit_ende) - e.meldung) / MIN
  let ziel = nachEintreffen ? art.ziel_eintreffen_min : zielEnde(art)
  // Gleichzeitiger Einsatz (Duplizität): Ziel der zweiten Einheit, Wartezeit auf gebundene Kräfte nur anteilig
  const G = R.GLEICHZEITIG && e.gleichzeitig && !pl.extern ? R.GLEICHZEITIG : null
  let gutschriftMin = 0
  if (G) {
    ziel += G.ziel_zuschlag * (art.ziel_eintreffen_min || art.ablauf_min || 0)
    gutschriftMin = ((e.gleichzeitig.warten_s || 0) * (1 - G.warten_anteil)) / 60
  }
  const gewertetMin = Math.max(0, dauerMin - gutschriftMin)
  const anteil = gewertetMin / ziel - 1
  let ab = 0
  for (const stufe of R.STERNE.einsatzende) if (anteil > stufe.ueber && stufe.abzug > ab) ab = stufe.abzug
  if (ab) {
    const bremsen = (pl.faktoren || []).filter((f) => f.faktor > 1 || f.sekunden > 0).sort((x, y) => (y.faktor || 1) - (x.faktor || 1))
    const warum = bremsen.length ? " Länger dauerte es durch: " + bremsen.map((f) => f.text + (f.sekunden ? " (+" + f.sekunden + " s)" : " (+" + Math.round((f.faktor - 1) * 100) + " %)")).join(", ") + "." : ""
    const gl = G ? " Gleichzeitiger Einsatz: Ziel der zweiten Einheit" + (gutschriftMin >= 0.05 ? ", die Wartezeit auf gebundene Kräfte zählt " + (G.warten_anteil === 0.5 ? "zur Hälfte" : "zu " + Math.round(G.warten_anteil * 100) + " %") + " (gewertet " + komma(gewertetMin) + " Minuten)" : "") + "." : ""
    ziehe("einsatzende", ab, (nachEintreffen ? "Eingetroffen nach " : "Einsatz beendet nach ") + komma(dauerMin) + " Minuten, Ziel waren " + komma(ziel) + "." + gl + warum)
  }
  if (art.psa) {
    const tabelle = art.org === "polizei" ? R.PSA_POLIZEI : R.PSA_FEUERWEHR
    const mangel = Object.entries(art.psa).filter(([teil, stufe]) => tabelle[teil] && leute.some((p) => (p.psa[teil] || 0) < stufe))
    if (mangel.length) ziehe("psa", R.STERNE.psa_unzureichend, "Schutzausrüstung reicht nicht: " + mangel.map(([t]) => (R.PSA_NAMEN && R.PSA_NAMEN[t]) || t).join(", ") + ".")
  }
  // Stadtumbau (0.48.0): Der längere Weg zur Wache, für den das Ziel einen Zuschlag hat (ANFAHRT_ELBE), zählt hier nicht
  if (art.wachstum && art.wachstum * Math.max(0, pl.verzug_min - (art.anfahrt_zuschlag_min || 0)) > 1) ziehe("schaden", R.STERNE.schaden_hoch, "Das Feuer hatte sich bis zum Eintreffen stark ausgebreitet.")
  for (const r of art.regeln || []) {
    const regel = R.REGELN[r]
    if (regel.sperrt) {
      if (pl.gesperrt.indexOf(r) >= 0) ziehe(r, 1, regel.text + " Deshalb nur Außenangriff, das dauerte länger.")
      continue
    }
    if (!regelErfuellt(R, s, regel, k, e, pl.eintreffen)) ziehe(r, regel.abzug, regel.text)
  }
  if (art.patient && R.RETTUNG) {
    const notruf = e.notruf || e.meldung
    if (art.notarzt) {
      const na = pl.notarzt
      if (!na) ziehe("notarzt", 1, "Kein Notarzt, obwohl einer nötig war.")
      else if ((na.eintreffen - notruf) / MIN > R.RETTUNG.notarzt_ziel_min)
        ziehe("notarzt", 0.5, na.name + " war erst nach " + komma((na.eintreffen - notruf) / MIN) + " Minuten da" + (na.quelle !== "nef" ? ". Mit eigenem NEF und Notarztvertrag geht es schneller." : "."))
    }
    if (!pl.extern && art.patient !== "gruen" && !leute.some((p) => hatLehrgang(p, "nfs", pl.eintreffen)))
      ziehe("besetzung", 0.5, "Keine Notfallsanitäterin und kein Notfallsanitäter im RTW (§ 10 NRettDG).")
    const pe = patientErgebnis(R, s, e)
    e.patient = pe
    if (pe.ergebnis === "verschlechtert") ziehe("patient", 1, "Der Zustand des Patienten hat sich verschlechtert: " + komma(pe.minuten) + " Minuten ohne Versorgung.")
  }
  if (pl.extern) {
    const x = (R.EXTERN && R.EXTERN[art.org]) || (R.NACHBARHILFE && R.NACHBARHILFE[art.org])
    const vorher = Math.max(1, Math.round((R.STERNE.max - abzuege.reduce((n, a) => n + a.sterne, 0)) * 2) / 2)
    if (vorher > x.max_sterne) ziehe("extern", vorher - x.max_sterne, x.name + " hat übernommen. Mit eigenem Betrieb im Dorf geht es schneller.")
  }
  const summe = abzuege.reduce((n, a) => n + a.sterne, 0)
  const sterne = Math.max(1, Math.round((R.STERNE.max - summe) * 2) / 2)
  return { sterne, abzuege }
}

// ---------- Ereignisse ----------

/** Ist die Lage am Elbpegel mindestens so hoch wie die Stufe? (stand.pegel kommt aus pegel.js) */
function pegelReicht(R, s, stufe) {
  if (!R.PEGEL || !s.pegel) return false
  const rang = (id) => R.PEGEL.stufen.findIndex((x) => x.id === id)
  return rang(s.pegel.lage) >= rang(stufe)
}

/**
 * Gesetzlicher Feiertag in Niedersachsen am Ortstag z (ortszeit): Neujahr, Karfreitag, Ostermontag, 1. Mai, Christi
 * Himmelfahrt, Pfingstmontag, Tag der Deutschen Einheit, Reformationstag, beide Weihnachtstage. Wie istFeiertag in der App.
 */
function feiertag(z) {
  const md = z.monat * 100 + z.tag
  if ([101, 501, 1003, 1031, 1225, 1226].indexOf(md) >= 0) return true
  // Ostersonntag nach Gauß (gregorianisch); Jahr aus dem Ortstag
  const jahr = z.jahr
  const a = jahr % 19, b = Math.floor(jahr / 100), c = jahr % 100
  const h = (19 * a + b - Math.floor(b / 4) - Math.floor((b - Math.floor((b + 8) / 25) + 1) / 3) + 15) % 30
  const l = (32 + 2 * (b % 4) + 2 * Math.floor(c / 4) - h - (c % 4)) % 7
  const m = Math.floor((a + 11 * h + 22 * l) / 451)
  const ostern = Date.UTC(jahr, Math.floor((h + l - 7 * m + 114) / 31) - 1, ((h + l - 7 * m + 114) % 31) + 1) / (24 * STD)
  const tag = Date.UTC(jahr, z.monat - 1, z.tag) / (24 * STD)
  return [-2, 1, 39, 50].indexOf(Math.round(tag - ostern)) >= 0
}

/** Läden haben zu (Ladenöffnung in Niedersachsen): sonntags und an gesetzlichen Feiertagen */
function ladenZu(t) {
  const z = ortszeit(t)
  return z.wochentag === 0 || feiertag(z)
}

function bedingungFaktor(art, t, wetter) {
  const b = art.bedingung
  if (!b) return 1
  const z = ortszeit(t)
  if (b.nur_monate && b.nur_monate.indexOf(z.monat) < 0) return 0
  // Setzt einen geöffneten Laden voraus (Ladendiebstahl): sonn- und feiertags nie (11.12.2026)
  if (b.laden_offen && ladenZu(t)) return 0
  const datum = (z.monat < 10 ? "0" : "") + z.monat + "-" + (z.tag < 10 ? "0" : "") + z.tag
  const passt = (!b.wetter || b.wetter.indexOf(wetter) >= 0) && (!b.monate || b.monate.indexOf(z.monat) >= 0) && (!b.stunden || b.stunden.indexOf(z.stunde) >= 0) && (!b.wochentage || b.wochentage.indexOf(z.wochentag) >= 0) && (!b.daten || b.daten.indexOf(datum) >= 0)
  if (passt) return b.faktor === undefined ? 1 : b.faktor
  return b.sonst_faktor === undefined ? 1 : b.sonst_faktor
}

/** Verfallszeitpunkt: lange Frist (R.VERFALL), Folgeeinsätze für die Dauer des Auslösers höchstens bis zu dessen Ende. */
function verfallVon(R, art, t, folgeVon) {
  const kurz = t + art.ablauf_min * MIN
  if (!R.VERFALL) return kurz
  if (folgeVon && art.dauer_wie_ausloeser && folgeVon.ende) return Math.max(kurz, Math.min(t + R.VERFALL.frist_min * MIN, folgeVon.ende))
  return Math.max(kurz, t + R.VERFALL.frist_min * MIN)
}

function erzeuge(R, s, id, t, umwelt, folgeVon, ortFest) {
  const art = R.EINSATZARTEN[id]
  s.zaehler += 1
  const r = zufall(s.zufall + ":" + id + ":ort:" + s.zaehler)
  // Nur Orte außerhalb der Schutzzonen, außer die Art ist harmlos; gibt es keinen, bleibt die ganze Liste.
  // Wo gerade ein Einsatz derselben Art läuft (die Katze sitzt noch im Baum), entsteht kein zweiter.
  // Ohne Haus kein Wasser im Keller: Zufallsorte an Wohnhäusern nur, wo eins steht
  // Im Nebel (noch nicht freigeschaltete Gebiete) entsteht nichts, solange es anderswo einen Ort gibt
  const sichtbar = orteVon(R, art).filter((o) => ortImFreien(R, s, o))
  const basis = sichtbar.length ? sichtbar : orteVon(R, art)
  const bewohnt = basis.filter((o) => ortBewohnt(R, s, o))
  const alle = bewohnt.length ? bewohnt : basis
  const erlaubt = alle.filter((o) => ortErlaubt(R, s, art, o))
  const offen = erlaubt.filter((o) => !ortBesetzt(s, id, o))
  const auswahl = offen.length ? offen : erlaubt.length ? erlaubt : alle
  const ort = ortFest || (folgeVon ? folgeVon.ort : waehleOrt(R, s, art, auswahl, r))
  const e = {
    id: "e_" + t + "_" + id + "_" + s.zaehler,
    art: id,
    ort,
    meldung: t,
    verfall: verfallVon(R, art, t, folgeVon),
    status: "gemeldet",
    wetter: umwelt(t),
    plan: null,
    bewertung: null,
    folge_von: folgeVon ? folgeVon.id : null,
    folgen_erzeugt: false,
  }
  if (art.patient) {
    // Für den Patienten zählt die Zeit ab dem ersten Notruf; Erste Hilfe leistet die Feuerwehr ab ihrem Eintreffen
    e.notruf = folgeVon ? folgeVon.notruf || folgeVon.meldung : t
    const fp = folgeVon && folgeVon.plan
    const helfer = folgeVon && ["feuerwehr", "drk", "dlrg"].indexOf(R.EINSATZARTEN[folgeVon.art].org) >= 0
    // Sanitätswachdienst vor Ort: Erste Hilfe sofort
    const wache = s.laufend.find((x) => R.EINSATZARTEN[x.art].wache && x.ort === ort && x.plan && x.plan.eintreffen <= t && x.plan.arbeit_ende > t)
    if (wache || (R.WACHDIENST && ort === R.WACHDIENST.ort && wachdienstAktiv(R, s, t))) e.erste_hilfe = t
    else if (fp && fp.eintreffen && helfer) {
      const leute = fp.personen.map((x) => s.personal.find((q) => q.id === x.id)).filter(Boolean)
      if ((fp.bestand && fp.bestand.notfallrucksack) || leute.some((q) => hatLehrgang(q, "erste_hilfe", fp.eintreffen))) e.erste_hilfe = fp.eintreffen
    }
  }
  // Gleichzeitige Einsätze (02.12.2026): Sind eigene Kräfte schon in einem anderen Einsatz, ist das ein Zweitalarm.
  // Alarmiert wird, wer noch frei ist (zu Hause oder in Bereitschaft am Gerätehaus); als Ziel gilt die zweite Einheit.
  if (R.GLEICHZEITIG) {
    const mit = gleichzeitigMit(R, s, e, t)
    if (mit.length) {
      e.gleichzeitig = {
        nr: mit.length + 1,
        mit: mit.slice(0, 6).map((x) => ({ id: x.id, art: x.art })),
        gebunden: s.personal.filter((p) => istMitglied(p, art.org) && !frei(p, t)).length,
        bereitschaft: s.personal.filter((p) => istMitglied(p, art.org) && frei(p, t) && amGeraetehaus(R, p, t)).length,
      }
    }
  }
  const ergebnis = plane(R, s, e, t, umwelt)
  if (ergebnis.grund && !ergebnis.plan) {
    // Niemand frei oder Gerät fehlt: Der Einsatz bleibt offen und wartet. Jede volle Minute und nach jedem Kauf wird
    // neu alarmiert; erst wenn die Frist abläuft, verfällt er.
    e.wartet = true
    e.grund = wartegrund(R, s, e, ergebnis.grund)
  } else if (ergebnis.grund || ergebnis.plan.eintreffen > e.verfall) {
    e.status = "verfallen"
    e.grund = ergebnis.grund || "Zu spät: Eintreffen nach " + komma((ergebnis.plan.eintreffen - t) / MIN) + " Minuten, verfallen nach " + art.ablauf_min + "."
    if (ergebnis.plan) {
      // Wer schon unterwegs war, kehrt um
      const pl = ergebnis.plan
      const unterwegs = Math.max(0, e.verfall - pl.abfahrt)
      const zurueck = e.verfall + Math.min(unterwegs, pl.fahrzeit)
      e.plan = Object.assign({}, pl, { eintreffen: null, arbeit_ende: null, zurueck, einsatzbereit: zurueck })
      belege(R, s, e, e.plan.zurueck)
    }
    e.ende = e.verfall
  } else {
    e.plan = ergebnis.plan
    e.status = "alarmiert"
    // Folgeeinsätze, die so lange laufen wie der Auslöser
    if (folgeVon && art.dauer_wie_ausloeser && folgeVon.plan && folgeVon.plan.arbeit_ende > e.plan.eintreffen) {
      e.plan.arbeit_ende = folgeVon.plan.arbeit_ende
      e.plan.zurueck = e.plan.arbeit_ende + Math.round(e.plan.fahrzeit * R.ZEITEN.rueckfahrt_faktor / R.ZEITEN.sonderrechte_tempo)
      e.plan.einsatzbereit = e.plan.zurueck + (e.plan.zu_fuss ? 0 : R.ZEITEN.einsatzbereit_s * 1000)
    }
    belege(R, s, e, e.plan.einsatzbereit)
    e.ende = e.plan.arbeit_ende
  }
  s.laufend.push(e)
  // Helfer vor Ort des DRK parallel zum Rettungsdienst (Leitstelle): überbrückt die Zeit bis zum RTW
  if (art.patient && art.patient !== "gruen" && (e.status === "alarmiert" || e.wartet) && ausbauEffekt(R, s, "hvo_parallel") > 0 && orgFrei(R, s, "drk") && R.EINSATZARTEN.drk_hvo_parallel && ortErlaubt(R, s, R.EINSATZARTEN.drk_hvo_parallel, e.ort) && hvoLohnt(R, s, e, t, umwelt)) {
    const h = erzeuge(R, s, "drk_hvo_parallel", t, umwelt, e)
    if (h.plan && h.plan.eintreffen && h.status === "alarmiert" && !h.plan.extern && (!e.erste_hilfe || h.plan.eintreffen < e.erste_hilfe)) e.erste_hilfe = h.plan.eintreffen
  }
  // Großlage: Die Leitstelle alarmiert alle Teile gleichzeitig, Nachforderungen kommen wie sonst beim Eintreffen
  if (art.grosslage && e.status === "alarmiert" && !folgeVon) {
    e.folgen_sofort = []
    for (const id of art.folge || []) {
      if (!R.EINSATZARTEN[id] || R.EINSATZARTEN[id].nachforderung || e.folgen_sofort.indexOf(id) >= 0) continue
      const anzahl = (art.folge || []).filter((x) => x === id).length
      e.folgen_sofort.push(id)
      for (let i = 0; i < anzahl; i++) teil(R, s, e, id, t, umwelt)
    }
  }
  // Strukturierte Notrufabfrage: Der Rettungsdienst wird gleich mit alarmiert, nicht erst beim Eintreffen nachgefordert
  if (e.status === "alarmiert" && !folgeVon && !art.grosslage && art.org !== "rettungsdienst" && ausbauEffekt(R, s, "notrufabfrage") > 0) {
    for (const id of art.folge || []) {
      const fa = R.EINSATZARTEN[id]
      if (!fa || fa.org !== "rettungsdienst" || !orgFrei(R, s, fa.org) || !ortErlaubt(R, s, fa, e.ort)) continue
      e.folgen_sofort = (e.folgen_sofort || []).concat([id])
      erzeuge(R, s, id, t, umwelt, e)
    }
  }
  return e
}

/** Sind alle erlaubten Orte der Art gerade mit einem Einsatz derselben Art belegt? (Schutzzonen zählen nicht als frei) */
function alleOrteBesetzt(R, s, art, id) {
  const erlaubt = orteVon(R, art).filter((o) => ortErlaubt(R, s, art, o))
  const liste = erlaubt.length ? erlaubt : orteVon(R, art)
  return liste.length > 0 && liste.every((o) => ortBesetzt(s, id, o))
}

/** Läuft an diesem Ort gerade ein Einsatz dieser Art (gemeldet, wartend, alarmiert, vor Ort)? */
function ortBesetzt(s, art, ort) {
  return s.laufend.some((x) => x.art === art && x.ort === ort && x.status !== "verfallen" && x.status !== "abgeschlossen")
}

/**
 * Lohnt der Helfer vor Ort? Nur mit eigenen Helferinnen und Helfern, die vor dem Rettungsdienst da sind; ein Helfer von
 * außerhalb, der erst nach dem RTW kommt, wird nicht alarmiert (Probeplanung ohne Folgen für den Stand).
 */
function hvoLohnt(R, s, e, t, umwelt) {
  const probe = { id: "probe", art: "drk_hvo_parallel", ort: e.ort, meldung: t, verfall: t + R.EINSATZARTEN.drk_hvo_parallel.ablauf_min * MIN, wetter: umwelt(t), status: "gemeldet", plan: null }
  const r = plane(R, s, probe, t, umwelt)
  if (!r.plan || r.plan.extern || !r.plan.eintreffen) return false
  const rtw = e.plan && e.plan.eintreffen
  return !rtw || r.plan.eintreffen < rtw
}

/** Wartende Einsätze erneut alarmieren (wenn inzwischen jemand frei ist oder etwas gekauft wurde). */
/**
 * Ab wann übernimmt die Nachbarhilfe einen wartenden Einsatz (ernste Feuerwehreinsätze, nicht die harmlosen wie die
 * Katze, die warten weiter auf die eigenen Leute)? null: gar nicht.
 */
function nachbarAb(R, e) {
  const art = R.EINSATZARTEN[e.art]
  const nh = R.NACHBARHILFE && R.NACHBARHILFE[art.org]
  if (!nh || art.harmlos) return null
  return e.meldung + Math.max(nh.nach_min, art.ablauf_min) * MIN
}

/** Warum ein gleichzeitiger Einsatz wartet: mit den Einsätzen, in denen die Kräfte gebunden sind. */
function wartegrund(R, s, e, grund) {
  if (!e.gleichzeitig) return grund
  const namen = e.gleichzeitig.mit.map((x) => R.EINSATZARTEN[x.art].name)
  return grund + " Gebunden im gleichzeitigen Einsatz: " + namen.filter((n, i) => namen.indexOf(n) === i).join(", ") + ". Die Leitstelle alarmiert nach, sobald jemand frei ist."
}

/**
 * Gleichzeitiger Einsatz, der auf Kräfte gewartet hat: Bis wann waren die anderen Einsätze nicht einsatzbereit? So lange
 * zählt die Wartezeit nur anteilig (GLEICHZEITIG.warten_anteil). Gibt Sekunden ab Meldung zurück.
 */
function gleichzeitigWarten(R, s, e, t) {
  if (!e.gleichzeitig || !R.GLEICHZEITIG) return 0
  let frei = e.meldung
  for (const x of e.gleichzeitig.mit) {
    const y = s.laufend.find((z) => z.id === x.id) || s.abgeschlossen.find((z) => z.id === x.id)
    if (y && y.plan && y.plan.einsatzbereit) frei = Math.max(frei, y.plan.einsatzbereit)
    else if (y && (y.wartet || !y.plan)) frei = Math.max(frei, t)
  }
  return Math.max(0, Math.round((Math.min(t, frei) - e.meldung) / 1000))
}

function versucheWartende(R, s, t, umwelt) {
  for (const e of s.laufend) {
    if (!e.wartet || t >= e.verfall) continue
    const ergebnis = plane(R, s, e, t, umwelt)
    if (ergebnis.grund || !ergebnis.plan) {
      if (ergebnis.grund) e.grund = wartegrund(R, s, e, ergebnis.grund)
      // Lange niemand frei: Die Leitstelle alarmiert die Nachbarwehr (lange Anfahrt, wenig Sterne)
      const ab = nachbarAb(R, e)
      if (ab !== null && t >= ab) {
        const art = R.EINSATZARTEN[e.art]
        const nh = R.NACHBARHILFE[art.org]
        const x = externerPlan(Object.assign({}, R, { EXTERN: Object.assign({}, R.EXTERN, { [art.org]: nh }) }), s, e, t)
        if (x && x.plan) {
          e.wartet = false
          e.nachbarhilfe = e.grund
          delete e.grund
          e.alarm_spaeter_s = Math.round((t - e.meldung) / 1000)
          e.plan = x.plan
          e.status = "alarmiert"
          e.ende = e.plan.arbeit_ende
          meldePartner(s, e)
        }
      }
      continue
    }
    if (ergebnis.plan.eintreffen > e.verfall) {
      e.grund = "Zu spät: Eintreffen erst nach " + komma((ergebnis.plan.eintreffen - e.meldung) / MIN) + " Minuten, verfallen nach " + R.EINSATZARTEN[e.art].ablauf_min + "."
      continue
    }
    e.wartet = false
    // Nachalarmierung: mit dem Grund, warum es bis jetzt gedauert hat (für Einsatzfenster und Protokoll)
    if (e.gleichzeitig) {
      e.gleichzeitig.nachalarm = t
      e.gleichzeitig.grund = e.grund
      e.gleichzeitig.warten_s = gleichzeitigWarten(R, s, e, t)
    }
    delete e.grund
    e.alarm_spaeter_s = Math.round((t - e.meldung) / 1000)
    e.plan = ergebnis.plan
    e.status = "alarmiert"
    belege(R, s, e, e.plan.einsatzbereit)
    e.ende = e.plan.arbeit_ende
    meldePartner(s, e)
  }
}

function belege(R, s, e, bis) {
  // Feuerwehr: Danach geht es vom Gerätehaus nach Hause, mit dem Verkehrsmittel, mit dem man kam (heimweg)
  const fw = R.EINSATZARTEN[e.art] && R.EINSATZARTEN[e.art].org === "feuerwehr"
  const merkeHeim = (p, ab, mittel) => {
    if (!fw) return
    const m = mittel || (p.zurueck_fw && p.zurueck_fw.mittel) || "zu_fuss"
    if (!p.zurueck_fw || ab >= p.zurueck_fw.ab) p.zurueck_fw = { ab, mittel: m }
  }
  for (const v of e.plan.vergeblich || []) {
    const p = s.personal.find((q) => q.id === v.id)
    if (p) {
      // Gleichzeitige Einsätze: nicht gebunden, sondern in Bereitschaft am Gerätehaus (heimweg, amGeraetehaus)
      if (v.seit !== undefined && R.GLEICHZEITIG) {
        const alt = p.am_fw && p.am_fw.bis > v.seit ? p.am_fw : null
        p.am_fw = { seit: alt ? Math.min(alt.seit, v.seit) : v.seit, ab: alt ? Math.min(alt.ab, v.ab) : v.ab, bis: Math.max(v.bis, alt ? alt.bis : 0), einsatz: e.id }
      } else p.belegt_bis = Math.max(p.belegt_bis || 0, v.bis)
      merkeHeim(p, v.bis, v.mittel)
    }
  }
  for (const x of e.plan.personen) {
    const p = s.personal.find((q) => q.id === x.id)
    if (p) {
      if (p.am_fw) delete p.am_fw
      p.belegt_bis = Math.max(p.belegt_bis || 0, bis)
      merkeHeim(p, bis, x.weg && x.weg.mittel)
    }
  }
  for (const id of e.plan.fahrzeuge) {
    const f = s.fahrzeuge.find((q) => q.id === id)
    if (f) f.belegt_bis = Math.max(f.belegt_bis || 0, bis)
  }
  // Gerätewart: Umpacken beim Alarm ausführen; wer ausrückt, packt nicht weiter, an ausrückenden Fahrzeugen endet die Arbeit
  if (s.geraetewart) {
    gwUmpackenAnwenden(R, s, e.plan.umgepackt)
    gwAbbrechen(s, e.plan.fahrzeuge, e.plan.personen.map((x) => x.id).concat((e.plan.vergeblich || []).map((x) => x.id)))
    gwWecken(s, bis)
    // In Bereitschaft am Gerätehaus kann der Gerätewart gleich weiterpacken
    for (const v of e.plan.vergeblich || []) gwWecken(s, v.seit !== undefined && R.GLEICHZEITIG ? v.ab : v.bis)
  }
}

function folgen(R, s, e, umwelt) {
  e.folgen_erzeugt = true
  e.status = "vor_ort"
  const art = R.EINSATZARTEN[e.art]
  const t = e.plan.eintreffen
  const ids = (art.folge || []).slice()
  if (art.zufall && art.zufall.folge_bei_echt) {
    const r = zufall(s.zufall + ":" + e.id + ":echt")
    if (r() >= art.zufall.fehlalarm) ids.push(art.zufall.folge_bei_echt)
  }
  for (const id of ids) {
    if (e.folgen_sofort && e.folgen_sofort.indexOf(id) >= 0) continue
    teil(R, s, e, id, t, umwelt)
  }
}

/**
 * Einen Teil (Folgeeinsatz) zu e erzeugen, wenn die Organisation schon im Spiel ist und jemand kommen kann.
 * Gibt den neuen Einsatz zurück oder null.
 */
function teil(R, s, e, id, t, umwelt) {
  const art = R.EINSATZARTEN[e.art]
  const fa = R.EINSATZARTEN[id]
  if (!fa) return null
  // Organisationen, die erst mit der Freischaltreihe kommen (Werkstatt, Bauhof, ...), gibt es vorher nicht
  if (!orgFrei(R, s, fa.org)) return null
  const extern = R.EXTERN && R.EXTERN[fa.org] && orgFrei(R, s, fa.org)
  const partner = art.gemeinsam && fa.org === "polizei" && !(e.gemeinsam && e.gemeinsam.partner)
  // Nur, wenn die andere Organisation jemanden hat oder von außen kommt (sonst entsteht der Folgeeinsatz nicht)
  if (!extern && !s.personal.some((p) => istMitglied(p, fa.org))) {
    if (partner) e.gemeinsam = { art: id, fehlt: "An der Dienststelle arbeitet noch niemand." }
    return null
  }
  // Kein dramatischer Folgeeinsatz in einer Schutzzone
  if (!ortErlaubt(R, s, fa, e.ort)) return null
  // Ausleuchten nur, wenn es dunkel ist
  if (fa.nur_dunkel && !dunkel(R, t)) return null
  const f = erzeuge(R, s, id, t, umwelt, e)
  // Nachforderung (THW): ohne Führungskraft vor Ort wird später angefordert
  if (fa.nachforderung && f.plan && f.status === "alarmiert" && R.NACHFORDERUNG && e.plan) {
    const leute = e.plan.personen.map((x) => s.personal.find((q) => q.id === x.id)).filter(Boolean)
    if (!leute.some((p) => R.NACHFORDERUNG.fuehrung.some((l) => hatLehrgang(p, l, t)))) verzoegere(R, s, f, R.NACHFORDERUNG.verzug_min * MIN, "Nachforderung verzögert: keine Gruppen- oder Zugführung vor Ort")
  }
  if (partner) e.gemeinsam = partnerStand(f)
  return f
}

/** Einen alarmierten Einsatz um ms verschieben (spätere Anforderung); Kräfte und Fahrzeuge bleiben entsprechend länger gebunden. */
function verzoegere(R, s, f, ms, text) {
  const pl = f.plan
  for (const k of ["abfahrt", "eintreffen", "arbeit_ende", "zurueck", "einsatzbereit"]) if (pl[k]) pl[k] += ms
  pl.faktoren = (pl.faktoren || []).concat([{ grund: "nachforderung", sekunden: Math.round(ms / 1000), text }])
  f.ende = pl.arbeit_ende
  belege(R, s, f, pl.einsatzbereit)
}

/** Was der Ausloeser über seinen Partner bei einem gemeinsamen Einsatz weiß. */
function partnerStand(f) {
  return { art: f.art, partner: f.id, status: f.wartet ? "wartet" : f.status, eintreffen: f.plan && f.plan.eintreffen ? f.plan.eintreffen : null }
}

/** Nach einer Änderung am Partner (alarmiert, verfallen) den Auslöser aktualisieren. */
function meldePartner(s, f) {
  if (!f.folge_von) return
  const e = s.laufend.find((x) => x.id === f.folge_von)
  if (e && e.gemeinsam && e.gemeinsam.partner === f.id) e.gemeinsam = partnerStand(f)
}

/**
 * Zusammenarbeit bei gemeinsamen Einsätzen (1 bis 5 Sterne, zählt nicht in die Sterne des Einsatzes): Wie schnell nach
 * der Feuerwehr war der Partner da? Ziel aus gemeinsam.ziel_min; je halbes Ziel zu spät ein Stern weniger.
 */
function bewerteZusammenarbeit(R, s, e) {
  const art = R.EINSATZARTEN[e.art]
  const g = e.gemeinsam || {}
  const partner = g.art && R.EINSATZARTEN[g.art] ? R.EINSATZARTEN[g.art].name : "Partner"
  if (g.fehlt) return { sterne: 1, text: g.fehlt + " „" + partner + "“ fiel aus." }
  if (!g.partner) return { sterne: 1, text: "„" + partner + "“ kam nicht zustande." }
  if (g.status === "verfallen") return { sterne: 1, text: "„" + partner + "“ ist verfallen, niemand kam." }
  if (!g.eintreffen || g.eintreffen > e.plan.arbeit_ende) return { sterne: 1, text: "„" + partner + "“ war erst nach dem Ende vor Ort." }
  const ziel = art.gemeinsam.ziel_min
  const spaet = Math.max(0, (g.eintreffen - e.plan.eintreffen) / MIN - ziel)
  const sterne = Math.max(1, 5 - Math.ceil(spaet / Math.max(1, ziel / 2)))
  return { sterne, text: sterne === 5 ? "„" + partner + "“ war rechtzeitig da." : "„" + partner + "“ kam " + komma(spaet) + " Minuten später als geplant." }
}

function abschliessen(R, s, e) {
  const art = R.EINSATZARTEN[e.art]
  const st = s.einsatzarten[e.art]
  if (e.status !== "verfallen") {
    e.bewertung = bewerte(R, s, e)
    if (art.wirkung && art.wirkung.gestreut_h) {
      const stufe = R.GEBAEUDE.bauhof && R.GEBAEUDE.bauhof[s.gebaeude.bauhof || 0]
      const h = art.wirkung.gestreut_h + ((stufe && stufe.gestreut_h) || 0)
      s.gestreut_bis = Math.max(s.gestreut_bis || 0, e.plan.arbeit_ende + Math.round(h * STD))
    }
    if (e.art === "ab_umsetzen" && e.folge_von) {
      const fp = s.laufend.find((x) => x.id === e.folge_von)
      if (fp) fp.umgesetzt = e.plan.arbeit_ende
    }
    if (art.patient && art.patient !== "gruen" && R.RETTUNG) {
      const ok = (e.plan.eintreffen - e.meldung) / MIN <= R.RETTUNG.hilfsfrist_min
      s.hilfsfrist = (s.hilfsfrist || []).concat([{ id: e.id, ok }]).slice(-50)
    }
    if (art.gemeinsam) {
      e.bewertung.zusammenarbeit = bewerteZusammenarbeit(R, s, e)
      s.zusammenarbeit = (s.zusammenarbeit || []).concat([{ id: e.id, sterne: e.bewertung.zusammenarbeit.sterne }]).slice(-20)
    }
    e.status = "abgeschlossen"
    if (s.neueste_freigabe && s.neueste_freigabe.art === e.art) s.neueste_freigabe.gelaufen = true
    for (const x of e.plan.personen) {
      const p = s.personal.find((q) => q.id === x.id)
      if (p) p.einsaetze = (p.einsaetze || 0) + 1
    }
    const verletzt = verletzungen(R, s, e, e.ende || e.plan.zurueck)
    if (verletzt.length) e.verletzt = verletzt
    pflege(R, s, e)
  } else {
    e.bewertung = { sterne: 0, abzuege: [{ grund: "verfallen", sterne: 5, text: e.grund }] }
    if (art.patient && art.patient !== "gruen" && R.RETTUNG) s.hilfsfrist = (s.hilfsfrist || []).concat([{ id: e.id, ok: false }]).slice(-50)
  }
  if (st) {
    st.anzahl += 1
    if (e.status === "abgeschlossen") st.erfolgreich += 1
    st.beste_sterne = Math.max(st.beste_sterne || 0, e.bewertung.sterne)
    st.letzte = { id: e.id, sterne: e.bewertung.sterne, ende: e.ende, status: e.status }
  }
  // Tagesbilanz: alle Einsätze des Tages zählen, verfallene mit 0 Sternen. Abgerechnet wird um Mitternacht.
  const tag = tagVon(e.ende || e.verfall)
  const d = s.tage[tag] || (s.tage[tag] = { anzahl: 0, sterne: 0, erfolgreich: 0, arten: [], abgerechnet: false })
  d.anzahl += 1
  d.sterne += e.bewertung.sterne
  if (e.bewertung.sterne >= 5) d.fuenf = (d.fuenf || 0) + 1
  if (e.status === "abgeschlossen") {
    d.erfolgreich += 1
    if (d.arten.indexOf(e.art) < 0) d.arten.push(e.art)
  }
  e.tag = tag
  s.laufend = s.laufend.filter((x) => x !== e)
  e.abgeschlossen_am = e.ende
  s.abgeschlossen.push(e)
  void art
}

/**
 * Abrechnung eines Tages um Mitternacht: Durchschnitt der Sterne aller Einsätze, XP daraus, und Freischaltung der
 * nächsten Einsatzart. Regel 3 (Wunsch vom 11.11.2026): Nach einem 5-Sterne-Tag, also einem Tagesdurchschnitt von
 * mindestens 4,9 (verfallene Einsätze zählen mit 0 Sternen), wird genau eine Einsatzart freigeschaltet, die nächste
 * aus freischaltKandidaten. Erst dann, aber dann von selbst: kein Level und kein bestimmter Einsatz am selben Tag
 * nötig. Übernommen wird sie danach mit einem Tipp, kostenlos (EINSATZARTEN_KOSTENLOS, 16.11.2026).
 * Seit 17.11.2026 kommt die Einsatzart aus der festen FREISCHALTREIHE. Steht dort als Nächstes ein Meilenstein (Gebäude
 * bauen), wird der Tag als Guthaben gemerkt und eingelöst, sobald das Gebäude steht (reiheWeiter).
 */
const FREISCHALT_SCHNITT = 4.9

/** Tagesdurchschnitt, auf eine Nachkommastelle gerundet, so wie er angezeigt wird */
const tagesschnitt = (d) => (d.anzahl ? Math.round((d.sterne / d.anzahl) * 10) / 10 : 0)

/** War das ein 5-Sterne-Tag? */
function fuenfSterneTag(d) {
  return d.anzahl > 0 && tagesschnitt(d) >= FREISCHALT_SCHNITT
}

/**
 * Umstellungen der Freischaltregel. Regel 2 (ein Tag nur mit 5-Sterne-Einsätzen): Was nach der alten Regel
 * freigeschaltet, aber noch nicht gekauft wurde, musste neu verdient werden. Regel 3 (Tagesdurchschnitt ab 4,9, eine
 * Einsatzart je Tag, ohne Level): Was schon freigeschaltet ist, bleibt.
 */
function freischaltregel(R, s) {
  if (s.freischaltregel >= 3) return
  if (!(s.freischaltregel >= 2)) {
    const alt = (id) => R.EINSATZARTEN[id] && R.EINSATZARTEN[id].freischaltung && !R.EINSATZARTEN[id].start_level && !s.einsatzarten[id]
    s.freigeschaltet = s.freigeschaltet.filter((id) => !alt(id))
    for (const d of Object.values(s.tage || {})) if (d.freigeschaltet) d.freigeschaltet = d.freigeschaltet.filter((id) => !alt(id))
  }
  s.freischaltregel = 3
}

function tagesabschluss(R, s, tag) {
  const d = s.tage[tag]
  if (!d || d.abgerechnet) return
  d.durchschnitt = tagesschnitt(d)
  d.xp = d.anzahl ? Math.min(TAG_XP_MAX, Math.round(d.durchschnitt * 10 * Math.sqrt(d.anzahl))) : 0
  d.freigeschaltet = []
  if (fuenfSterneTag(d)) {
    const t = tagesende(tag)
    const L = R.FREISCHALTREIHE || []
    reiheWeiter(R, s, t)
    const x = L[s.reihe]
    if (x && !x.art) {
      // Vor dem Meilenstein: Der gute Tag verfällt nicht, er wird gemerkt und eingelöst, sobald das Gebäude steht
      s.freischalt_guthaben = Math.min(R.REIHE_GUTHABEN_MAX || 3, (s.freischalt_guthaben || 0) + 1)
      d.gemerkt = true
    } else if (x && wartetAufLauf(R, s)) {
      // Erst laufen, dann weiter: Der Tag schaltet nichts frei, gemerkt wird er auch nicht
      d.wartet_auf_lauf = wartetAufLauf(R, s)
    } else if (x) {
      schrittFreischalten(R, s, x, t)
      d.freigeschaltet.push(x.art)
      s.reihe += 1
      reiheWeiter(R, s, t)
    }
  }
  d.abgerechnet = true
  // nur die letzten Wochen behalten
  const tage = Object.keys(s.tage).sort()
  for (const t of tage.slice(0, Math.max(0, tage.length - TAGE_BEHALTEN))) if (s.tage[t].abgerechnet) delete s.tage[t]
}

/** Einsatz sofort auslösen (zum Ausprobieren). Ohne `id` eine zufällige gekaufte Art. */
function sofort(stand, id, jetzt, umwelt, R) {
  const s = fortschreiben(stand, jetzt, umwelt, R)
  const wetter = umwelt || ((t) => wetterBei(null, t))
  const gekauft = Object.keys(s.einsatzarten).filter((x) => R.EINSATZARTEN[x] && !R.EINSATZARTEN[x].baustelle)
  if (id && gekauft.indexOf(id) < 0) return { fehler: "Diese Einsatzart ist noch nicht gekauft." }
  if (!gekauft.length) return { fehler: "Noch keine Einsatzart gekauft." }
  const art = id || gekauft[Math.floor(zufall(s.zufall + ":sofort:" + s.zaehler)() * gekauft.length)]
  const e = erzeuge(R, s, art, jetzt, wetter, null)
  e.sofort = true
  return { stand: s, einsatz: e }
}

/** Benutzte Schläuche und Atemschutzgeräte gehen in die Pflege. */
function pflege(R, s, e) {
  const art = R.EINSATZARTEN[e.art]
  if (art.org !== "feuerwehr") return
  const ende = e.plan.zurueck
  let schlauchH = R.ZEITEN.schlauchpflege_h * ausbauFaktor(R, s, "schlauchpflege_faktor")
  let atemH = R.ZEITEN.atemschutz_pflege_h * ausbauFaktor(R, s, "atemschutz_pflege_faktor")
  // Gerätewart mit Lehrgang Schlauchwart oder Atemschutzgerätewart: schneller wieder einsatzbereit
  if (s.geraetewart) {
    schlauchH *= gwPflegeFaktor(R, s, "schlauchpflege_faktor", ende)
    atemH *= gwPflegeFaktor(R, s, "atemschutz_pflege_faktor", ende)
  }
  const benutzt = {}
  for (const g of (art.mindestens.geraete || []).concat((art.optimal && art.optimal.geraete) || [])) {
    for (const alt of g) {
      if (!Object.entries(alt).every(([id, n]) => (e.plan.bestand[id] || 0) >= n)) continue
      for (const [id, n] of Object.entries(alt)) benutzt[id] = Math.max(benutzt[id] || 0, n)
      break
    }
  }
  for (const [id, n] of Object.entries(benutzt)) {
    const g = R.GERAETE[id]
    if (!g) continue
    const h = g.kategorie === "schlauch" ? schlauchH : id === "pressluftatmer" ? atemH : 0
    if (!h) continue
    // aus welchem Fahrzeug bzw. Lager
    let rest = n
    for (const fid of e.plan.fahrzeuge) {
      const f = s.fahrzeuge.find((q) => q.id === fid)
      const da = Math.min(rest, (f && f.beladung[id]) || 0)
      if (da > 0) {
        s.pflege.push({ wo: fid, geraet: id, anzahl: da, bis: ende + Math.round(h * STD) })
        rest -= da
      }
    }
    if (rest > 0 && e.plan.mitgenommen[id]) s.pflege.push({ wo: "lager:feuerwehr", geraet: id, anzahl: Math.min(rest, e.plan.mitgenommen[id]), bis: ende + Math.round(h * STD) })
  }
  // Der Gerätewart tauscht Geräte aus der Pflege gegen frische, sobald das Fahrzeug zurück ist (belege weckt ihn dann)
}

/** Lehrgänge abschließen und abgelaufene Pflege entfernen, die bis `t` vorbei sind. */
function aufraeumen(s, t) {
  for (const p of s.personal) {
    if (p.lehrgang_laeuft && p.lehrgang_laeuft.bis <= t) {
      p.lehrgaenge[p.lehrgang_laeuft.id] = p.lehrgang_laeuft.bis
      p.lehrgang_laeuft = null
    }
    if (p.krankenhaus && p.krankenhaus.bis <= t) p.krankenhaus = null
    if (p.am_fw && p.am_fw.bis <= t) delete p.am_fw
  }
  s.pflege = s.pflege.filter((e) => e.bis > t)
}

/** Nächstes Ereignis bis `bis`: {t, typ, id}. Reihenfolge bei Gleichstand: Ende, Eintreffen, Meldung; dann nach ID. */
function naechstesEreignis(R, s, bis, vorher) {
  let best = null
  const nimm = (t, typ, rang, id) => {
    if (t > bis) return
    if (!best || t < best.t || (t === best.t && (rang < best.rang || (rang === best.rang && id < best.id)))) best = { t, typ, rang, id }
  }
  // Raster für das erneute Alarmieren: jede Minute, nach der ursprünglichen Frist der Einsatzart gröber; dazu sofort,
  // wenn eine Person oder ein Fahrzeug wieder frei wird oder Gerät aus der Pflege kommt
  let raster = 0
  for (const e of s.laufend) {
    if (e.wartet) {
      const art = R.EINSATZARTEN[e.art]
      const r = R.VERFALL && vorher >= e.meldung + art.ablauf_min * MIN ? R.VERFALL.raster_min * MIN : MIN
      if (!raster || r < raster) raster = r
      nimm(e.verfall, "verfall", 0, e.id)
      const ab = nachbarAb(R, e)
      if (ab !== null && ab > vorher) nimm(ab, "warten", 5, "")
    } else if (e.status === "verfallen") nimm(e.ende, "ende", 0, e.id)
    else if (!e.folgen_erzeugt) nimm(e.plan.eintreffen, "eintreffen", 1, e.id)
    else nimm(e.ende, "ende", 0, e.id)
  }
  for (const [id, a] of Object.entries(s.einsatzarten)) nimm(a.naechster, "meldung", 2, id)
  // Angemeldet von außen (Müllabfuhr): Einsatz zu einer festen Zeit an einer festen Stelle
  for (const a of s.angemeldet || []) nimm(a.t, "angemeldet", 2, a.id)
  for (const b of s.baustellen || []) nimm(b.ende, "bau", 3, b.id)
  for (const [tag, d] of Object.entries(s.tage || {})) if (!d.abgerechnet) nimm(tagesende(tag), "tag", 4, tag)
  if (s.training_naechster) nimm(s.training_naechster, "training", 6, "")
  // Gerätewart: nur, wenn es einen gibt (sonst kein Feld und kein Ereignis)
  if (s.geraetewart && s.geraetewart.naechste !== null && s.geraetewart.naechste !== undefined) nimm(s.geraetewart.naechste, "geraetewart", 7, "")
  // Solange ein Einsatz wartet: zu jeder vollen Minute neu alarmieren (festes Raster, damit Teilrechnungen gleich bleiben)
  if (raster) {
    nimm(Math.floor(vorher / raster) * raster + raster, "warten", 5, "")
  }
  return best
}

/**
 * Schreibt den Stand bis `bis` fort. umwelt(t) liefert das Wetter (Schlüssel aus R.WETTER).
 * Gibt einen neuen Stand zurück; der übergebene bleibt unverändert.
 */
function fortschreiben(stand, bis, umwelt, R) {
  const s = kopie(stand)
  bauFelder(s)
  stadtumbau(R, s)
  freischaltregel(R, s)
  rueckkehrerEinziehen(R, s, s.bis)
  einwohnerStart(R, s, s.bis)
  startgeschenk(R, s)
  viertelFelder(R, s)
  reiheWeiter(R, s, s.bis)
  krankenhausVorLevel(R, s)
  naechsteFreischaltung(R, s)
  // eine Millisekunde nach dem letzten Stand, damit das Kaufbuch sie auch direkt nach einem Kauf noch als neu sieht
  erstatteEinsatzarten(R, s, s.bis + 1)
  // Gerätewart (30.11.2026): Gibt es einen und noch kein Feld (älterer Stand, Job vor dieser Version), schaut er gleich nach
  if (!s.geraetewart) gwAnstossen(R, s)
  gleichzeitigUebernehmen(R, s)
  verkaufFelder(R, s)
  if (bis <= s.bis) return s
  const roh = umwelt || ((t) => wetterBei(null, t))
  const wetter = (t) => wetterGestreut(s, roh(t), t)
  levelFreischalten(R, s, s.bis)
  if (!s.training_naechster && R.FITNESS) s.training_naechster = naechstesTraining(R, s.bis)
  let schutz = 0
  let vorher = s.bis
  for (;;) {
    const ev = naechstesEreignis(R, s, bis, vorher)
    if (!ev) break
    vorher = ev.t
    if (++schutz > 200000) throw new Error("Simulation: zu viele Ereignisse")
    aufraeumen(s, ev.t)
    if (ev.typ === "meldung") {
      const art = R.EINSATZARTEN[ev.id]
      const st = s.einsatzarten[ev.id]
      st.nr += 1
      const r = zufall(s.zufall + ":" + ev.id + ":" + st.nr)
      // Mit echten Pegeldaten kommen Hochwasser-Einsätze nur in einer passenden Lage, dann ohne Monatsbedingung
      const pegelF = art.pegel_min && R.PEGEL && s.pegel ? (pegelReicht(R, s, art.pegel_min) ? 1 : 0) : null
      let f = artLevelReicht(R, s, art) && !pausiert(s, art) && !art.muellabfuhr && artViertelOffen(R, s, art) ? (pegelF !== null ? pegelF : bedingungFaktor(art, ev.t, wetter(ev.t))) : 0
      // Großlagen kommen öfter, wenn die Zusammenarbeit gut ist
      if (art.grosslage && R.GROSSLAGE) {
        const z = s.zusammenarbeit || []
        f *= z.length ? R.GROSSLAGE.faktor_basis + (R.GROSSLAGE.faktor_je_stern * z.reduce((n, x) => n + x.sterne, 0)) / z.length : R.GROSSLAGE.ohne_zusammenarbeit
      }
      // Baustellen-Einsätze nur, solange eine passende Baustelle läuft
      const bst = art.baustelle ? s.baustellen.find((b) => { const ph = bauPhase(R, b, ev.t); return ph && (!art.phasen || art.phasen.indexOf(ph.id) >= 0) }) : null
      // Wartet schon ein Einsatz dieser Art auf Kräfte, kommt kein zweiter dazu
      // Ebenso, wenn an allen Orten der Art gerade schon einer läuft
      const wartetSchon = s.laufend.some((x) => x.wartet && x.art === ev.id) || (!art.baustelle && alleOrteBesetzt(R, s, art, ev.id))
      if (f > 0 && (!art.baustelle || (bst && ortErlaubt(R, s, art, "baustelle:" + bst.id))) && r() < Math.min(1, f) && !wartetSchon) erzeuge(R, s, ev.id, ev.t, wetter, null, bst ? "baustelle:" + bst.id : undefined)
      st.naechster = ev.t + Math.round(art.intervall_min * MIN * (0.7 + 0.6 * r()) / Math.max(1, f))
    } else if (ev.typ === "angemeldet") {
      const a = s.angemeldet.find((x) => x.id === ev.id)
      s.angemeldet = s.angemeldet.filter((x) => x !== a)
      const art = R.EINSATZARTEN[a.art]
      if (art && s.einsatzarten[a.art] && artLevelReicht(R, s, art) && !pausiert(s, art)) erzeuge(R, s, a.art, ev.t, wetter, null, "punkt:" + Math.round(a.x * 10) / 10 + ":" + Math.round(a.z * 10) / 10)
    } else if (ev.typ === "warten") {
      versucheWartende(R, s, ev.t, wetter)
    } else if (ev.typ === "verfall") {
      const e = s.laufend.find((x) => x.id === ev.id)
      e.wartet = false
      e.status = "verfallen"
      e.grund = e.grund || "Keine Einsatzkraft verfügbar."
      e.ende = e.verfall
      meldePartner(s, e)
    } else if (ev.typ === "geraetewart") {
      geraetewartTakt(R, s, ev.t)
    } else if (ev.typ === "tag") {
      tagesabschluss(R, s, ev.id)
      // Neue Einsatzart: Der Gerätewart prüft die Beladung
      gwWecken(s, ev.t)
    } else if (ev.typ === "training") {
      training(R, s, ev.t)
    } else if (ev.typ === "bau") {
      const b = s.baustellen.find((x) => x.id === ev.id)
      if (!b.wetter_geprueft) {
        b.wetter_geprueft = true
        const verlust = wetterVerzug(R, b, wetter)
        if (verlust >= MIN) {
          b.verzug_ms = verlust
          b.ende += verlust
          continue
        }
      }
      fertigstellen(R, s, b, ev.t)
      // Ein fertiges Gebäude kann ein Meilenstein der Reihe sein: Guthaben gleich einlösen
      reiheWeiter(R, s, ev.t)
      gwWecken(s, ev.t)
    } else {
      const e = s.laufend.find((x) => x.id === ev.id)
      if (ev.typ === "eintreffen") folgen(R, s, e, wetter)
      else abschliessen(R, s, e)
    }
  }
  aufraeumen(s, bis)
  s.bis = bis
  reiheWeiter(R, s, bis)
  naechsteFreischaltung(R, s)
  verkaufFelder(R, s)
  return s
}

// ---------- Gerätewart (30.11.2026, docs/einsatzspiel/GERAETEWART.md) ----------
//
// Hat jemand aus der Feuerwehr den Job Gerätewart, belädt und entlädt er die Fahrzeuge selbst: Er rechnet eine
// Sollbeladung für die Einsatzarten (gwSoll), packt sie nur, wenn sie besser ist als die jetzige (gwWertung), Fahrzeug
// für Fahrzeug mit echter Packzeit (s.geraetewart.arbeit, Ereignis "geraetewart"), und packt beim Alarm um, wenn das
// Nötige auf keinem Fahrzeug liegt (plane, Faktor "umpacken"). Ohne Gerätewart gibt es kein Feld und kein Ereignis:
// Alles bleibt wie bisher. Festgehaltene Fahrzeuge (automatisch: false) fasst er nicht an.

/** Gerätewarte, die packen: Job Gerätewart und Mitglied der Feuerwehr. */
function geraetewarte(R, s) {
  if (!R.GERAETEWART || !R.ARBEITGEBER || !R.ARBEITGEBER.geraetewart) return []
  return (s.personal || []).filter((p) => p.beruf === "dorf" && p.arbeitgeber === "geraetewart" && istMitglied(p, "feuerwehr"))
}

/** Wirkung der Gerätewart-Lehrgänge einer Person: packen (Faktor), parallel, schlauchpflege_faktor, atemschutz_pflege_faktor. */
function gwLehrgaenge(R, p, t) {
  const w = { packen: 1, parallel: R.GERAETEWART.parallel || 1, schlauchpflege_faktor: 1, atemschutz_pflege_faktor: 1 }
  for (const [id, l] of Object.entries(R.LEHRGAENGE)) {
    if (!l.gw || !hatLehrgang(p, id, t)) continue
    if (l.gw.packen) w.packen *= l.gw.packen
    if (l.gw.parallel) w.parallel = Math.max(w.parallel, l.gw.parallel)
    if (l.gw.schlauchpflege_faktor) w.schlauchpflege_faktor = Math.min(w.schlauchpflege_faktor, l.gw.schlauchpflege_faktor)
    if (l.gw.atemschutz_pflege_faktor) w.atemschutz_pflege_faktor = Math.min(w.atemschutz_pflege_faktor, l.gw.atemschutz_pflege_faktor)
  }
  return w
}

/** Faktor auf die Packzeit: Erfahrung (abnehmender Ertrag) mal Lehrgänge. */
function packFaktor(R, p, t) {
  const G = R.GERAETEWART
  const n = p.packen || 0
  return (G.erfahrung_min + ((1 - G.erfahrung_min) * G.erfahrung_halb) / (G.erfahrung_halb + n)) * gwLehrgaenge(R, p, t).packen
}

/** Ladeplätze einer Geräteliste für die Packzeit (kleine Teile zählen mit slot_min). */
function packSlots(R, liste) {
  let n = 0
  for (const [id, k] of Object.entries(liste || {})) if (R.GERAETE[id] && k > 0) n += Math.max(R.GERAETEWART.slot_min, R.GERAETE[id].slots) * k
  return n
}

/** Packzeit in Sekunden für so viele Ladeplätze; alarm: schnell beim Alarm. */
function packSekunden(R, p, t, slots, alarm) {
  const G = R.GERAETEWART
  const roh = alarm ? G.alarm_grund_s + G.alarm_je_slot_s * slots : G.grund_s + G.je_slot_s * slots
  return Math.round(roh * packFaktor(R, p, t))
}

/** Pflegefaktor durch einen Gerätewart mit Lehrgang (Schlauchwart, Atemschutzgerätewart), sonst 1. */
function gwPflegeFaktor(R, s, art, t) {
  let f = 1
  for (const p of geraetewarte(R, s)) f = Math.min(f, gwLehrgaenge(R, p, t)[art])
  return f
}

/** Den Gerätewart zu einem Zeitpunkt wecken (frühestens dann prüft er die Beladung neu). */
function gwWecken(s, t) {
  const G = s.geraetewart
  if (!G || !(t >= 0)) return
  G.naechste = G.naechste === null || G.naechste === undefined ? t : Math.min(G.naechste, t)
}

/** Nach einer Änderung von außen (Kauf, Job, Beladung von Hand): Gerätewart-Feld anlegen und jetzt prüfen lassen. */
function gwAnstossen(R, s) {
  if (!s.geraetewart) {
    if (!geraetewarte(R, s).length) return
    s.geraetewart = { arbeit: [], naechste: null }
  }
  gwWecken(s, s.bis)
}

/** Packarbeit an Fahrzeugen oder einer Person abbrechen (Alarm, Festhalten); das Fahrzeug behält, was schon drauf ist. */
function gwAbbrechen(s, fahrzeuge, personen) {
  const G = s.geraetewart
  if (!G || !G.arbeit.length) return
  G.arbeit = G.arbeit.filter((a) => fahrzeuge.indexOf(a.fahrzeug) < 0 && personen.indexOf(a.wer) < 0)
}

/** Feuerwehr-Einsatzarten, die kommen können: übernommene und ihre Folgeeinsätze (Reihenfolge des Regelwerks). */
function gwArten(R, s) {
  const dabei = {}
  const offen = Object.keys(s.einsatzarten || {})
  while (offen.length) {
    const id = offen.shift()
    const a = R.EINSATZARTEN[id]
    if (!a || dabei[id]) continue
    dabei[id] = true
    for (const f of a.folge || []) offen.push(f)
    if (a.zufall && a.zufall.folge_bei_echt) offen.push(a.zufall.folge_bei_echt)
  }
  return Object.keys(R.EINSATZARTEN).filter((id) => dabei[id] && R.EINSATZARTEN[id].org === "feuerwehr" && !R.EINSATZARTEN[id].baustelle)
}

const istMotor = (R, f) => !R.FAHRZEUGE[f.typ].gezogen && !R.FAHRZEUGE[f.typ].anhaenger && R.FAHRZEUGE[f.typ].tempo_kmh > 6

/** Slots einer Beladung (nur Geräte). */
function slotsVon(R, liste) {
  let n = 0
  for (const [id, k] of Object.entries(liste)) if (R.GERAETE[id]) n += R.GERAETE[id].slots * k
  return n
}

/**
 * Wie gut eine Beladung die Einsatzarten abdeckt, so wie die Leitstelle disponiert (bis zu drei Fahrzeuge zusammen,
 * Anhänger nur mit Zugfahrzeug): je Art 1000 für die Pflicht, 10 je erfüllter optimaler Gruppe, minus 1 je Fahrzeug;
 * ohne Pflicht 10 je erfüllter Pflichtgruppe. beladungen: Fahrzeug-ID → verfügbare Geräte.
 */
function gwWertung(R, s, t, fahrzeuge, beladungen, arten) {
  const mengen = []
  for (const auswahl of teilmengen(fahrzeuge, 3)) {
    if (!auswahl.length) continue
    const motor = auswahl.filter((f) => istMotor(R, f))
    if (auswahl.some((a) => R.FAHRZEUGE[a.typ].anhaenger && !motor.some((f) => (R.FAHRZEUGE[a.typ].voraussetzung_fahrzeug || []).indexOf(f.typ) >= 0))) continue
    const b = {}
    for (const f of auswahl) addiere(b, beladungen[f.id] || {})
    addiere(b, merkmale(R, motor))
    mengen.push({ b, n: auswahl.length })
  }
  let summe = 0
  for (const id of arten) {
    const a = R.EINSATZARTEN[id]
    const mind = (a.mindestens && a.mindestens.geraete) || []
    const opt = (a.optimal && a.optimal.geraete) || []
    let best = 0
    for (const m of mengen) {
      const fm = fehlendeGruppen(mind, m.b).length
      const w = fm ? 10 * (mind.length - fm) : 1000 + 10 * (opt.length - fehlendeGruppen(opt, m.b).length) - m.n
      if (w > best) best = w
    }
    summe += best
  }
  // Gleichzeitige Einsätze: weitere Fahrzeuge, die die Pflicht einer Einsatzart allein abdecken (Reserve, kleiner gewichtet
  // als jede optimale Gruppe, damit nie Ausstattung für Reserve geopfert wird)
  const G = R.GLEICHZEITIG
  if (G && G.reserve_fahrzeuge > 0) {
    const einzeln = fahrzeuge.filter((f) => istMotor(R, f)).map((f) => addiere(addiere({}, beladungen[f.id] || {}), merkmale(R, [f])))
    for (const id of arten) {
      const mind = (R.EINSATZARTEN[id].mindestens && R.EINSATZARTEN[id].mindestens.geraete) || []
      if (!mind.length) continue
      const k = einzeln.filter((b) => !fehlendeGruppen(mind, b).length).length
      summe += 3 * Math.min(G.reserve_fahrzeuge, Math.max(0, k - 1))
    }
  }
  return summe
}

/**
 * Sollbeladung der automatisch beladenen Fahrzeuge auf der Wache: Fahrzeug-ID → verfügbare Geräte. Zuerst die Pflicht
 * jeder Einsatzart, möglichst ganz auf einem Fahrzeug (das, auf dem am wenigsten dazukommt), dann Pflicht und optimale
 * Ausstattung zusammen. Was sonst schon auf einem Fahrzeug liegt und nicht gebraucht wird, bleibt dort, solange Platz
 * ist. Geräte in der Pflege zählen nicht (sie kommen ins Lager). Hängt nur von den Mengen ab, nicht davon, wo etwas
 * gerade liegt, damit der Gerätewart nicht hin und her packt.
 */
function gwSoll(R, s, t, arten) {
  const org = "feuerwehr"
  const alle = s.fahrzeuge.filter((f) => R.FAHRZEUGE[f.typ] && R.FAHRZEUGE[f.typ].org === org && frei(f, t))
  const auto = alle.filter((f) => f.automatisch !== false)
  if (!auto.length) return null
  const pool = bestandVon(s, "lager:" + org, (s.lager && s.lager[org]) || {}, t)
  for (const f of auto) addiere(pool, bestandVon(s, f.id, f.beladung, t))
  const fest = {}
  for (const f of alle) if (f.automatisch === false) addiere(fest, bestandVon(s, f.id, f.beladung, t))
  addiere(fest, merkmale(R, alle.filter((f) => istMotor(R, f))))
  const rang = (f) => (R.FAHRZEUGE[f.typ].gezogen ? 2 : R.FAHRZEUGE[f.typ].anhaenger ? 1 : 0)
  const reihe = auto.slice().sort((a, b) => rang(a) - rang(b) || R.FAHRZEUGE[b.typ].slots - R.FAHRZEUGE[a.typ].slots || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0))
  const L = {}
  const belegt = {}
  for (const f of reihe) {
    L[f.id] = {}
    belegt[f.id] = 0
  }
  const genutzt = {}
  const passt = (f, D) => {
    const neu = Object.assign({}, L[f.id])
    const extra = {}
    for (const [id, n] of Object.entries(D)) {
      if (n > (neu[id] || 0)) {
        extra[id] = n - (neu[id] || 0)
        neu[id] = n
      }
    }
    for (const [id, n] of Object.entries(extra)) if ((genutzt[id] || 0) + n > (pool[id] || 0)) return null
    const x = slotsVon(R, extra)
    if (belegt[f.id] + x > R.FAHRZEUGE[f.typ].slots + 1e-9) return null
    return { neu, extra, x }
  }
  const zuweisen = (D) => {
    if (!Object.keys(D).length) return true
    let best = null
    for (const f of reihe) {
      const r = passt(f, D)
      if (!r) continue
      if (!best || r.x < best.r.x - 1e-9) best = { f, r }
    }
    if (!best) return false
    L[best.f.id] = best.r.neu
    belegt[best.f.id] += best.r.x
    addiere(genutzt, best.r.extra)
    return true
  }
  const maxVon = (liste) => {
    const m = {}
    for (const alt of liste) for (const [id, n] of Object.entries(alt)) m[id] = Math.max(m[id] || 0, n)
    return m
  }
  // Je Gruppe die Alternative mit den wenigsten Ladeplätzen, die es überhaupt gibt; was festgehaltene Fahrzeuge oder
  // Fahrzeugmerkmale schon abdecken, braucht er nicht
  const waehle = (gruppen) => {
    const aus = []
    for (const g of gruppen || []) {
      if (!fehlendeGruppen([g], fest).length) continue
      let best = null
      for (const alt of g) {
        if (!Object.entries(alt).every(([id, n]) => R.GERAETE[id] && (pool[id] || 0) >= n)) continue
        const x = slotsVon(R, alt)
        if (!best || x < best.x) best = { alt, x }
      }
      if (best) aus.push(best.alt)
    }
    return aus
  }
  const bedarf = arten.map((id) => {
    const a = R.EINSATZARTEN[id]
    return { mind: waehle(a.mindestens && a.mindestens.geraete), opt: waehle(a.optimal && a.optimal.geraete) }
  })
  for (const b of bedarf) if (!zuweisen(maxVon(b.mind))) for (const alt of b.mind) zuweisen(alt)
  for (const b of bedarf) if (b.opt.length && !zuweisen(maxVon(b.mind.concat(b.opt)))) for (const alt of b.opt) zuweisen(alt)
  // Gleichzeitige Einsätze (GLEICHZEITIG.reserve_fahrzeuge): Mit übrigem Gerät bekommen weitere Fahrzeuge mit Motor die
  // Pflicht einer Einsatzart, damit sie allein ausrücken können. Nur die Pflicht: Ersatz für die optimale Ausstattung
  // (etwa Schläuche) bleibt im Lager, damit der Gerätewart nach der Pflege tauschen kann (GLEICHZEITIG.md, Abschnitt 4)
  const G = R.GLEICHZEITIG
  if (G && G.reserve_fahrzeuge > 0) {
    const motor = reihe.filter((f) => istMotor(R, f))
    const deckt = (f, gruppen) => {
      const b = addiere(addiere({}, L[f.id]), merkmale(R, [f]))
      return !fehlendeGruppen(gruppen, b).length
    }
    // Was einem Fahrzeug für die Gruppen fehlt, je Gruppe die kleinste Alternative aus dem, was noch übrig ist
    const fehltAuf = (f, gruppen) => {
      const b = addiere(addiere({}, L[f.id]), merkmale(R, [f]))
      const D = {}
      for (const g of gruppen) {
        if (!fehlendeGruppen([g], b).length) continue
        let best = null
        for (const alt of g) {
          if (!Object.entries(alt).every(([id, n]) => R.GERAETE[id] && (pool[id] || 0) - (genutzt[id] || 0) >= Math.max(0, n - (L[f.id][id] || 0)))) continue
          const x = slotsVon(R, alt)
          if (!best || x < best.x) best = { alt, x }
        }
        if (!best) return null
        for (const [id, n] of Object.entries(best.alt)) D[id] = Math.max(D[id] || 0, n)
      }
      return D
    }
    const auf = (f, D) => {
      const r = passt(f, Object.assign({}, L[f.id], D))
      if (!r) return false
      L[f.id] = r.neu
      belegt[f.id] += r.x
      addiere(genutzt, r.extra)
      return true
    }
    for (let runde = 0; runde < G.reserve_fahrzeuge; runde++) {
      for (const id of arten) {
        const a = R.EINSATZARTEN[id]
        const mind = (a.mindestens && a.mindestens.geraete) || []
        if (!mind.length) continue
        const sitze = (f) => R.FAHRZEUGE[f.typ].besatzung[0] + R.FAHRZEUGE[f.typ].besatzung[1]
        const ziele = motor.filter((f) => sitze(f) >= ((a.mindestens && a.mindestens.personen) || 1))
        // schon so viele Fahrzeuge mit der Pflicht, wie diese Runde verlangt?
        if (ziele.filter((f) => deckt(f, mind)).length >= runde + 2) continue
        // Verteilen: zuerst Fahrzeuge, die bisher für wenige Einsatzarten gepackt sind, dann wo am wenigsten dazukommt
        const arbeit = (f) => arten.filter((x) => R.EINSATZARTEN[x].mindestens && (R.EINSATZARTEN[x].mindestens.geraete || []).length && deckt(f, R.EINSATZARTEN[x].mindestens.geraete)).length
        let best = null
        for (const f of ziele) {
          if (deckt(f, mind)) continue
          const D = fehltAuf(f, mind)
          if (!D) continue
          const r = passt(f, Object.assign({}, L[f.id], D))
          if (!r) continue
          const n = arbeit(f)
          if (!best || n < best.n || (n === best.n && r.x < best.r.x - 1e-9)) best = { f, r, n }
        }
        if (best) auf(best.f, fehltAuf(best.f, mind))
      }
    }
  }
  // Was nicht gebraucht wird, bleibt liegen, wo es ist
  const rest = {}
  for (const id of Object.keys(pool)) rest[id] = pool[id] - (genutzt[id] || 0)
  const platzFuer = (f, id) => {
    const sl = R.GERAETE[id] ? R.GERAETE[id].slots : 0
    return sl > 0 ? Math.floor((R.FAHRZEUGE[f.typ].slots - belegt[f.id] + 1e-9) / sl) : Infinity
  }
  for (const f of reihe) {
    const da = bestandVon(s, f.id, f.beladung, t)
    for (const id of Object.keys(da).sort()) {
      const k = Math.min(da[id] - (L[f.id][id] || 0), rest[id] || 0, platzFuer(f, id))
      if (k > 0) {
        L[f.id][id] = (L[f.id][id] || 0) + k
        belegt[f.id] += k * (R.GERAETE[id] ? R.GERAETE[id].slots : 0)
        rest[id] -= k
      }
    }
  }
  // Passt der Rest nicht ins Lager, kommt er auf ein Fahrzeug mit Platz (große Teile zuerst)
  const geb = gebaeudeVon(R, org)
  const lagerMax = R.GEBAEUDE[geb][s.gebaeude[geb] || 0].lager_slots
  let lager = slotsVon(R, rest)
  for (const p of s.pflege) if (p.bis > t && (p.wo === "lager:" + org || auto.some((f) => f.id === p.wo)) && R.GERAETE[p.geraet]) lager += R.GERAETE[p.geraet].slots * p.anzahl
  if (lager > lagerMax + 1e-9) {
    const ids = Object.keys(rest).filter((id) => rest[id] > 0 && R.GERAETE[id] && R.GERAETE[id].slots > 0).sort((a, b) => R.GERAETE[b].slots - R.GERAETE[a].slots || (a < b ? -1 : 1))
    for (const id of ids) {
      for (const f of reihe) {
        if (lager <= lagerMax + 1e-9) break
        const k = Math.min(rest[id], platzFuer(f, id), Math.ceil((lager - lagerMax - 1e-9) / R.GERAETE[id].slots))
        if (k > 0) {
          L[f.id][id] = (L[f.id][id] || 0) + k
          belegt[f.id] += k * R.GERAETE[id].slots
          rest[id] -= k
          lager -= k * R.GERAETE[id].slots
        }
      }
    }
  }
  return { soll: L, reihe, alle }
}

/** Was auf ein Fahrzeug muss und was runter (Geräte in der Pflege immer runter, ins Lager zur Pflege). */
function gwUnterschied(s, f, soll, t) {
  const ein = {}
  const aus = {}
  const ids = Object.keys(Object.assign({}, f.beladung, soll)).sort()
  for (const id of ids) {
    const ist = f.beladung[id] || 0
    const pf = Math.min(ist, inPflege(s, f.id, id, t))
    const da = ist - pf
    const z = soll[id] || 0
    if (z > da) ein[id] = z - da
    const runter = pf + Math.max(0, da - z)
    if (runter > 0) aus[id] = runter
  }
  return { ein, aus }
}

/** Pflege-Einträge von einem Ort an einen anderen umhängen (Gerät in der Pflege zieht mit um). */
function pflegeUmhaengen(s, von, nach, id, n, t) {
  let rest = n
  for (const p of s.pflege) {
    if (rest <= 0) break
    if (p.wo !== von || p.geraet !== id || p.bis <= t) continue
    if (p.anzahl <= rest) {
      p.wo = nach
      rest -= p.anzahl
    } else {
      p.anzahl -= rest
      s.pflege.push({ wo: nach, geraet: id, anzahl: rest, bis: p.bis })
      rest = 0
    }
  }
  return n - rest
}

/**
 * Eine Packarbeit abschließen: erst ausräumen (Pflege zuerst, so weit das Lager reicht), dann einräumen, so weit Platz
 * auf dem Fahrzeug ist. trocken: nur zählen, wie viele Teile sich bewegen würden (vor dem Anfangen).
 */
function gwFertig(R, s, a, t, trocken) {
  const f = s.fahrzeuge.find((x) => x.id === a.fahrzeug)
  const p = s.personal.find((x) => x.id === a.wer)
  if (!f || !p) return 0
  const org = "feuerwehr"
  const L = (s.lager && s.lager[org]) || {}
  const geb = gebaeudeVon(R, org)
  const lagerMax = R.GEBAEUDE[geb][s.gebaeude[geb] || 0].lager_slots
  const lagerFrei = bestandVon(s, "lager:" + org, L, t)
  let raum = lagerMax - lagerSlots(R, s, org)
  for (const [id, n] of Object.entries(a.ein)) raum += Math.min(n, lagerFrei[id] || 0) * (R.GERAETE[id] ? R.GERAETE[id].slots : 0)
  let belegt = fahrzeugSlots(R, f)
  const runter = []
  for (const id of Object.keys(a.aus).sort()) {
    const sl = R.GERAETE[id] ? R.GERAETE[id].slots : 0
    let k = Math.min(a.aus[id], f.beladung[id] || 0)
    if (sl > 0) k = Math.min(k, Math.max(0, Math.floor((raum + 1e-9) / sl)))
    if (k <= 0) continue
    runter.push([id, k])
    raum -= k * sl
    belegt -= k * sl
  }
  const rauf = []
  for (const id of Object.keys(a.ein).sort()) {
    const sl = R.GERAETE[id] ? R.GERAETE[id].slots : 0
    const zurueck = (runter.find((x) => x[0] === id) || [id, 0])[1] - Math.min((runter.find((x) => x[0] === id) || [id, 0])[1], inPflege(s, f.id, id, t))
    let k = Math.min(a.ein[id], (lagerFrei[id] || 0) + zurueck)
    if (sl > 0) k = Math.min(k, Math.max(0, Math.floor((R.FAHRZEUGE[f.typ].slots - belegt + 1e-9) / sl)))
    if (k <= 0) continue
    rauf.push([id, k])
    belegt += k * sl
  }
  if (trocken) return runter.length + rauf.length
  s.lager[org] = L
  for (const [id, k] of runter) {
    // Was in der Pflege ist, zuerst: Es geht mit ins Lager (zur Schlauchwäsche, Atemschutzwerkstatt)
    pflegeUmhaengen(s, f.id, "lager:" + org, id, Math.min(k, inPflege(s, f.id, id, t)), t)
    f.beladung[id] -= k
    if (!f.beladung[id]) delete f.beladung[id]
    L[id] = (L[id] || 0) + k
  }
  for (const [id, k] of rauf) {
    L[id] -= k
    if (!L[id]) delete L[id]
    f.beladung[id] = (f.beladung[id] || 0) + k
  }
  p.packen = (p.packen || 0) + 1
  return runter.length + rauf.length
}

/**
 * Der Gerätewart schaut nach: fertige Arbeit abschließen, abbrechen, was nicht mehr geht, neue Arbeit anfangen, wenn die
 * Sollbeladung besser ist als die jetzige, und den nächsten Zeitpunkt merken, an dem sich etwas ändern kann.
 */
function geraetewartTakt(R, s, t) {
  const gws = geraetewarte(R, s)
  const G = s.geraetewart
  if (!G) return
  if (!gws.length) {
    G.arbeit = []
    G.naechste = null
    return
  }
  for (const a of G.arbeit) if (a.bis <= t) gwFertig(R, s, a, t)
  G.arbeit = G.arbeit.filter((a) => {
    if (a.bis <= t) return false
    const f = s.fahrzeuge.find((x) => x.id === a.fahrzeug)
    const p = gws.find((x) => x.id === a.wer)
    return Boolean(f && f.automatisch !== false && frei(f, t) && p && verfuegbar(p, t))
  })
  const platz = []
  for (const p of gws) {
    if (!verfuegbar(p, t)) continue
    const n = gwLehrgaenge(R, p, t).parallel - G.arbeit.filter((a) => a.wer === p.id).length
    for (let i = 0; i < n; i++) platz.push(p)
  }
  if (platz.length) {
    const arten = gwArten(R, s)
    const r = gwSoll(R, s, t, arten)
    if (r) {
      const ist = {}
      const neu = {}
      for (const f of r.alle) {
        ist[f.id] = bestandVon(s, f.id, f.beladung, t)
        neu[f.id] = f.automatisch === false ? ist[f.id] : r.soll[f.id]
      }
      const vorher = gwWertung(R, s, t, r.alle, ist, arten)
      const nachher = gwWertung(R, s, t, r.alle, neu, arten)
      // Neu gepackt wird nur, wenn es besser wird; Geräte in der Pflege tauscht er immer gegen frische aus dem Lager
      const auftraege = []
      for (const f of r.reihe) {
        if (G.arbeit.some((a) => a.fahrzeug === f.id)) continue
        let u = gwUnterschied(s, f, r.soll[f.id], t)
        if (!(nachher > vorher)) {
          // Nicht besser: nur Geräte aus der Pflege gegen frische tauschen
          const tausch = { ein: {}, aus: {}, tausch: true }
          for (const id of Object.keys(u.aus)) {
            const pf = Math.min(f.beladung[id] || 0, inPflege(s, f.id, id, t))
            if (pf > 0) tausch.ein[id] = tausch.aus[id] = pf
          }
          u = tausch
        }
        if (!Object.keys(u.ein).length && !Object.keys(u.aus).length) continue
        auftraege.push({ f, u, zuerst: Object.keys(u.aus).length ? 0 : 1 })
      }
      auftraege.sort((a, b) => a.zuerst - b.zuerst)
      const lagerFrei = bestandVon(s, "lager:feuerwehr", (s.lager && s.lager.feuerwehr) || {}, t)
      for (const x of auftraege) {
        if (!platz.length) break
        // Einräumen nur, was jetzt im Lager liegt; der Rest kommt, wenn ein anderes Fahrzeug ausgeräumt ist
        const ein = {}
        for (const [id, n] of Object.entries(x.u.ein)) {
          const k = Math.min(n, lagerFrei[id] || 0)
          if (k > 0) {
            ein[id] = k
            lagerFrei[id] -= k
          }
        }
        // Beim reinen Tausch geht nur runter, was gleich ersetzt wird
        const aus = x.u.tausch ? Object.assign({}, ein) : x.u.aus
        if (!gwFertig(R, s, { fahrzeug: x.f.id, wer: platz[0].id, ein, aus }, t, true)) continue
        const p = platz.shift()
        const slots = packSlots(R, ein) + packSlots(R, aus)
        G.arbeit.push({ fahrzeug: x.f.id, wer: p.id, ab: t, bis: t + packSekunden(R, p, t, slots, false) * 1000, ein, aus })
      }
    }
  }
  // Wann sich wieder etwas ändern kann: Arbeit fertig, Person oder Fahrzeug wieder frei, Pflege vorbei
  let n = null
  const nimm = (x) => {
    if (x > t && (n === null || x < n)) n = x
  }
  for (const a of G.arbeit) nimm(a.bis)
  for (const p of gws) {
    nimm(p.belegt_bis || 0)
    if (p.lehrgang_laeuft) nimm(p.lehrgang_laeuft.bis)
    if (p.krankenhaus) nimm(p.krankenhaus.bis)
  }
  for (const f of s.fahrzeuge) if (R.FAHRZEUGE[f.typ] && R.FAHRZEUGE[f.typ].org === "feuerwehr") nimm(f.belegt_bis || 0)
  for (const p of s.pflege) nimm(p.bis)
  G.naechste = n
}

/** Ein Gerätewart, der beim Alarm umpacken kann (nicht im Einsatz, Lehrgang oder Krankenhaus), sonst null. */
function gwAmAlarm(R, s, t) {
  const p = geraetewarte(R, s).find((x) => verfuegbar(x, t))
  return p || null
}

/**
 * Umpacken beim Alarm: Was der Auswahl fehlt (Pflicht, dann optimal), holt der Gerätewart aus dem Lager oder von einem
 * anderen Fahrzeug auf der Wache auf die Fahrzeuge der Auswahl, soweit Platz ist. Liefert bis zu zwei Varianten (nur
 * Pflicht; Pflicht und optimal) mit {zuege, slots, bestand, aus_lager, ms}.
 */
function umpackVarianten(R, s, t, art, auswahl, bestand, lager, gw) {
  const ziele = auswahl.filter((f) => f.automatisch !== false).map((f) => ({ f, platz: R.FAHRZEUGE[f.typ].slots - fahrzeugSlots(R, f) }))
  if (!ziele.some((z) => z.platz > 1e-9)) return []
  const quellen = [{ wo: "lager", da: Object.assign({}, lager) }]
  for (const f of s.fahrzeuge) {
    if (auswahl.indexOf(f) >= 0 || f.automatisch === false || !R.FAHRZEUGE[f.typ] || R.FAHRZEUGE[f.typ].org !== "feuerwehr" || !frei(f, t)) continue
    quellen.push({ wo: f.id, da: bestandVon(s, f.id, f.beladung, t) })
  }
  const mind = (art.mindestens && art.mindestens.geraete) || []
  const opt = (art.optimal && art.optimal.geraete) || []
  const versuch = (mitOpt) => {
    const b = Object.assign({}, bestand)
    const z = ziele.map((x) => ({ f: x.f, platz: x.platz }))
    const q = quellen.map((x) => ({ wo: x.wo, da: Object.assign({}, x.da) }))
    const zuege = []
    let slots = 0
    const gruppen = mind.map((g) => [g, true]).concat(mitOpt ? opt.map((g) => [g, false]) : [])
    for (const [g, pflicht] of gruppen) {
      if (!fehlendeGruppen([g], b).length) continue
      let ok = false
      const alts = g.map((alt) => ({ alt, x: Object.entries(alt).reduce((n, [id, k]) => n + (R.GERAETE[id] ? R.GERAETE[id].slots * Math.max(0, k - (b[id] || 0)) : Infinity), 0) })).sort((x, y) => x.x - y.x)
      for (const { alt } of alts) {
        const noetig = Object.entries(alt).map(([id, k]) => [id, Math.max(0, k - (b[id] || 0))]).filter(([, k]) => k > 0)
        if (noetig.some(([id]) => !R.GERAETE[id])) continue
        if (noetig.some(([id, k]) => q.reduce((n, x) => n + (x.da[id] || 0), 0) < k)) continue
        // Platz auf den Fahrzeugen der Auswahl (erstes mit Platz)
        const z2 = z.map((x) => ({ f: x.f, platz: x.platz }))
        const plan = []
        let passt = true
        for (const [id, k] of noetig) {
          for (let i = 0; i < k && passt; i++) {
            const ziel = z2.find((x) => x.platz + 1e-9 >= R.GERAETE[id].slots)
            if (!ziel) passt = false
            else {
              ziel.platz -= R.GERAETE[id].slots
              plan.push([id, ziel.f.id])
            }
          }
        }
        if (!passt) continue
        for (let i = 0; i < z.length; i++) z[i].platz = z2[i].platz
        for (const [id, nach] of plan) {
          const quelle = q.find((x) => (x.da[id] || 0) > 0)
          quelle.da[id] -= 1
          const zug = zuege.find((x) => x.geraet === id && x.von === quelle.wo && x.nach === nach)
          if (zug) zug.anzahl += 1
          else zuege.push({ geraet: id, anzahl: 1, von: quelle.wo, nach })
          b[id] = (b[id] || 0) + 1
          slots += Math.max(R.GERAETEWART.slot_min, R.GERAETE[id].slots)
        }
        ok = true
        break
      }
      if (!ok && pflicht) return null
    }
    if (!zuege.length) return null
    const ausLager = {}
    for (const x of zuege) if (x.von === "lager") ausLager[x.geraet] = (ausLager[x.geraet] || 0) + x.anzahl
    return { zuege, slots, bestand: b, aus_lager: ausLager, ms: packSekunden(R, gw, t, slots, true) * 1000 }
  }
  const aus = []
  const nurPflicht = fehlendeGruppen(mind, bestand).length ? versuch(false) : null
  if (nurPflicht) aus.push(nurPflicht)
  const alles = opt.length ? versuch(true) : null
  if (alles && !(nurPflicht && alles.zuege.length === nurPflicht.zuege.length)) aus.push(alles)
  return aus
}

/** Umpacken beim Alarm ausführen (einmal je Plan): Geräte wandern, Packarbeit an den Fahrzeugen und am Gerätewart endet. */
function gwUmpackenAnwenden(R, s, u) {
  if (!u || u.erledigt) return
  u.erledigt = true
  const L = (s.lager.feuerwehr = s.lager.feuerwehr || {})
  const beteiligt = []
  for (const z of u.zuege) {
    if (z.von === "lager") {
      L[z.geraet] = (L[z.geraet] || 0) - z.anzahl
      if (L[z.geraet] <= 0) delete L[z.geraet]
    } else {
      const f = s.fahrzeuge.find((x) => x.id === z.von)
      if (f) {
        f.beladung[z.geraet] = (f.beladung[z.geraet] || 0) - z.anzahl
        if (f.beladung[z.geraet] <= 0) delete f.beladung[z.geraet]
        beteiligt.push(f.id)
      }
    }
    const n = s.fahrzeuge.find((x) => x.id === z.nach)
    if (n) {
      n.beladung[z.geraet] = (n.beladung[z.geraet] || 0) + z.anzahl
      beteiligt.push(n.id)
    }
  }
  const p = s.personal.find((x) => x.id === u.wer)
  if (p) p.packen = (p.packen || 0) + 1
  gwAbbrechen(s, beteiligt, [u.wer])
}

/** Text für das Protokoll: „Gerätewart packt um: 2 × B-Schlauch auf TSF“. */
function umpackText(R, s, u) {
  const teile = u.zuege.map((z) => (z.anzahl > 1 ? z.anzahl + " × " : "") + R.GERAETE[z.geraet].name)
  return "Gerätewart packt um: " + teile.join(", ")
}

// ---------- Kaufen und Einrichten ----------

function lagerSlots(R, s, org) {
  return Object.entries(s.lager[org] || {}).reduce((n, [id, k]) => n + (R.GERAETE[id] ? R.GERAETE[id].slots * k : 0), 0)
}

function fahrzeugSlots(R, f) {
  return Object.entries(f.beladung).reduce((n, [id, k]) => n + (R.GERAETE[id] ? R.GERAETE[id].slots * k : 0), 0)
}

function stellplaetzeBelegt(R, s, org) {
  return s.fahrzeuge.filter((f) => R.FAHRZEUGE[f.typ].org === org).reduce((n, f) => n + R.FAHRZEUGE[f.typ].stellplatz, 0)
}

/** Was jede Person ihrer Organisation beim Einzug oder bei der Einstellung mitbringt. */
const GRUNDAUSBILDUNG = { feuerwehr: "tm1", polizei: "pk", rettungsdienst: "rs", werkstatt: "kfz", bauhof: "gemeindearbeit" }

function neuePerson(s, org, haus, jetzt, bewohner) {
  s.zaehler += 1
  const bw = bewohner || {}
  const p = {
    id: "p" + s.zaehler,
    org,
    name: bw.name || "",
    anrede: bw.anrede || "",
    haus,
    beruf: bw.beruf || (org === "polizei" ? "schicht" : org === "rettungsdienst" && haus ? "rettungswache" : org === "buerger" ? "ohne" : "frei"),
    lehrgaenge: {},
    lehrgang_laeuft: null,
    psa: {},
    fitness: 50,
    einsaetze: 0,
    belegt_bis: 0,
  }
  if (GRUNDAUSBILDUNG[org]) p.lehrgaenge[GRUNDAUSBILDUNG[org]] = jetzt
  if (bw.arbeitgeber) p.arbeitgeber = bw.arbeitgeber
  if (bw.aussehen) p.aussehen = bw.aussehen
  if (bw.figur) p.figur = bw.figur
  return p
}

// ---------- Einwohner (Elbe Springs) ----------

/** Alle Einwohner: wer wohnt, und wer in ein Haus im Bau einzieht. */
function einwohnerZahl(s) {
  return s.personal.length + (s.baustellen || []).filter((b) => b.bewohner).length
}

/** Wie viele Einwohner das Level erlaubt (Elbe Springs; bewusst das echte Level: Wirtschaft der Stadt, keine Sperre des Einsatzspiels); Figuren aus Geschichten zählen mit, dürfen aber immer kommen. */
function einwohnerMax(R, s) {
  const E = R.EINWOHNER
  // Wirtschaft der Stadt am echten Level; was die Freischaltreihe als Pflicht verlangt, geht aber immer
  return E ? Math.max(E.grund + E.je_level * (s.level || 0), reiheEinwohner(R, s)) : Infinity
}

/** Einzugsgebühr (roh, vor PREISFAKTOR): steigt mit jedem Einwohner. */
function einzugRoh(R, s) {
  return s.welt === "elbe" && R.EINWOHNER ? R.EINWOHNER.einzug_roh_je * einwohnerZahl(s) : 0
}

/** Name, Anrede und Aussehen, wie sie beim Einzug gewählt wurden (frei wählbar, gekürzt und geprüft). */
function personDaten(roh) {
  const aus = {}
  if (!roh) return aus
  if (typeof roh.name === "string" && roh.name.trim()) aus.name = roh.name.trim().slice(0, 40)
  if (roh.anrede === "Frau" || roh.anrede === "Herr") aus.anrede = roh.anrede
  if (typeof roh.aussehen === "string" && /^[a-z0-9_]{1,24}$/.test(roh.aussehen)) aus.aussehen = roh.aussehen
  return aus
}

/**
 * Job einer Person ändern (Einwohneramt). job: {beruf: "ohne" | "auswaerts" | "dorf", arbeitgeber}. Polizei und
 * Rettungsdienst arbeiten im Schichtdienst ihrer Wache, Werkstatt und Bauhof bei ihrem Betrieb; deren Job steht fest.
 * Gibt {stand} oder {fehler} zurück.
 */
function setzeJob(stand, id, job, R) {
  const s = kopie(stand)
  const p = s.personal.find((x) => x.id === id)
  if (!p) return { fehler: "Unbekannte Person." }
  if (["polizei", "rettungsdienst", "werkstatt", "bauhof"].indexOf(p.org) >= 0) return { fehler: "Der Job gehört zum Dienst und steht fest." }
  const beruf = job && job.beruf
  if (beruf === "ohne" || beruf === "auswaerts") {
    p.beruf = beruf
    delete p.arbeitgeber
    return { stand: s }
  }
  if (beruf !== "dorf") return { fehler: "Bitte einen Job wählen." }
  const ag = R.ARBEITGEBER[job.arbeitgeber]
  if (!ag) return { fehler: "Unbekannter Arbeitsplatz." }
  if (ag.nur_org && !istMitglied(p, ag.nur_org) && p.arbeitgeber !== job.arbeitgeber) return { fehler: nurOrgText(R, ag) }
  if (p.arbeitgeber !== job.arbeitgeber && !freieStellen(R, s, job.arbeitgeber)) return { fehler: "Bei " + ag.name + " ist keine Stelle frei." }
  p.beruf = "dorf"
  p.arbeitgeber = job.arbeitgeber
  gwAnstossen(R, s)
  return { stand: s }
}

/** Fehlertext für Jobs nur für Mitglieder einer Organisation (Gerätewart: Feuerwehr). */
function nurOrgText(R, ag) {
  const o = R.ORGANISATIONEN[ag.nur_org]
  return ag.name + " kann nur werden, wer in der " + ((o && o.name) || ag.nur_org) + " ist. Erst eintreten (Mitgliedschaft im Einwohneramt)."
}

/** Stellen eines Arbeitgebers, beim Gerätewart nach der Stufe des Gerätehauses. */
function stellenVon(R, s, ag) {
  if (ag.stellen_nach && s.gebaeude) {
    const st = ag.stellen_nach.stufen
    return st[Math.min(st.length - 1, s.gebaeude[ag.stellen_nach.gebaeude] || 0)]
  }
  return ag.stellen
}

/** Namen der drei Feuerwehrleute zum Start (umbenennbar). */
const START_KRAEFTE = [
  { name: "Lena Hansen", anrede: "Frau" },
  { name: "Jonas Ahlers", anrede: "Herr" },
  { name: "Malte Brandt", anrede: "Herr" },
]

/**
 * Einmal in Elbe Springs: Zum Start wohnen dort drei Feuerwehrleute (fehlende ziehen sofort ein). Wer schon da ist,
 * bleibt, bekommt seinen Job aber neu von dir: Die Feuerwehr ist Ehrenamt, der Beruf kommt dazu.
 */
function einwohnerStart(R, s, jetzt) {
  if (s.welt !== "elbe" || !R.EINWOHNER || s.einwohner_start) return
  s.einwohner_start = jetzt
  for (const p of s.personal) {
    if (p.org !== "feuerwehr") continue
    p.beruf = "ohne"
    delete p.arbeitgeber
  }
  const da = orgZahl(s, "feuerwehr")
  for (let i = da; i < R.EINWOHNER.start_feuerwehr; i++) {
    const h = wohnhausSofort(R, s, jetzt, "start")
    if (!h) break
    s.personal.push(neuePerson(s, "feuerwehr", h.id, jetzt, Object.assign({ beruf: "ohne" }, START_KRAEFTE[i % START_KRAEFTE.length])))
  }
}

/**
 * Startausrüstung (03.11.2026): In Elbe Springs bekommt die Feuerwehr einmal eine Klappleiter geschenkt, wenn sie noch
 * keine Leiter hat. Sonst kann der erste Einsatz (Katze auf Baum) nicht laufen, solange noch keine Münzen da sind.
 */
function startgeschenk(R, s) {
  if (s.welt !== "elbe" || s.startgeschenk || !R.GERAETE.klappleiter) return
  s.startgeschenk = true
  s.lager.feuerwehr = s.lager.feuerwehr || {}
  const hat = (id) => (s.lager.feuerwehr[id] || 0) + s.fahrzeuge.reduce((n, f) => n + ((f.beladung && f.beladung[id]) || 0), 0)
  if (Object.entries(R.GERAETE).some(([id, g]) => g.org === "feuerwehr" && g.kategorie === "leiter" && hat(id) > 0)) return
  s.lager.feuerwehr.klappleiter = (s.lager.feuerwehr.klappleiter || 0) + 1
}

/** Freie Stellen bei einem Arbeitgeber im Dorf (Bewohner in Häusern, die noch gebaut werden, zählen mit). */
function freieStellen(R, s, id) {
  const ag = R.ARBEITGEBER[id]
  if (!ag) return 0
  if (ag.gebaeude && (s.gebaeude[ag.gebaeude] || 0) < (ag.ab_stufe || 0)) return 0
  const besetzt = s.personal.filter((p) => p.arbeitgeber === id).length + (s.baustellen || []).filter((b) => b.bewohner && b.bewohner.arbeitgeber === id).length
  return Math.max(0, stellenVon(R, s, ag) - besetzt)
}

/** Polizei mit Wohnsitz oder Versetzung, auch in Häusern im Bau. */
function polizeiZahl(s) {
  return s.personal.filter((p) => p.org === "polizei").length + (s.baustellen || []).filter((b) => b.bewohner && b.bewohner.org === "polizei").length
}

/**
 * Wer einzieht: {org, beruf, arbeitgeber}. Feuerwehr: im Dorf (mit freier Stelle) oder pendelt; Polizei: Schichtdienst an
 * der Dienststelle, zählt zu deren Personal. Ohne Angabe (ältere App) wie bisher: Feuerwehr, immer verfügbar.
 * Gibt {bewohner} oder {fehler} zurück.
 */
function pruefeBewohner(R, s, roh) {
  if (s.welt === "elbe" && R.EINWOHNER && einwohnerZahl(s) >= einwohnerMax(R, s))
    return { fehler: "Mehr Einwohner gibt es ab Level " + (einwohnerZahl(s) - R.EINWOHNER.grund + 1) + "." }
  const r = pruefeRolle(R, s, roh)
  if (r.bewohner) Object.assign(r.bewohner, personDaten(roh))
  return r
}

function pruefeRolle(R, s, roh) {
  const org0 = !roh ? "feuerwehr" : roh.org === "rettungsdienst" || roh.org === "polizei" ? null : roh.org === "buerger" && R.EINWOHNER ? "buerger" : "feuerwehr"
  const voll = org0 === "feuerwehr" && feuerwehrVoll(R, s)
  if (voll) return { fehler: voll }
  if (!roh) return { bewohner: { org: "feuerwehr", beruf: s.welt === "elbe" ? "ohne" : "frei" } }
  if (roh.org === "rettungsdienst") {
    if (!orgFrei(R, s, "rettungsdienst")) return { fehler: orgText(R, "rettungsdienst") }
    const st = R.GEBAEUDE.rettungswache[s.gebaeude.rettungswache || 0]
    if (orgZahl(s, "rettungsdienst") >= (st.personal_max || 0)) return { fehler: st.personal_max ? "An der Rettungswache sind alle Stellen besetzt. Erst ausbauen." : "Erst die Rettungswache bauen." }
    return { bewohner: { org: "rettungsdienst", beruf: "rettungswache" } }
  }
  const org = roh.org === "polizei" ? "polizei" : roh.org === "buerger" && R.EINWOHNER ? "buerger" : "feuerwehr"
  if (org === "polizei") {
    const max = R.GEBAEUDE.dienststelle[s.gebaeude.dienststelle].personal_max
    if (polizeiZahl(s) >= max) return { fehler: "Die Dienststelle ist voll besetzt. Erst ausbauen." }
    return { bewohner: { org, beruf: "schicht" } }
  }
  const beruf = roh.beruf
  if (beruf === "auswaerts" || (beruf === "ohne" && R.BERUFE.ohne)) return { bewohner: { org, beruf } }
  if (beruf === "dorf") {
    if (!R.ARBEITGEBER[roh.arbeitgeber]) return { fehler: "Unbekannter Arbeitgeber." }
    if (R.ARBEITGEBER[roh.arbeitgeber].nur_org && R.ARBEITGEBER[roh.arbeitgeber].nur_org !== org) return { fehler: nurOrgText(R, R.ARBEITGEBER[roh.arbeitgeber]) }
    if (!freieStellen(R, s, roh.arbeitgeber)) return { fehler: "Bei " + R.ARBEITGEBER[roh.arbeitgeber].name + " ist keine Stelle frei." }
    return { bewohner: { org, beruf, arbeitgeber: roh.arbeitgeber } }
  }
  if (s.welt === "elbe") return { bewohner: { org, beruf: "ohne" } }
  return { fehler: "Bitte einen Beruf wählen: im Dorf oder auswärts." }
}

/**
 * Kauft etwas. Gibt {stand, preis} oder {fehler} zurück. Münzen bucht der Aufrufer (Route) ab.
 * auftrag: {art, id, ziel?, anzahl?, stufe?}
 */
function kaufe(stand, auftrag, jetzt, R) {
  const s = kopie(stand)
  bauFelder(s)
  stadtumbau(R, s)
  levelFreischalten(R, s, jetzt)
  const art = auftrag.art
  const id = auftrag.id
  const anzahl = Math.max(1, Math.floor(auftrag.anzahl || 1))
  const fehler = (t) => ({ fehler: t })
  const person = () => s.personal.find((p) => p.id === auftrag.ziel)
  const haus = () => s.haeuser.find((h) => h.id === auftrag.ziel)
  let roh = 0
  /** Text im Kaufbuch, sonst "art:id" */
  let buchung = null

  if (art === "einsatzart") {
    const a = R.EINSATZARTEN[id]
    if (!a || a.folge_nur) return fehler("Diese Einsatzart gibt es nicht zu kaufen.")
    if (a.grosslage) return fehler("Großlagen werden nicht gekauft, sie kommen am Ende der Freischaltreihe an 5-Sterne-Tagen von selbst.")
    if (s.einsatzarten[id]) return fehler("Schon gekauft.")
    if (s.freigeschaltet.indexOf(id) < 0) return fehler("Noch nicht freigeschaltet. Das bringt der nächste 5-Sterne-Tag (Tagesdurchschnitt ab 4,9).")
    for (const [g, st] of Object.entries(a.braucht_gebaeude || {})) if ((s.gebaeude[g] || 0) < st) return fehler("Dafür braucht es " + R.GEBAEUDE[g][st].name + ".")
    if (!artViertelOffen(R, s, a)) return fehler(s.welt === "elbe" ? "Das gibt es erst mit dem Viertel " + R.VIERTEL[a.viertel].name + ". Erst das Viertel erschließen." : "Das gibt es nur in Elbe Springs.")
    // Kostenlos seit 16.11.2026: freigeschaltet heißt übernehmen, ohne Münzen
    roh = R.EINSATZARTEN_KOSTENLOS ? 0 : a.preis
    aktiviereArt(R, s, id, jetzt)
  } else if (art === "erschliessung") {
    // Viertel von Elbe Springs erschließen (sofort, die Straßen legt die App)
    const sperre = viertelSperre(R, s, id)
    if (sperre) return fehler(sperre)
    roh = R.VIERTEL[id].preis
    s.viertel = (s.viertel || []).concat([id])
  } else if (art === "gebiet") {
    const sperre = gebietSperre(R, s, id)
    if (sperre) return fehler(sperre)
    roh = gebietPreis(R, id)
    s.gebiete.push(id)
  } else if (art === "wohnhaus") {
    // Elbe Springs: Das Haus steht dort, wo es im Baumodus gesetzt wurde. Die Wege rechnet die Simulation bis Stufe 6
    // noch im Dorf, deshalb gehört zu jedem Wohnhaus der günstigste freie Bauplatz als Lage.
    if (s.welt !== "elbe") return fehler("Wohnhäuser gibt es nur in Elbe Springs.")
    const bp = wohnhausPlatz(R, s)
    if (!bp) return fehler("Es ist kein Platz mehr frei.")
    const bw = pruefeBewohner(R, s, auftrag.bewohner)
    if (bw.fehler) return fehler(bw.fehler)
    roh = bp.preis + einzugRoh(R, s)
    buchung = "wohnhaus:" + bp.id
    s.zaehler += 1
    const h = { id: "h" + s.zaehler, bauplatz: bp.id, gekauft: jetzt, ausbau: [], alarmierung: "sirene", im_bau: true }
    s.haeuser.push(h)
    beginneBau(R, s, jetzt, { art: "haus", ziel: h.id, name: "Wohnhaus", ort: { x: bp.x, z: bp.z }, bauzeit_h: R.BAU.haus_h, klein: false, bewohner: bw.bewohner })
  } else if ((art === "bauplatz" || art === "neubaugebiet") && s.welt === "elbe") {
    return fehler("In Elbe Springs baust du Wohnhäuser im Baumodus.")
  } else if (art === "bauplatz") {
    const bp = bauplatz(R, id)
    if (!bp) return fehler("Diesen Bauplatz gibt es nicht.")
    if (!gebietFrei(R, s, gebietAn(R, bp.x, bp.z))) return fehler("Der Bauplatz liegt noch im Nebel. Erst das Gebiet freischalten.")
    if (bp.neubaugebiet && s.neubaugebiete.indexOf(bp.neubaugebiet) < 0) return fehler("Das Neubaugebiet ist noch nicht erschlossen.")
    if (s.haeuser.some((h) => h.bauplatz === id)) return fehler("Der Bauplatz ist schon bebaut.")
    const bw = pruefeBewohner(R, s, auftrag.bewohner)
    if (bw.fehler) return fehler(bw.fehler)
    roh = bp.preis
    s.zaehler += 1
    // Erst wird gebaut, mit dem fertigen Haus zieht die Bewohnerin oder der Bewohner ein
    const h = { id: "h" + s.zaehler, bauplatz: id, gekauft: jetzt, ausbau: [], alarmierung: "sirene", im_bau: true }
    s.haeuser.push(h)
    beginneBau(R, s, jetzt, { art: "haus", ziel: h.id, name: "Haus auf " + id.toUpperCase(), ort: { x: bp.x, z: bp.z }, bauzeit_h: R.BAU.haus_h, klein: false, bewohner: bw.bewohner })
  } else if (art === "haus_ausbau") {
    const h = haus()
    const a = R.HAUS_AUSBAU[id]
    if (!h || !a || id === "zu_fuss") return fehler("Unbekanntes Haus oder unbekannter Ausbau.")
    if (h.ausbau.indexOf(id) >= 0) return fehler("Schon vorhanden.")
    if (a.voraussetzung && h.ausbau.indexOf(a.voraussetzung) < 0) return fehler("Zuerst " + R.HAUS_AUSBAU[a.voraussetzung].name + ".")
    let bw = null
    if (a.bewohner) {
      bw = pruefeBewohner(R, s, auftrag.bewohner)
      if (bw.fehler) return fehler(bw.fehler)
    }
    roh = a.preis + (a.bewohner ? einzugRoh(R, s) : 0)
    if (a.bauzeit_h) {
      if (imBau(s, "haus_ausbau", h.id)) return fehler("Am Haus wird schon gebaut.")
      const bp = bauplatz(R, h.bauplatz)
      beginneBau(R, s, jetzt, Object.assign({ art: "haus_ausbau", ziel: h.id, ausbau: id, name: a.name.split(" (")[0] + " auf " + h.bauplatz.toUpperCase(), ort: { x: bp.x, z: bp.z }, bauzeit_h: a.bauzeit_h, klein: false }, bw ? { bewohner: bw.bewohner } : {}))
    } else h.ausbau.push(id)
  } else if (art === "alarmierung") {
    const h = haus()
    const a = R.ALARMIERUNG[id]
    if (!h || !a) return fehler("Unbekanntes Haus oder unbekannte Alarmierung.")
    if (h.alarmierung === id) return fehler("Schon vorhanden.")
    roh = a.preis
    h.alarmierung = id
  } else if (art === "lehrgang") {
    const p = person()
    const l = R.LEHRGAENGE[id]
    if (!p || !l || !istMitglied(p, l.org)) return fehler("Unbekannte Person oder unpassender Lehrgang.")
    if (p.lehrgaenge[id] !== undefined) return fehler("Schon abgeschlossen.")
    if (p.lehrgang_laeuft) return fehler("Die Person ist schon in einem Lehrgang.")
    for (const v of l.voraussetzung || []) if (!hatLehrgang(p, v, jetzt)) return fehler("Voraussetzung fehlt: " + R.LEHRGAENGE[v].name + ".")
    for (const [g, st] of Object.entries(l.gebaeude || {})) if ((s.gebaeude[g] || 0) < st) return fehler("Dafür braucht es " + R.GEBAEUDE[g][st].name + ".")
    if (l.fitness_min && fitnessVon(R, p) < l.fitness_min) return fehler("Dafür braucht es Fitness " + l.fitness_min + ". Training im Sportverein hilft.")
    roh = l.preis
    p.lehrgang_laeuft = { id, bis: jetzt + Math.round(l.dauer_h * STD * ausbauFaktor(R, s, "lehrgang_faktor")) }
  } else if (art === "psa") {
    const p = person()
    const porg = (p && auftrag.org) || (p && p.org)
    if (p && !istMitglied(p, porg)) return fehler("Die Person ist nicht in dieser Organisation.")
    const tabelle = p && (porg === "polizei" ? R.PSA_POLIZEI : R.PSA_FEUERWEHR)
    const stufe = Math.floor(auftrag.stufe || 0)
    if (!p || !tabelle[id] || !tabelle[id][stufe]) return fehler("Unbekanntes Ausrüstungsteil oder Stufe.")
    if ((p.psa[id] || 0) >= stufe) return fehler("Diese Stufe ist schon vorhanden.")
    roh = tabelle[id][stufe].preis
    p.psa[id] = stufe
  } else if (art === "geraet") {
    const g = R.GERAETE[id]
    const org = auftrag.org || (g && g.org !== "beide" ? g.org : "feuerwehr")
    if (!g || (g.org !== "beide" && g.org !== org)) return fehler("Unbekanntes Gerät.")
    if (!orgFrei(R, s, org)) return fehler(orgText(R, org))
    if (!s.lager[org]) s.lager[org] = {}
    const gl = gebaeudeVon(R, org)
    const max = R.GEBAEUDE[gl][s.gebaeude[gl] || 0].lager_slots
    if (lagerSlots(R, s, org) + g.slots * anzahl > max) return fehler("Im Lager ist kein Platz mehr. Erst in ein Fahrzeug einräumen oder das Gebäude ausbauen.")
    roh = g.preis * anzahl
    s.lager[org][id] = (s.lager[org][id] || 0) + anzahl
  } else if (art === "fahrzeug") {
    const f = R.FAHRZEUGE[id]
    if (!f) return fehler("Unbekanntes Fahrzeug.")
    if (!orgFrei(R, s, f.org)) return fehler(orgText(R, f.org))
    const sperre = fahrzeugSperre(R, s, id, jetzt)
    if (sperre) return fehler(sperre)
    const geb = gebaeudeVon(R, f.org)
    const plaetze = R.GEBAEUDE[geb][s.gebaeude[geb] || 0].stellplaetze
    if (f.stellplatz && stellplaetzeBelegt(R, s, f.org) + f.stellplatz > plaetze) return fehler("Kein freier Stellplatz. Erst das Gebäude ausbauen.")
    roh = f.preis
    s.zaehler += 1
    // Bezahlter Preis, Grundlage beim Verkaufen (10.12.2026)
    s.fahrzeuge.push({ id: "f" + s.zaehler, typ: id, beladung: Object.assign({}, f.grundbeladung), belegt_bis: 0, kaufpreis: preis(R, f.preis) })
  } else if (art === "gebaeude") {
    const stufen = R.GEBAEUDE[id]
    if (!stufen) return fehler("Unbekanntes Gebäude.")
    if (imBau(s, "gebaeude", id)) return fehler("Hier wird schon gebaut.")
    const neu = (s.gebaeude[id] || 0) + 1
    const st = stufen[neu]
    if (!st) return fehler("Schon die höchste Stufe.")
    // Das Gebäude einer Organisation gibt es erst, wenn die Reihe ihren Meilenstein erreicht hat
    const gOrg = Object.keys(R.ORGANISATIONEN).find((o) => R.ORGANISATIONEN[o].gebaeude === id && R.ORGANISATIONEN[o].ab_level)
    if (gOrg && !orgFrei(R, s, gOrg)) return fehler(orgText(R, gOrg))
    if (!stufeReicht(R, s, st.ab_level)) return fehler(reiheText(R, st.ab_level))
    const ortId = st.ort || (R.GEBAEUDE_ORT && R.GEBAEUDE_ORT[id]) || "feuerwehrhaus"
    const imViertel = viertelVonOrt(R, ortId)
    if (imViertel && !viertelOffen(R, s, imViertel)) return fehler("Das steht im Viertel " + R.VIERTEL[imViertel].name + ". Erst das Viertel erschließen.")
    const ortP = R.ORTE[ortId]
    if (ortP && !gebietFrei(R, s, gebietAn(R, ortP.x, ortP.z))) return fehler("Das Gelände liegt noch im Nebel. Erst das Gebiet freischalten.")
    roh = st.preis
    const winter = st.bauzeit_winter_h && R.FITNESS.winter_monate.indexOf(ortszeit(jetzt).monat) >= 0
    const bau = { art: "gebaeude", ziel: id, stufe: neu, name: st.name, ort: { x: R.ORTE[ortId].x, z: R.ORTE[ortId].z }, bauzeit_h: (winter ? st.bauzeit_winter_h : st.bauzeit_h) || 1, klein: false }
    if (st.phasen) bau.phasen = st.phasen
    beginneBau(R, s, jetzt, bau)
  } else if (art === "ausbau") {
    const a = R.AUSBAU[id]
    if (!a) return fehler("Unbekannter Ausbau.")
    if (s.ausbau.indexOf(id) >= 0) return fehler("Schon vorhanden.")
    if (imBau(s, "ausbau", id)) return fehler("Wird schon gebaut.")
    if (!stufeReicht(R, s, a.ab_level)) return fehler(reiheText(R, a.ab_level))
    if (a.gebaeude !== "ort" && (s.gebaeude[a.gebaeude] || 0) < a.ab_stufe) return fehler("Das Gebäude ist dafür noch zu klein.")
    if (a.voraussetzung && s.ausbau.indexOf(a.voraussetzung) < 0) return fehler("Zuerst " + R.AUSBAU[a.voraussetzung].name + ".")
    roh = a.preis
    const platz = a.effekt && a.effekt.hydrant_platz !== undefined && (R.HYDRANT_PLAETZE || [])[a.effekt.hydrant_platz]
    if (a.effekt && a.effekt.hydrant_platz !== undefined && !platz) return fehler("Für diesen Hydranten gibt es auf der Karte keinen Platz.")
    const aedOrt = a.effekt && a.effekt.aed_ort && R.ORTE[a.effekt.aed_ort]
    const sirenenOrt = a.sirene && R.SIRENEN && R.ORTE[R.SIRENEN.standorte[a.sirene.standort].ort]
    const wo = platz || aedOrt || sirenenOrt || (id === "landestelle" && R.ORTE.sportplatz) || (a.gebaeude === "dienststelle" ? R.ORTE.dienststelle : a.gebaeude === "rettungswache" ? standortVon(R, s, "rettungsdienst") : a.gebaeude === "ort" && R.ORTE.kreuzung ? R.ORTE.kreuzung : R.ORTE.feuerwehrhaus)
    beginneBau(R, s, jetzt, { art: "ausbau", ziel: id, name: a.name, ort: { x: wo.x, z: wo.z }, bauzeit_h: a.bauzeit_h || 1, klein: Boolean(a.klein) })
  } else if (art === "neubaugebiet") {
    const nb = R.NEUBAUGEBIETE.find((n) => n.id === id)
    if (!nb) return fehler("Unbekanntes Neubaugebiet.")
    if (s.neubaugebiete.indexOf(id) >= 0) return fehler("Schon erschlossen.")
    if (imBau(s, "neubaugebiet", id)) return fehler("Wird schon erschlossen.")
    if (s.gebaeude.geraetehaus < nb.ab_geraetehaus) return fehler("Erst das Gerätehaus ausbauen.")
    roh = nb.erschliessung
    const n = nb.spalten * nb.reihen
    const plaetze = Array.from({ length: n }, (_, i) => nbPlatz(nb, i))
    const mitte = { x: plaetze.reduce((a, p) => a + p.x, 0) / n, z: plaetze.reduce((a, p) => a + p.z, 0) / n }
    beginneBau(R, s, jetzt, { art: "neubaugebiet", ziel: id, name: nb.name, ort: mitte, bauzeit_h: nb.bauzeit_h || 24, klein: false })
  } else if (art === "mitgliedschaft") {
    const p = person()
    const m = R.MITGLIEDSCHAFTEN[id]
    if (!p || !m) return fehler("Unbekannte Person oder Mitgliedschaft.")
    if (R.ORGANISATIONEN[id] ? !orgFrei(R, s, id) : !stufeReicht(R, s, m.ab_level)) return fehler(R.ORGANISATIONEN[id] ? orgText(R, id) : reiheText(R, m.ab_level))
    if (id === "sportverein") {
      if (p.sportverein) return fehler("Schon im Sportverein.")
      p.sportverein = true
    } else {
      if (istMitglied(p, id)) return fehler("Schon Mitglied.")
      if (m.fuer_org && m.fuer_org.indexOf(p.org) < 0) return fehler("Diese Mitgliedschaft passt nicht zur Person.")
      if (m.braucht_haus && !p.haus) return fehler("Nur wer im Dorf wohnt, kann eintreten.")
      if ((p.mitglied || []).length >= (p.org === "buerger" ? 2 : 1)) return fehler("Mehr als zwei Organisationen sind nicht möglich.")
      if (id === "feuerwehr" && feuerwehrVoll(R, s)) return fehler(feuerwehrVoll(R, s))
      if (p.lehrgang_laeuft) return fehler("Die Person ist gerade in einem Lehrgang.")
      if (m.fitness_min && fitnessVon(R, p) < m.fitness_min) return fehler("Dafür braucht es Fitness " + m.fitness_min + ". Training im Sportverein hilft.")
      p.mitglied = (p.mitglied || []).concat([id])
      // Wer die Grundausbildung schon hat (früher Mitglied, ausgetreten), braucht sie nicht noch einmal (0.48.1)
      if (m.grundausbildung && p.lehrgaenge[m.grundausbildung] === undefined) p.lehrgang_laeuft = { id: m.grundausbildung, bis: jetzt + Math.round(m.grundausbildung_h * STD) }
    }
    roh = m.eintritt
  } else if (art === "austritt") {
    // Austreten (Wunsch von Alex, 04.12.2026): kostenlos, damit sich Einwohner frei zuweisen lassen
    const p = person()
    if (!p) return fehler("Unbekannte Person.")
    const a = austreten(R, s, p, id, jetzt)
    if (a.fehler) return fehler(a.fehler)
    roh = 0
    buchung = "austritt:" + id + ":" + p.id
  } else if (art === "einladung") {
    // Figur aus einer Geschichte zieht kostenlos in eine Dienstwohnung ein (einmal je Figur)
    if (s.welt !== "elbe") return fehler("Einladungen gibt es nur in Elbe Springs.")
    if (!/^[a-z]{2,20}$/.test(String(id))) return fehler("Unbekannte Figur.")
    if (s.personal.some((p) => p.figur === id)) return fehler("Wohnt schon in Elbe Springs.")
    const daten = personDaten(auftrag.bewohner)
    const polizei = auftrag.bewohner && auftrag.bewohner.org === "polizei"
    if (polizei && polizeiZahl(s) >= R.GEBAEUDE.dienststelle[s.gebaeude.dienststelle || 0].personal_max) return fehler("Die Dienststelle ist voll besetzt. Erst ausbauen.")
    const h = wohnhausSofort(R, s, jetzt, "einladung")
    if (!h) return fehler("In Elbe Springs ist kein Platz mehr für ein Wohnhaus.")
    const org = polizei ? "polizei" : R.EINWOHNER ? R.EINWOHNER.org : "feuerwehr"
    s.personal.push(neuePerson(s, org, h.id, jetzt, Object.assign({ beruf: polizei ? "schicht" : "ohne", figur: id }, daten)))
    buchung = "einladung:" + id
  } else if (art === "personal") {
    const P = R.PERSONAL[id]
    if (!P) return fehler("Unbekannt.")
    const porg = P.org || "polizei"
    if (!orgFrei(R, s, porg)) return fehler(orgText(R, porg))
    const pg = gebaeudeVon(R, porg)
    const max = R.GEBAEUDE[pg][s.gebaeude[pg] || 0].personal_max || 0
    const zahl = porg === "polizei" ? polizeiZahl(s) : orgZahl(s, porg)
    if (zahl >= max) return fehler(porg === "polizei" ? "Die Dienststelle ist voll besetzt. Erst ausbauen." : "Alle Stellen sind besetzt. Erst ausbauen.")
    roh = P.preis
    // In Elbe Springs wohnt jede Kraft irgendwo: mit der Einstellung kommt ein Wohnhaus (Dienstwohnung)
    let wohnung = null
    if (s.welt === "elbe") {
      wohnung = wohnhausSofort(R, s, jetzt, "dienstwohnung")
      if (!wohnung) return fehler("In Elbe Springs ist kein Platz mehr für ein Wohnhaus.")
    }
    const neu = neuePerson(s, porg, wohnung ? wohnung.id : null, jetzt)
    if (P.lehrgaenge) {
      neu.lehrgaenge = {}
      for (const l of P.lehrgaenge) neu.lehrgaenge[l] = jetzt
    }
    if (porg !== "polizei") neu.beruf = "frei"
    s.personal.push(neu)
  } else return fehler("Unbekannte Kaufart.")

  // Vielleicht kann ein wartender Einsatz jetzt alarmiert werden
  versucheWartende(R, s, jetzt, (t) => wetterBei(null, t))
  reiheWeiter(R, s, jetzt)
  naechsteFreischaltung(R, s)
  // Neues Gerät, Fahrzeug, Lehrgang, Einsatzart: Der Gerätewart schaut gleich nach
  gwAnstossen(R, s)
  verkaufFelder(R, s)
  return buchung ? { stand: s, preis: preis(R, roh), buchung } : { stand: s, preis: preis(R, roh) }
}

/** Organisationen, aus denen man austreten kann (Mitgliedschaft, bei der Feuerwehr auch als Hauptorganisation). */
const AUSTRITT_ORGS = ["feuerwehr", "drk", "dlrg", "thw"]

/** Ist die Person gerade in einem Einsatz gebunden (alarmiert, unterwegs, vor Ort, Rückfahrt)? Bereitschaft zählt nicht. */
function imEinsatzGebunden(s, p, t) {
  if (!frei(p, t)) return true
  return (s.laufend || []).some((e) => e.status !== "abgeschlossen" && e.plan && !(e.plan.einsatzbereit <= t) && (e.plan.personen || []).some((x) => x.id === p.id))
}

/**
 * Warum die Person gerade nicht aus der Organisation austreten kann, sonst null. Polizei und Rettungsdienst sind
 * Dienststellen (Hauptorganisation bleibt), ihre Feuerwehr- oder Ehrenamtsmitgliedschaft lässt sich beenden.
 */
function austrittSperre(R, s, p, org, t) {
  if (AUSTRITT_ORGS.indexOf(org) < 0) return "Aus dieser Organisation kann man nicht austreten."
  const haupt = p.org === org
  if (!haupt && (p.mitglied || []).indexOf(org) < 0) return "Die Person ist nicht in dieser Organisation."
  if (haupt && org !== "feuerwehr") return "Das ist die Hauptorganisation der Person."
  if (imEinsatzGebunden(s, p, t)) return "Die Person ist gerade im Einsatz. Danach kann sie austreten."
  const l = p.lehrgang_laeuft && p.lehrgang_laeuft.bis > t ? R.LEHRGAENGE[p.lehrgang_laeuft.id] : null
  const grund = R.MITGLIEDSCHAFTEN[org] && R.MITGLIEDSCHAFTEN[org].grundausbildung
  if (l && l.org === org && p.lehrgang_laeuft.id !== grund) return "Die Person ist gerade im Lehrgang „" + l.name + "“. Danach kann sie austreten."
  return null
}

/**
 * Austritt (0.48.1): Die Person verlässt die Organisation. Aus der Hauptorganisation Feuerwehr wird sie Einwohnerin oder
 * Einwohner (org "buerger") und wohnt weiter im Haus. Eine laufende Grundausbildung dieser Organisation endet; was sie an
 * Lehrgängen hat, bleibt (beim Wiedereintritt keine neue Grundausbildung). Jobs, die die Mitgliedschaft brauchen
 * (Gerätewart), enden; der Gerätewart hört mitten im Packen auf, Bereitschaft am Gerätehaus endet. Gibt {} oder {fehler}.
 */
function austreten(R, s, p, org, t) {
  const sperre = austrittSperre(R, s, p, org, t)
  if (sperre) return { fehler: sperre }
  if (p.org === org) p.org = "buerger"
  else p.mitglied = (p.mitglied || []).filter((m) => m !== org)
  if (!p.mitglied || !p.mitglied.length) delete p.mitglied
  const grund = R.MITGLIEDSCHAFTEN[org] && R.MITGLIEDSCHAFTEN[org].grundausbildung
  if (p.lehrgang_laeuft && (p.lehrgang_laeuft.id === grund || p.lehrgang_laeuft.bis <= t)) {
    if (p.lehrgang_laeuft.bis <= t) p.lehrgaenge[p.lehrgang_laeuft.id] = p.lehrgang_laeuft.bis
    p.lehrgang_laeuft = null
  }
  const ag = p.arbeitgeber && R.ARBEITGEBER && R.ARBEITGEBER[p.arbeitgeber]
  if (ag && ag.nur_org && !istMitglied(p, ag.nur_org)) {
    p.beruf = "ohne"
    delete p.arbeitgeber
  }
  if (org === "feuerwehr" && !istMitglied(p, "feuerwehr")) {
    delete p.am_fw
    gwAbbrechen(s, [], [p.id])
    if (s.geraetewart) gwWecken(s, t)
  }
  return {}
}

/** Gerät zwischen Lager und Fahrzeug bewegen. richtung "ein" (Lager → Fahrzeug) oder "aus". */
function einraeumen(stand, auftrag, R) {
  const s = kopie(stand)
  const f = s.fahrzeuge.find((x) => x.id === auftrag.fahrzeug)
  // Beladung festhalten oder dem Gerätewart überlassen (30.11.2026): {fahrzeug, automatisch: true|false}, ohne Gerät
  if (f && typeof auftrag.automatisch === "boolean" && !auftrag.geraet) {
    if (auftrag.automatisch) delete f.automatisch
    else f.automatisch = false
    gwAbbrechen(s, [f.id], [])
    gwAnstossen(R, s)
    verkaufFelder(R, s)
    return { stand: s }
  }
  const g = R.GERAETE[auftrag.geraet]
  const n = Math.max(1, Math.floor(auftrag.anzahl || 1))
  if (!f || !g) return { fehler: "Unbekanntes Fahrzeug oder Gerät." }
  const org = R.FAHRZEUGE[f.typ].org
  if (auftrag.richtung === "aus") {
    if ((f.beladung[auftrag.geraet] || 0) < n) return { fehler: "So viele sind nicht auf dem Fahrzeug." }
    f.beladung[auftrag.geraet] -= n
    s.lager[org][auftrag.geraet] = (s.lager[org][auftrag.geraet] || 0) + n
  } else {
    if ((s.lager[org][auftrag.geraet] || 0) < n) return { fehler: "So viele liegen nicht im Lager." }
    if (fahrzeugSlots(R, f) + g.slots * n > R.FAHRZEUGE[f.typ].slots) return { fehler: "Auf dem Fahrzeug ist kein Platz mehr." }
    s.lager[org][auftrag.geraet] -= n
    f.beladung[auftrag.geraet] = (f.beladung[auftrag.geraet] || 0) + n
  }
  // Mit Gerätewart: Wer von Hand belädt, hält das Fahrzeug fest, sonst räumt er es gleich wieder um
  if (s.geraetewart && org === "feuerwehr" && geraetewarte(R, s).length) {
    f.automatisch = false
    gwAbbrechen(s, [f.id], [])
    gwAnstossen(R, s)
  }
  verkaufFelder(R, s)
  return { stand: s }
}


/** Deckt die Grundbeladung eines Fahrzeugs eine Alternative dieser Gerätegruppe vollständig ab? */
function beladungDeckt(beladung, gruppe) {
  return (gruppe || []).some((alt) => Object.entries(alt).every(([g, n]) => (beladung[g] || 0) >= n))
}

/**
 * Fahrzeuge, die ein gekaufter Einsatz freischaltet: je Einsatzart und Pflicht-Gerätegruppe das günstigste Fahrzeug
 * der Organisation, das alles Nötige schon mitbringt.
 */
function fahrzeugeDurchEinsatz(R, s) {
  const frei = new Set()
  for (const art of Object.keys(s.einsatzarten || {})) {
    const a = R.EINSATZARTEN[art]
    if (!a) continue
    for (const gruppe of (a.mindestens && a.mindestens.geraete) || []) {
      let best = null
      for (const [id, f] of Object.entries(R.FAHRZEUGE)) {
        if (f.org !== a.org || !beladungDeckt(f.grundbeladung || {}, gruppe)) continue
        if (!best || f.preis < R.FAHRZEUGE[best].preis) best = id
      }
      if (best) frei.add(best)
    }
  }
  return frei
}

/**
 * Warum ein Fahrzeug (noch) nicht gekauft werden kann, oder null. Reihenfolge: Freischaltung (Stufe der Reihe oder passender
 * Einsatz; ein schon vorhandener Typ gilt als frei), Fahrerin oder Fahrer mit Lehrgang, Zugfahrzeug für Anhänger.
 */
function fahrzeugSperre(R, s, id, t) {
  const f = R.FAHRZEUGE[id]
  if (!f) return "Unbekanntes Fahrzeug."
  const vorhanden = s.fahrzeuge.some((x) => x.typ === id)
  if (!vorhanden && !stufeReicht(R, s, f.ab_level) && !fahrzeugeDurchEinsatz(R, s).has(id)) return reiheText(R, f.ab_level).replace(/\.$/, "") + " oder früher mit einem passenden Einsatz."
  if (f.fahrer && R.LEHRGAENGE[f.fahrer] && !s.personal.some((p) => istMitglied(p, f.org) && hatLehrgang(p, f.fahrer, t))) return "Niemand darf es fahren: Es fehlt der Lehrgang " + R.LEHRGAENGE[f.fahrer].name + "."
  if (f.voraussetzung_fahrzeug && !s.fahrzeuge.some((x) => f.voraussetzung_fahrzeug.indexOf(x.typ) >= 0)) return "Braucht ein Zugfahrzeug."
  return null
}

// ---------- Fahrzeug verkaufen (Wunsch von Alex, 10.12.2026) ----------
//
// Ein gekauftes Fahrzeug lässt sich für einen Anteil des Einkaufspreises (R.VERKAUF_ANTEIL, 80 %) wieder verkaufen.
// Grundlage ist der bezahlte Preis (f.kaufpreis seit dieser Version; ältere Fahrzeuge: der kleinste Kauf dieses Typs im
// Kaufbuch, sonst der Katalogpreis), höchstens der heutige Katalogpreis. So bringt Verkaufen und Zurückkaufen nie Gewinn.
// Die Grundbeladung gehört zum Fahrzeug und geht mit; was davon im Lager liegt, wird mitgenommen, was auf anderen
// Fahrzeugen liegt, wird vom Erlös abgezogen. Zusätzlich Aufgeladenes kommt ins Lager, die Leute bleiben in der Wache.

const VERKAUF_ANTEIL_STANDARD = 0.8

/** Bezahlter Preis eines Fahrzeugs, höchstens der heutige Katalogpreis. Geschenkte Fahrzeuge (Preis 0): 0. */
function verkaufBasis(R, s, f) {
  const T = R.FAHRZEUGE[f.typ]
  const katalog = preis(R, T.preis)
  let bezahlt = katalog
  if (typeof f.kaufpreis === "number") bezahlt = f.kaufpreis
  else {
    const kaeufe = (s.ausgaben || []).filter((a) => a.text === "fahrzeug:" + f.typ && a.betrag > 0).map((a) => a.betrag)
    if (kaeufe.length) bezahlt = Math.min.apply(null, kaeufe)
  }
  return Math.max(0, Math.min(bezahlt, katalog))
}

/**
 * Wendet den Verkauf auf s an (ohne Prüfung): Fahrzeug weg, Zusätzliches ins Lager, fehlende Grundbeladung aus dem Lager
 * zurück. Gibt den Abzug in Münzen für Grundbeladung zurück, die auf anderen Fahrzeugen liegt.
 */
function verkaufAnwenden(R, s, f, t) {
  const T = R.FAHRZEUGE[f.typ]
  const org = T.org
  const grund = T.grundbeladung || {}
  if (!s.lager[org]) s.lager[org] = {}
  const lager = s.lager[org]
  let abzug = 0
  const ids = Object.keys(Object.assign({}, grund, f.beladung || {}))
  for (const g of ids) {
    const da = (f.beladung && f.beladung[g]) || 0
    const soll = grund[g] || 0
    if (da > soll) {
      const extra = da - soll
      lager[g] = (lager[g] || 0) + extra
      pflegeUmhaengen(s, f.id, "lager:" + org, g, Math.min(extra, inPflege(s, f.id, g, t)), t)
    } else if (da < soll) {
      const aus = Math.min(soll - da, lager[g] || 0)
      if (aus > 0) lager[g] -= aus
      const fehlt = soll - da - aus
      if (fehlt > 0 && R.GERAETE[g]) abzug += preis(R, R.GERAETE[g].preis) * fehlt
    }
  }
  s.pflege = (s.pflege || []).filter((p) => p.wo !== f.id)
  s.fahrzeuge = s.fahrzeuge.filter((x) => x.id !== f.id)
  gwAbbrechen(s, [f.id], [])
  return abzug
}

/** Flache Kopie für eine Probe: nur was verkaufAnwenden ändert, wird tief kopiert (der Stand kann groß sein). */
function verkaufProbe(s) {
  return Object.assign({}, s, { lager: kopie(s.lager || {}), pflege: kopie(s.pflege || []), fahrzeuge: kopie(s.fahrzeuge || []), geraetewart: s.geraetewart ? kopie(s.geraetewart) : s.geraetewart })
}

/** Alles, was eine Organisation hat: Geräte im Lager und auf den Fahrzeugen, dazu die Merkmale der Fahrzeuge. */
function orgBestand(R, s, org) {
  const fz = s.fahrzeuge.filter((f) => R.FAHRZEUGE[f.typ] && R.FAHRZEUGE[f.typ].org === org)
  const b = addiere({}, (s.lager && s.lager[org]) || {})
  for (const f of fz) addiere(b, f.beladung || {})
  return addiere(b, merkmale(R, fz))
}

/** Erlös in Münzen (abgerundet) für ein Fahrzeug der Wache; ohne Prüfung der Sperren. */
function verkaufErloes(R, s, id, t) {
  const f = s.fahrzeuge.find((x) => x.id === id)
  if (!f || !R.FAHRZEUGE[f.typ]) return 0
  const anteil = typeof R.VERKAUF_ANTEIL === "number" ? R.VERKAUF_ANTEIL : VERKAUF_ANTEIL_STANDARD
  const probe = verkaufProbe(s)
  const abzug = verkaufAnwenden(R, probe, probe.fahrzeuge.find((x) => x.id === id), t || 0)
  return Math.max(0, Math.floor(verkaufBasis(R, s, f) * anteil) - abzug)
}

/**
 * Warum ein Fahrzeug nicht verkauft werden kann, oder null. mitZeit: auch prüfen, ob es gerade im Einsatz oder auf dem
 * Rückweg ist (ohne: nur, was nicht an der Uhr hängt; die App sieht den Einsatz selbst).
 */
function verkaufSperre(R, s, id, t, mitZeit) {
  const f = s.fahrzeuge.find((x) => x.id === id)
  const T = f && R.FAHRZEUGE[f.typ]
  if (!f || !T || !(T.preis > 0)) return "Das ist kein gekauftes Fahrzeug der Wache."
  if (mitZeit && ((f.belegt_bis || 0) > t || (s.laufend || []).some((e) => e.plan && (e.plan.fahrzeuge || []).indexOf(id) >= 0)))
    return "Das Fahrzeug ist gerade im Einsatz oder auf dem Rückweg. Danach geht es."
  const andere = s.fahrzeuge.filter((x) => x.id !== id && R.FAHRZEUGE[x.typ] && R.FAHRZEUGE[x.typ].org === T.org)
  if (!andere.length) return "Das ist das letzte Fahrzeug der Wache. Erst ein anderes kaufen."
  for (const x of andere) {
    const X = R.FAHRZEUGE[x.typ]
    const zug = X.voraussetzung_fahrzeug
    if (zug && zug.indexOf(f.typ) >= 0 && !s.fahrzeuge.some((y) => y.id !== id && zug.indexOf(y.typ) >= 0)) return X.name + " braucht es als Zugfahrzeug."
  }
  // Mindestausstattung: Was heute ausrücken kann (übernommene Einsatzarten und die, die die Reihe gerade laufen sehen will),
  // muss es nach dem Verkauf auch noch können
  const arten = Object.keys(s.einsatzarten || {})
  const wartet = wartetAufLauf(R, s)
  if (wartet && arten.indexOf(wartet) < 0) arten.push(wartet)
  const nach = verkaufProbe(s)
  verkaufAnwenden(R, nach, nach.fahrzeuge.find((x) => x.id === id), t || 0)
  const vorher = orgBestand(R, s, T.org)
  const danach = orgBestand(R, nach, T.org)
  for (const art of arten) {
    const a = R.EINSATZARTEN[art]
    if (!a || (a.org || "feuerwehr") !== T.org || !a.mindestens) continue
    const gruppen = a.mindestens.geraete || []
    if (fehlendeGruppen(gruppen, vorher).length) continue
    const fehlt = fehlendeGruppen(gruppen, danach)
    if (fehlt.length) return "Ohne das Fahrzeug fehlt für „" + a.name + "“ die Mindestausstattung: " + gruppenText(R, fehlt[0]) + "."
  }
  return null
}

/** Für die App: je Fahrzeug Erlös und Sperre (ohne Einsatz, den sieht die App selbst). s.verkauf = {id: {erloes, sperre}}. */
function verkaufFelder(R, s) {
  const v = {}
  for (const f of s.fahrzeuge || []) {
    if (!R.FAHRZEUGE[f.typ]) continue
    v[f.id] = { erloes: verkaufErloes(R, s, f.id, s.bis), sperre: verkaufSperre(R, s, f.id, s.bis, false) }
  }
  s.verkauf = v
}

/**
 * Fahrzeug verkaufen. Gibt {stand, erloes, name, buchung} oder {fehler} zurück; der Stand wird nicht verändert, wenn es
 * nicht geht. Die Gutschrift bucht der Aufrufer im Kaufbuch (negative Ausgabe mit dem Text buchung).
 */
function verkaufe(stand, id, jetzt, R) {
  const s = kopie(stand)
  const sperre = verkaufSperre(R, s, id, jetzt, true)
  if (sperre) return { fehler: sperre }
  const f = s.fahrzeuge.find((x) => x.id === id)
  const erloes = verkaufErloes(R, s, id, jetzt)
  verkaufAnwenden(R, s, f, jetzt)
  gwAnstossen(R, s)
  verkaufFelder(R, s)
  return { stand: s, erloes, name: R.FAHRZEUGE[f.typ].name, buchung: "verkauf:fahrzeug:" + f.id + ":" + f.typ }
}

// ---------- Elbe Springs ----------

/** In Elbe Springs kommen Einsätze einer Organisation erst, wenn dort jemand von ihr wohnt oder arbeitet. */
function pausiert(s, art) {
  if (s.welt !== "elbe") return false
  const org = art.org || "feuerwehr"
  return !s.personal.some((p) => istMitglied(p, org))
}

/** Lage für ein neues Wohnhaus in Elbe Springs: der günstigste freie Bauplatz des Dorfs (ohne Nebel und Neubaugebiete). */
function wohnhausPlatz(R, s) {
  const belegt = new Set(s.haeuser.map((h) => h.bauplatz))
  const frei = R.BAUPLAETZE.filter((b) => !belegt.has(b.id)).sort((a, b) => a.preis - b.preis || (a.id < b.id ? -1 : 1))
  return frei[0] || null
}

/**
 * Neustart des Einsatzspiels für Elbe Springs (Entscheidung vom 17.10.2026): Ohne Wohnhäuser gibt es keine Kräfte und
 * ohne Kauf keine Ausrüstung. Alles Gekaufte geht auf Anfang, die Münzen dafür kommen als Gutschrift zurück (eine
 * Ausgabe mit negativem Betrag, das Kaufbuch rechnet sie dem Spielstand gut). Level, Tagesbilanzen und Protokoll
 * bleiben. Wer einen Namen hatte, zieht später als Erste oder Erster in ein neues Wohnhaus.
 * Gibt {stand, erstattung} oder {fehler} zurück.
 */
function neustart(stand, jetzt, R) {
  if (stand.welt === "elbe") return { fehler: "Das Einsatzspiel läuft schon in Elbe Springs." }
  const s = neuerStand(R, jetzt, stand.zufall)
  s.welt = "elbe"
  s.level = stand.level || 0
  // Viertel wie bisher nach dem Level übernehmen (viertelFelder beim nächsten Fortschreiben)
  delete s.viertel
  s.tage = stand.tage || {}
  s.zaehler = stand.zaehler || 0
  s.rueckkehrer = (stand.personal || []).filter((p) => p.name).map((p) => ({ name: p.name, anrede: p.anrede || "", org: p.org, beruf: p.beruf, arbeitgeber: p.arbeitgeber }))
  const ausgaben = stand.ausgaben || []
  const erstattung = Math.max(0, ausgaben.reduce((n, a) => n + (Number(a.betrag) || 0), 0))
  // Alte Ausgaben bleiben stehen, damit ein Gerät mit älterem Spielstand nichts doppelt oder gar nicht bucht
  s.ausgaben = ausgaben.slice()
  if (erstattung) s.ausgaben.push({ zeit: jetzt, betrag: -erstattung, text: "neustart:elbe" })
  s.neustart = { zeit: jetzt, erstattung, einsaetze: Object.values(stand.einsatzarten || {}).reduce((n, a) => n + (a.anzahl || 0), 0), personal: (stand.personal || []).length }
  rueckkehrerEinziehen(R, s, jetzt)
  einwohnerStart(R, s, jetzt)
  startgeschenk(R, s)
  return { stand: s, erstattung }
}

/** Elbe Springs: fertiges Wohnhaus ohne Baukosten (Umzug aus dem Dorf, Dienstwohnung bei einer Einstellung). */
function wohnhausSofort(R, s, jetzt, grund) {
  const bp = wohnhausPlatz(R, s)
  if (!bp) return null
  s.zaehler += 1
  const h = { id: "h" + s.zaehler, bauplatz: bp.id, gekauft: jetzt, ausbau: [], alarmierung: "sirene", im_bau: false, grund }
  s.haeuser.push(h)
  return h
}

/**
 * Wer aus dem Dorf mit Namen bekannt ist, zieht gleich mit um und bekommt ein Wohnhaus (Entscheidung vom 17.10.2026:
 * "Die müssen ja irgendwo wohnen"). Auch für Stände, die schon neu gestartet sind und noch Rückkehrer haben.
 */
function rueckkehrerEinziehen(R, s, jetzt) {
  if (s.welt !== "elbe" || !s.rueckkehrer || !s.rueckkehrer.length) return
  while (s.rueckkehrer.length) {
    const h = wohnhausSofort(R, s, jetzt, "umzug")
    if (!h) break
    const wer = s.rueckkehrer.shift()
    const org = wer.org || "feuerwehr"
    const bw = { org, beruf: wer.beruf || (org === "polizei" ? "schicht" : "frei") }
    if (wer.arbeitgeber && R.ARBEITGEBER && R.ARBEITGEBER[wer.arbeitgeber]) bw.arbeitgeber = wer.arbeitgeber
    else if (bw.beruf === "dorf") bw.beruf = "frei"
    const p = neuePerson(s, org, h.id, jetzt, bw)
    p.name = wer.name
    p.anrede = wer.anrede || ""
    s.personal.push(p)
  }
}

/** Bauplatzkäufe der letzten Tage lassen sich beim Verabschieden noch erstatten (Fehlkauf). */
const ERSTATTUNG_TAGE = 7

/**
 * Einsatzkraft verabschieden: Die Person zieht weg. War sie die Letzte in ihrem Haus, wird das Haus abgerissen und
 * der Bauplatz wieder frei; ein Bauplatzkauf der letzten 7 Tage wird erstattet. Nicht, solange sie im Einsatz ist.
 * Gibt {stand, erstattung, text} oder {fehler} zurück; der Stand wird nicht verändert, wenn es nicht geht.
 */
function verabschiede(stand, id, jetzt) {
  const s = JSON.parse(JSON.stringify(stand))
  const p = s.personal.find((x) => x.id === id)
  if (!p) return { fehler: "Unbekannte Person." }
  const imEinsatz = (p.belegt_bis || 0) > jetzt || s.laufend.some((e) => e.plan && (e.plan.personen || []).some((x) => x.id === id))
  if (imEinsatz) return { fehler: "Die Einsatzkraft ist gerade im Einsatz. Danach geht es." }
  s.personal = s.personal.filter((x) => x.id !== id)
  let erstattung = 0
  let bauplatz = null
  let text = (p.name || "Die Einsatzkraft") + " ist weggezogen."
  const h = p.haus ? s.haeuser.find((x) => x.id === p.haus) : null
  if (h && !s.personal.some((x) => x.haus === h.id) && !(s.baustellen || []).some((b) => b.ziel === h.id && b.bewohner)) {
    s.haeuser = s.haeuser.filter((x) => x.id !== h.id)
    s.baustellen = (s.baustellen || []).filter((b) => b.ziel !== h.id)
    text += s.welt === "elbe" ? " Das Wohnhaus ist abgerissen." : " Das Haus auf " + String(h.bauplatz).toUpperCase() + " ist abgerissen, der Bauplatz ist wieder frei."
    const kauf = (s.ausgaben || []).slice().reverse().find((a) => (a.text === "bauplatz:" + h.bauplatz || a.text === "wohnhaus:" + h.bauplatz) && a.betrag > 0)
    const schonErstattet = (s.ausgaben || []).some((a) => a.text === "erstattung:bauplatz:" + h.bauplatz && kauf && a.zeit > kauf.zeit)
    if (kauf && !schonErstattet && jetzt - kauf.zeit <= ERSTATTUNG_TAGE * 86400000) {
      erstattung = kauf.betrag
      bauplatz = h.bauplatz
      text += " " + erstattung + " Münzen kommen zurück."
    }
  }
  return { stand: s, erstattung, bauplatz, text }
}

module.exports = {
  neustart,
  setzeJob,
  einwohnerZahl,
  einwohnerMax,
  einzugRoh,
  wohnhausPlatz,
  gebietSperre,
  gebietPreis,
  gebietAn,
  gebietFrei,
  gebietRing,
  verabschiede,
  verkaufe,
  verkaufSperre,
  verkaufErloes,
  fahrzeugSperre,
  fahrzeugeDurchEinsatz,
  ortName,
  warnungsRegel,
  wetterAusWarnungen,
  wetterMitWarnungen,
  warnungenAusloesen,
  dwdAus,
  orteVon,
  hoeheBei,
  fortschreiben,
  kaufe,
  sofort,
  einraeumen,
  neuerStand,
  wetterBei,
  strassenweg,
  fussweg,
  ortszeit,
  preis,
  levelAusXp,
  stufeVon,
  schrittVorStufe,
  viertelSperre,
  muellautoPunkt,
  pegelReicht,
  // für Tests
  _intern: { mitgliederPlatz, feuerwehrZahl, platzStufe, feuerwehrVoll, verkaufBasis, verkaufFelder, austrittSperre, austreten, imEinsatzGebunden, stadtumbau, stadtumbauPunkt, merkmale, fehlendeGruppen, gleichzeitigMit, gleichzeitigUebernehmen, amGeraetehaus, gleichzeitigWarten, geraetewarte, geraetewartTakt, gwSoll, gwWertung, gwArten, packFaktor, packSekunden, umpackVarianten, gwAnstossen, stellenVon, viertelFelder, viertelOffen, viertelSperre, mitglieder, reiheEinwohner, reiheWeiter, schrittErledigt, neuesteFreigabe, wartetAufLauf, orgFrei, reiheText, erstatteEinsatzarten, freischaltKandidaten, fuenfSterneTag, orgDa, ortsversatz, punktAufLinie, linienLaenge, luftlinie, punktVon, unwetterBereitschaft, bauplatz, verletzungen, imKrankenhaus, ortBewohnt, waehleOrt, sireneStufe, sirenenVon, sirenenReaktion, sirenenAbdeckung, nachtruhe, aufDemHeimweg, heimweg, fussroute, strassenroute, gehroute, netz, projektion, geradeFrei, abkuerzungMax, hindernisseAmWeg, verfallVon, teil, levelFreischalten, verzoegere, wachdienstAktiv, aufWache, drkVerpflegung, notarztPlan, patientErgebnis, standortVon, aedInDerNaehe, externerPlan, sperrungenAmWeg, wetterGestreut, levelFreischalten, bewerteZusammenarbeit, bedingungFaktor, feiertag, ladenZu, einsatzbereitFuer, inSchicht, inArbeitszeit, training, naechstesTraining, fitnessTempo, freieStellen, ortErlaubt, wasserversorgung, hydrantenVon, tagVon, tagesende, tagesabschluss, plane, bewerte, erzeuge, feuerwehrBereit, zufall, psaEffekt, dunkel, zielEnde, bauPhase, behelfAktiv, fertigstellen, baustellenAmWeg, reiheFassung, artViertelOffen, pendlerBis, bahnStufe, bahnAktiv, schrankenFenster, schrankeOffenAb, bahnKreuzung, bahnFreigabe },
}
