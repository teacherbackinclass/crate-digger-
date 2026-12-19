/* Weather for Spindle's remarks, from Open-Meteo (free, no account, no key).
   Only the town name you type is sent to find it, then its rounded coordinates for the forecast.
   Nothing else about you or your records leaves the phone. */

const GEO = "https://geocoding-api.open-meteo.com/v1/search";
const FORECAST = "https://api.open-meteo.com/v1/forecast";

/* Finds a town by name. Returns { label, lat, lon } or null. */
export async function findTown(name) {
  const res = await fetch(GEO + "?count=1&language=en&format=json&name=" + encodeURIComponent(name));
  if (!res.ok) throw new Error("The weather service didn't answer. Try again in a bit.");
  const j = await res.json();
  const t = j.results && j.results[0];
  if (!t) return null;
  return {
    label: [t.name, t.admin1, t.country_code].filter(Boolean).join(", "),
    unit: ["US", "LR", "MM"].includes(t.country_code) ? "F" : "C",
    lat: Math.round(t.latitude * 100) / 100, lon: Math.round(t.longitude * 100) / 100
  };
}

/* What it's doing outside right now: { kind, temp, unit, sunrise, sunset }.
   sunrise and sunset are minutes after local midnight in that town (for the room lighting), or null.
   kind is one of storm, snow, rain, fog, cloudy, partly, clear. */
export async function weatherNow(lat, lon, unit = "C") {
  const res = await fetch(FORECAST + "?latitude=" + lat + "&longitude=" + lon + "&current=weather_code,temperature_2m&daily=sunrise,sunset&forecast_days=1&timezone=auto" +
    (unit === "F" ? "&temperature_unit=fahrenheit" : ""));
  if (!res.ok) return null;
  const j = await res.json();
  const cur = j.current || {};
  const c = cur.weather_code || 0;
  /* WMO weather codes */
  let kind = "clear";
  if (c >= 95) kind = "storm";
  else if ((c >= 71 && c <= 77) || c === 85 || c === 86) kind = "snow";
  else if ((c >= 51 && c <= 67) || (c >= 80 && c <= 82)) kind = "rain";
  else if (c === 45 || c === 48) kind = "fog";
  else if (c === 3) kind = "cloudy";
  else if (c === 1 || c === 2) kind = "partly";
  const mins = (t) => { const m = /T(\d\d):(\d\d)/.exec(t || ""); return m ? Number(m[1]) * 60 + Number(m[2]) : null; };
  const d = j.daily || {};
  return { kind, temp: Math.round(cur.temperature_2m), unit, sunrise: mins(d.sunrise && d.sunrise[0]), sunset: mins(d.sunset && d.sunset[0]) };
}
