// Vicky kahan hain: pehle ghar (Bhubaneswar), "My location" par internet se pata karte hain.
export const HOME = { name: "Bhubaneswar", region: "Odisha", country: "India", lat: 20.2961, lon: 85.8245 };

const SOURCES = [
  ["https://get.geojs.io/v1/ip/geo.json", (j) => j.latitude && { name: j.city, region: j.region, country: j.country, lat: +j.latitude, lon: +j.longitude }],
  ["https://ipwho.is/?fields=success,city,region,country,latitude,longitude", (j) => j.success && { name: j.city, region: j.region, country: j.country, lat: j.latitude, lon: j.longitude }],
];
const KEEP = "sarha-where";

export async function whereAmI() {
  try {
    const kept = JSON.parse(sessionStorage.getItem(KEEP) || "null");
    if (kept && Date.now() - kept.at < 3600_000) return kept.spot;
  } catch {}
  for (const [url, read] of SOURCES) {
    try {
      const res = await fetch(url, { signal: AbortSignal.timeout(6000) });
      if (!res.ok) continue;
      const got = read(await res.json());
      if (got && Number.isFinite(got.lat) && Number.isFinite(got.lon)) {
        const spot = { name: got.name || "Your location", region: got.region ?? "", country: got.country ?? "", lat: got.lat, lon: got.lon };
        sessionStorage.setItem(KEEP, JSON.stringify({ at: Date.now(), spot }));
        return spot;
      }
    } catch {}
  }
  throw new Error("Could not find your location right now.");
}
