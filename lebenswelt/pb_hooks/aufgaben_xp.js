// XP für erledigte Aufgaben, wie die App sie beim Abhaken rechnet. Als Modul, weil PocketBase jeden Handler in
// einem eigenen Kontext ausführt.
//
// Abschrift aus der App (Repository Claude): app/src/game/regeln.ts (XP_AUFWAND, XP, TAGESGRENZE_EIGENE_AUFGABEN,
// xpFuerAufgabe, mitTagesgrenze) und app/src/game/einschaetzung.ts (schaetzeAufwand, istUnangenehm). Die App ist die
// Quelle, gebucht wird nur dort; hier dient die Formel für die Vorschau `xp_erwartet` der Route /api/lebenswelt/erledigt.
// Damit die beiden nicht auseinanderlaufen, vergleicht app/src/game/aufgaben_xp_gleich.test.ts (vitest mit E2E_ADDON)
// diese Datei mit der App. Wer dort etwas ändert, ändert es hier mit.

const AUFWAENDE = ["unter 2 Min", "unter 15 min", "bis 30 min", "bis 1 Std", "2 Std und mehr"]
const ENERGIEN = ["hoch", "mittel", "niedrig"]

const XP_AUFWAND = {
  "unter 2 Min": 5,
  "unter 15 min": 10,
  "bis 30 min": 20,
  "bis 1 Std": 35,
  "2 Std und mehr": 50,
}

const XP = {
  zielFaktor: 1.5,
  energieHochBonus: 10,
  froschBonus: 25,
  unangenehmFaktor: 1.5,
  unangenehmMindestens: 10,
}

const TAGESGRENZE_EIGENE_AUFGABEN = 300

const muster = (woerter) => new RegExp(`(${woerter.join("|")})`, "i")

const SEHR_GROSS = muster([
  "umzug", "renovier", "tapezier", "streichen", "steuererklärung", "garten (umgraben|anlegen|winterfest)", "keller (aus|auf)räumen",
  "dachboden (aus|auf)räumen", "garage (aus|auf)räumen", "zaun", "terrasse (bauen|anlegen)", "ausmisten", "projekt", "präsentation", "konzept", "ausarbeit", "hausarbeit", "umbau",
  "fliesen", "laminat", "boden verlegen", "grundputz", "frühjahrsputz", "lehrgang", "schulung",
])
const GROSS = muster([
  "aufräum", "putz", "reinig", "fenster putzen", "bügeln", "installier", "einbau", "verlegen", "finanzplanung", "berechnen", "herstellen", "aufstellen", "wäsche", "großeinkauf", "wocheneinkauf", "einkaufen", "reparier", "montier",
  "aufbauen", "abbauen", "anbringen", "bohren", "vorkoch", "meal ?prep", "kochen", "backen", "vorbereit", "lernen", "recherch", "bericht",
  "antrag", "bewerbung", "formular", "sortier", "steuer", "rasen", "hecke", "unkraut", "auto waschen", "reifenwechsel", "arzttermin",
  "zahnarzt", "besuch", "fahren nach", "ablage",
])
const SCHNELL = muster([
  "mail", "e-mail", "antwort", "zurückschreib", "nachricht", "whatsapp", "sms", "bestell", "überweis", "bezahl", "anruf", "anrufen",
  "telefon", "rückruf", "termin (machen|vereinbaren|ausmachen|absagen|verschieben)", "kündig", "abmeld", "anmeld", "drucken", "scannen",
  "unterschreib", "einwerfen", "abschicken", "versenden", "retoure", "zurückschicken", "abholen", "rausbringen", "notier", "erinner",
  "nachfragen", "bescheid", "klären", "besprechen", "absprechen", "kontaktieren", "fragen", "link", "liste", "eintragen", "buchen", "reservier",
])
const ABSPRACHE = /^(mit \S+ )?(klären|besprechen|absprechen|abstimmen)|^(weiteres vorgehen|frage[n]?\b)/i
const WINZIG = muster(["^kurz ", "schnell ", "abhaken", "bestätigen", "weiterleiten", "zusagen", "absagen", "liken", "speichern"])

/** Geschätzter Aufwand nach Stichworten; ohne Treffer „bis 30 min“. */
function schaetzeAufwand(titel) {
  const t = String(titel || "").trim()
  if (ABSPRACHE.test(t)) return "unter 15 min"
  if (SEHR_GROSS.test(t)) return "2 Std und mehr"
  if (WINZIG.test(t)) return "unter 2 Min"
  if (GROSS.test(t)) return "bis 1 Std"
  if (SCHNELL.test(t)) return "unter 15 min"
  return "bis 30 min"
}

const UNANGENEHM = muster([
  "steuer", "finanzamt", "behörde", "\\bamt\\b", "ämter", "bürgeramt", "zulassungsstelle", "arzt", "zahnarzt", "blutabnahme", "impfung",
  "krankenkasse", "versicherung", "kündig", "mahnung", "widerspruch", "einspruch", "reklam", "beschwerde", "anwalt", "gericht",
  "\\bbank\\b", "kredit", "schulden", "nachzahlung", "rechnung (prüfen|bezahlen|klären)", "putz", "klo", "toilette", "abfluss", "kühlschrank",
  "backofen", "ausmisten", "bügeln", "fenster putzen", "unkraut", "formular", "antrag", "elterngeld", "kindergeld", "tüv",
  "werkstatt anrufen", "reifenwechsel", "aussprache", "konflikt", "unangenehm", "aufgeschoben", "endlich", "nervig",
  "rückruf", "hotline", "reparatur", "schaden", "polizei melden", "nebenkosten", "jahresabrechnung",
])

/** Unangenehm nach Stichworten (Behörde, Arzt, Putzen, Reklamation …). */
function istUnangenehm(titel) {
  return UNANGENEHM.test(String(titel || ""))
}

/** XP für eine erledigte Aufgabe, vor Anwendung der Tagesgrenze ({aufwand, energie?, mitZiel?, frosch?, erledigtVor11?, unangenehm?}). */
function xpFuerAufgabe(a) {
  let xp = XP_AUFWAND[a.aufwand]
  if (a.unangenehm) xp = Math.max(xp * XP.unangenehmFaktor, xp + XP.unangenehmMindestens)
  if (a.mitZiel) xp *= XP.zielFaktor
  if (a.energie === "hoch") xp += XP.energieHochBonus
  if (a.frosch && a.erledigtVor11) xp += XP.froschBonus
  return Math.round(xp)
}

/** Wendet die Tagesgrenze für selbst angelegte Aufgaben an. */
function mitTagesgrenze(bisherHeute, neu) {
  return Math.max(0, Math.min(neu, TAGESGRENZE_EIGENE_AUFGABEN - bisherHeute))
}

module.exports = { AUFWAENDE, ENERGIEN, XP_AUFWAND, XP, TAGESGRENZE_EIGENE_AUFGABEN, schaetzeAufwand, istUnangenehm, xpFuerAufgabe, mitTagesgrenze }
