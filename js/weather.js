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
    lat: Math.round(t.latitude * 100) / 100, lon: Math.round(t.longitude * 100) / 100
  };
}

/* What it's doing outside right now: "storm", "snow", "rain", or "" for nothing worth mentioning. */
export async function weatherNow(lat, lon) {
  const res = await fetch(FORECAST + "?latitude=" + lat + "&longitude=" + lon + "&current=weather_code,precipitation");
  if (!res.ok) return "";
  const j = await res.json();
  const c = (j.current && j.current.weather_code) || 0;
  /* WMO weather codes */
  if (c >= 95) return "storm";
  if ((c >= 71 && c <= 77) || c === 85 || c === 86) return "snow";
  if ((c >= 51 && c <= 67) || (c >= 80 && c <= 82)) return "rain";
  return "";
}
