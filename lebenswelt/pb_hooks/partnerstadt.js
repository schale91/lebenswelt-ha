// Partnerstadt (Wunsch von Alex, 07.12.2026): Alex und Papa besuchen gegenseitig ihre Städte in Elbe Springs, nur zum
// Ansehen. Beide Spielstände liegen in derselben Sammlung spielstaende, der Stand des Einsatzspiels in dokumente
// (einsatzwelt/stand, auf Papas Handy einsatzwelt/stand_geraet). Hier steht nur, was die Stadt zum Zeichnen braucht,
// als Whitelist: Stadtplan, Tiere, Gebäude und Einwohner der Einsatzwelt, Anzeigename, Level, Einwohnerzahl. Aufgaben,
// Vorgänge, Alex OS, Routinen, Pomodoro, Belohnungskonto, Kalender, Paperless, Schreibtrainer, Notizen, Kraftbuch,
// Bewegung, Münzen, Einsätze, Müllabfuhr und alles andere bleiben draußen. Reine Funktionen, in Node getestet.

/** Level aus allen XP, wie levelAusXp in der App (regeln.ts): der Schritt von n auf n + 1 kostet round(100 · (n + 1)^1,4). */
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

const istObjekt = (x) => !!x && typeof x === "object" && !Array.isArray(x)
const text = (x, max) => String(x === undefined || x === null ? "" : x).slice(0, max || 80)
const zahl = (x) => (typeof x === "number" && isFinite(x) ? x : 0)
const liste = (x, max) => (Array.isArray(x) ? x.slice(0, max || 500) : [])

/** Zustand des gespeicherten Spielstands (daten.state), sonst ein leeres Objekt */
function zustandVon(daten) {
  return istObjekt(daten) && istObjekt(daten.state) ? daten.state : {}
}

/** Level aus den Skill-XP des Spielstands (nur die Summe zählt, die einzelnen Skills verlassen den Server nicht) */
function levelVon(daten) {
  const xp = zustandVon(daten).skillXp
  if (!istObjekt(xp)) return 0
  return levelAusXp(Object.keys(xp).reduce((n, k) => n + (Number(xp[k]) || 0), 0))
}

/** Stadtplan: nur die Teile, aus denen die Stadt gezeichnet wird (ohne Lager) */
const PLAN_FELDER = ["strassen", "gebaeude", "deko", "boden", "parzellen", "viertel"]
function planAus(plan) {
  if (!istObjekt(plan)) return null
  const aus = {}
  for (const k of PLAN_FELDER) if (plan[k] !== undefined) aus[k] = plan[k]
  return aus
}

/** Tiere der Stadt (Enten, Schafe, Kühe, Igel, Kater): nur Ja/Nein, dazu die Hunde mit Name und Fellfarbe */
function tiereAus(tiere) {
  if (!istObjekt(tiere)) return null
  const aus = {}
  for (const k of Object.keys(tiere)) {
    const v = tiere[k]
    if (typeof v === "boolean" || typeof v === "number") aus[k] = v
    else if (k === "hunde" && istObjekt(v)) {
      aus.hunde = {}
      for (const h of Object.keys(v).slice(0, 100)) if (istObjekt(v[h])) aus.hunde[text(h, 100)] = Object.assign({ name: text(v[h].name, 40) }, v[h].hell === true ? { hell: true } : {})
    }
  }
  return aus
}

/** Einwohner: wer wo wohnt, wie er aussieht und wo er arbeitet (keine Lehrgänge, Einsätze, Krankenhaus) */
function personAus(p) {
  const aus = { id: text(p.id), org: text(p.org, 20), name: text(p.name, 60), anrede: text(p.anrede, 10), haus: p.haus ? text(p.haus) : null }
  for (const k of ["beruf", "arbeitgeber", "aussehen", "figur"]) if (typeof p[k] === "string") aus[k] = text(p[k], 40)
  if (Array.isArray(p.mitglied)) aus.mitglied = p.mitglied.filter((m) => typeof m === "string").slice(0, 8)
  if (p.sportverein === true) aus.sportverein = true
  return aus
}

function baustelleAus(b) {
  const aus = { id: text(b.id), art: text(b.art, 20), ziel: text(b.ziel, 40), name: text(b.name, 80), start: zahl(b.start), ende: zahl(b.ende), klein: b.klein === true }
  if (typeof b.stufe === "number") aus.stufe = b.stufe
  if (typeof b.ausbau === "string") aus.ausbau = text(b.ausbau, 40)
  if (typeof b.phasen === "string") aus.phasen = text(b.phasen, 40)
  if (istObjekt(b.ort)) aus.ort = { x: zahl(b.ort.x), z: zahl(b.ort.z) }
  if (istObjekt(b.bewohner)) aus.bewohner = { name: text(b.bewohner.name, 60) }
  return aus
}

/** Stand des Einsatzspiels: Gebäude, Häuser, Einwohner, Fahrzeuge an der Wache, Baustellen und erschlossene Viertel */
function einsatzAus(stand) {
  if (!istObjekt(stand)) return null
  const gebaeude = {}
  if (istObjekt(stand.gebaeude)) for (const k of Object.keys(stand.gebaeude)) if (typeof stand.gebaeude[k] === "number") gebaeude[k] = stand.gebaeude[k]
  const aus = {
    gebaeude: gebaeude,
    haeuser: liste(stand.haeuser, 200)
      .filter(istObjekt)
      .map((h) => ({ id: text(h.id), bauplatz: text(h.bauplatz), ausbau: liste(h.ausbau, 20).filter((a) => typeof a === "string"), im_bau: h.im_bau === true })),
    personal: liste(stand.personal, 300).filter(istObjekt).map(personAus),
    fahrzeuge: liste(stand.fahrzeuge, 100)
      .filter(istObjekt)
      .map((f) => ({ id: text(f.id), typ: text(f.typ, 40) })),
    baustellen: liste(stand.baustellen, 100).filter(istObjekt).map(baustelleAus),
    ausbau: liste(stand.ausbau, 100).filter((a) => typeof a === "string"),
    neubaugebiete: liste(stand.neubaugebiete, 50).filter((a) => typeof a === "string"),
  }
  if (stand.welt === "elbe") aus.welt = "elbe"
  if (Array.isArray(stand.viertel)) aus.viertel = stand.viertel.filter((v) => typeof v === "string").slice(0, 30)
  if (Array.isArray(stand.gebiete)) aus.gebiete = stand.gebiete.filter((v) => typeof v === "string").slice(0, 200)
  for (const k of ["level", "stufe", "reihe"]) if (typeof stand[k] === "number") aus[k] = stand[k]
  return aus
}

/** Einwohner der Stadt wie einwohnerZahl in der App: Personal plus wer gerade mit einem Haus einzieht */
function einwohnerVon(stand) {
  if (!istObjekt(stand)) return 0
  return liste(stand.personal, 1000).length + liste(stand.baustellen, 1000).filter((b) => istObjekt(b) && istObjekt(b.bewohner)).length
}

/** Anzeigename: nur der Vorname (wie in den Push-Nachrichten), sonst „Partner“ */
function anzeigename(name) {
  const n = String(name || "").trim().split(/\s+/)[0]
  return n ? n.slice(0, 40) : "Partner"
}

/** Eintrag der Partnerliste */
function partnerKurz(p) {
  return { id: text(p.id, 100), name: anzeigename(p.name), level: levelVon(p.daten), einwohner: einwohnerVon(p.stand) }
}

/** Ganze Stadt eines Partners zum Ansehen */
function partnerStadt(p) {
  const st = zustandVon(p.daten)
  return Object.assign(partnerKurz(p), {
    stadtplan: planAus(st.stadtplan),
    tiere: tiereAus(st.stadtTiere),
    einsatz: einsatzAus(p.stand),
  })
}

/**
 * Reihenfolge der Liste: erst Personen der anderen Welt (für Alex die Fitness-Welt, für Papa die volle Lebenswelt),
 * dann wer zuletzt gespielt hat. eintraege: {profil, zeit, ...}
 */
function sortiere(eintraege, meinProfil) {
  return eintraege.slice().sort((a, b) => Number(a.profil === meinProfil) - Number(b.profil === meinProfil) || zahl(b.zeit) - zahl(a.zeit))
}

module.exports = { levelAusXp, levelVon, planAus, tiereAus, einsatzAus, einwohnerVon, anzeigename, partnerKurz, partnerStadt, sortiere, PLAN_FELDER }
