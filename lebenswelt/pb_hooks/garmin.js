// Garmin-Tageswerte aus Home Assistant (Integration Garmin Connect) für die Anzeige in der App und als Tagesverlauf.
// Gute Werte bringen ein paar XP, schlechte kosten nie etwas (Entscheidung vom 19.10.2026). Auf die Einsatzwelt
// wirkt Garmin nicht (docs/integrationen/KONZEPT.md, Abschnitt 5; DORFDIENSTE.md 12.6).
// tageswerte() und xpAus() sind rein und in Node getestet (test/kalender.test.js).

/** Feld in der Antwort → Endung der Entität nach dem Präfix (z. B. sensor.garmin_connect_). */
const FELDER = {
  schritte: "steps",
  schrittziel: "daily_step_goal",
  schritte_gestern: "yesterday_steps",
  schritte_wochenschnitt: "weekly_step_average",
  distanz_m: "distance",
  etagen: "floors_ascended",
  etagen_ziel: "floors_ascended_goal",
  intensiv_min: "intensity_minutes",
  intensiv_ziel_woche: "intensity_minutes_goal",
  aktive_kalorien: "active_calories",
  kalorien: "calories",
  ruhepuls: "resting_heart_rate",
  ruhepuls_7_tage: "7_day_average_resting_heart_rate",
  body_battery: "body_battery",
  body_battery_hoch: "body_battery_highest",
  body_battery_tief: "body_battery_lowest",
  body_battery_geladen: "body_battery_charged",
  body_battery_verbraucht: "body_battery_drained",
  stress: "average_stress_level",
  schlaf_min: "sleep_duration",
  schlafbedarf_min: "sleep_need",
  schlafwert: "sleep_score",
  tiefschlaf_min: "deep_sleep",
  leichtschlaf_min: "light_sleep",
  rem_min: "rem_sleep",
  wach_min: "awake_duration",
  zu_bett: "bedtime",
  aufgewacht: "wake_time",
  hrv_status: "hrv_status",
  hrv_nacht: "hrv_last_night_average",
  hrv_woche: "hrv_weekly_average",
  hrv_basis: "hrv_baseline",
  trainingsbereitschaft: "training_readiness",
  erholung_h: "recovery_time",
  laktat_puls: "lactate_threshold_heart_rate",
  vo2max: "vo2_max",
  fitnessalter: "fitness_age",
  naechstes_training: "next_scheduled_workout",
  letzte_aktivitaet: "last_activity",
  synchronisiert: "last_synced",
}

/**
 * XP für gute Tageswerte: nur Plus, je Regel die höchste erreichte Stufe, höchstens max je Tag. Ausgewertet wird der
 * Tag um 23:55 Uhr (Schlaf der Nacht davor, Schritte des Tages).
 */
const XP = {
  max: 20,
  regeln: [
    { id: "schlafwert", text: "Schlafwert", feld: "schlafwert", stufen: [[90, 8], [80, 5], [70, 2]] },
    { id: "schlafdauer", text: "Schlafbedarf gedeckt", wenn: (w) => w.schlaf_min > 0 && w.schlafbedarf_min > 0 && w.schlaf_min >= w.schlafbedarf_min, xp: 3 },
    { id: "schritte", text: "Schrittziel erreicht", wenn: (w) => w.schritte > 0 && w.schrittziel > 0 && w.schritte >= w.schrittziel, xp: 5 },
    { id: "hrv", text: "HRV ausgeglichen", wenn: (w) => String(w.hrv_status || "").toLowerCase() === "balanced", xp: 2 },
    { id: "body_battery", text: "Body Battery morgens voll", feld: "body_battery_hoch", stufen: [[90, 2]] },
  ],
}

/** XP aus den Tageswerten: {summe, gruende: [{id, text, xp}]}. */
function xpAus(w) {
  const gruende = []
  for (const r of XP.regeln) {
    let xp = 0
    if (r.stufen) {
      const v = Number(w[r.feld])
      for (const [ab, n] of r.stufen) if (isFinite(v) && v >= ab) {
        xp = n
        break
      }
    } else if (r.wenn(w)) xp = r.xp
    if (xp) gruende.push({ id: r.id, text: r.text, xp })
  }
  const summe = Math.min(XP.max, gruende.reduce((n, g) => n + g.xp, 0))
  return { summe, gruende }
}

/** Präfix der Garmin-Sensoren aus der Option garmin_sensor (sensor.garmin_connect_last_activities). */
function praefix(sensor) {
  const s = String(sensor || "sensor.garmin_connect_last_activities")
  return s.replace(/last_activities$/, "")
}

/** Tageswerte aus den Zuständen von Home Assistant (Liste aus /api/states). Zahlen als Zahl, unbekannt fehlt. */
function tageswerte(zustaende, sensor) {
  const p = praefix(sensor)
  const nach = {}
  for (const z of zustaende || []) if (z && typeof z.entity_id === "string" && z.entity_id.indexOf(p) === 0) nach[z.entity_id.slice(p.length)] = z
  const aus = {}
  for (const [feld, endung] of Object.entries(FELDER)) {
    const z = nach[endung]
    if (!z || z.state === "unknown" || z.state === "unavailable" || z.state === "" || z.state === null) continue
    const n = Number(z.state)
    aus[feld] = isFinite(n) && /^-?[\d.]+$/.test(String(z.state)) ? Math.round(n * 100) / 100 : String(z.state)
  }
  // Schlafdauer: Der Sensor „sleep_duration“ zählt nur den Schlaf ab Mitternacht. Wer um 4:30 Uhr aufsteht, hat dort
  // immer etwa 4 h 30 min, egal wann er ins Bett ging. Die Schlafphasen gelten für die ganze Nacht; ihre Summe ist die
  // Schlafzeit, wie Garmin Connect sie zeigt (Wachphasen zählen nicht). Den Wert des Sensors behalten wir zum Vergleich.
  const zahl = (x) => typeof x === "number" && isFinite(x) && x >= 0
  if (zahl(aus.tiefschlaf_min) && zahl(aus.leichtschlaf_min)) {
    const summe = aus.tiefschlaf_min + aus.leichtschlaf_min + (zahl(aus.rem_min) ? aus.rem_min : 0)
    if (summe > 0) {
      if (aus.schlaf_min !== undefined) aus.schlaf_min_sensor = aus.schlaf_min
      aus.schlaf_min = Math.round(summe)
    }
  }
  return aus
}

module.exports = { tageswerte, xpAus, praefix, FELDER, XP }
