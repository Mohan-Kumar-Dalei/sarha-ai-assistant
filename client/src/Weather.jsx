import { useEffect, useMemo, useRef, useState } from "react";
import maplibregl from "maplibre-gl";
import "maplibre-gl/dist/maplibre-gl.css";
import "./weather.css";
import { HOME, whereAmI } from "./where.js";
import { Cloud, CloudDrizzle, CloudFog, CloudLightning, CloudMoon, CloudRain, CloudSnow, CloudSun, LocateFixed, Moon, Pause, Play, Search, Sun, X } from "lucide-react";

/**
 * Sara ki mausam wali HUD screen: hologram jaisa globe (grid, chamakti tat-rekha), asli baadal (NASA), baarish ka radar (RainViewer),
 * din-raat, aur Open-Meteo ka forecast, sci-fi gauges mein. place: { name, region, country, lat, lon }. Sab free, bina key ke.
 */

const GIBS = "https://gibs.earthdata.nasa.gov/wmts/epsg3857/best";
const MODES = [
  { id: "holo", label: "Holo" },
  { id: "satellite", label: "Satellite" },
  { id: "clouds", label: "Clouds" },
  { id: "rain", label: "Rain radar" },
];
const still = matchMedia("(prefers-reduced-motion: reduce)").matches;
const TAU = Math.PI * 2;

// Open-Meteo ke WMO code: naam aur nishaan
function sky(code, day = true) {
  if (code === 0) return { text: day ? "Clear sky" : "Clear night", Icon: day ? Sun : Moon };
  if (code === 1 || code === 2) return { text: code === 1 ? "Mostly clear" : "Partly cloudy", Icon: day ? CloudSun : CloudMoon };
  if (code === 3) return { text: "Overcast", Icon: Cloud };
  if (code === 45 || code === 48) return { text: "Fog", Icon: CloudFog };
  if (code >= 51 && code <= 57) return { text: "Drizzle", Icon: CloudDrizzle };
  if ((code >= 61 && code <= 67) || (code >= 80 && code <= 82)) return { text: code >= 65 || code === 82 ? "Heavy rain" : "Rain", Icon: CloudRain };
  if ((code >= 71 && code <= 77) || code === 85 || code === 86) return { text: "Snow", Icon: CloudSnow };
  if (code >= 95) return { text: "Thunderstorm", Icon: CloudLightning };
  return { text: "Cloudy", Icon: Cloud };
}

const level = (v, warn, bad) => (v >= bad ? "bad" : v >= warn ? "warn" : "ok");
const aqiName = (v) => (v <= 50 ? "Good" : v <= 100 ? "Moderate" : v <= 150 ? "Poor for some" : v <= 200 ? "Unhealthy" : v <= 300 ? "Very unhealthy" : "Hazardous");
const uvName = (v) => (v < 3 ? "Low" : v < 6 ? "Moderate" : v < 8 ? "High" : v < 11 ? "Very high" : "Extreme");
const compass = (deg) => ["N", "NE", "E", "SE", "S", "SW", "W", "NW"][Math.round(deg / 45) % 8];
const minutes = (iso) => Number(iso.slice(11, 13)) * 60 + Number(iso.slice(14, 16));
const clock = (iso) => {
  const h = Number(iso.slice(11, 13));
  return `${String(h % 12 || 12).padStart(2, "0")}:${iso.slice(14, 16)} ${h < 12 ? "AM" : "PM"}`;
};
const hourOnly = (iso) => {
  const h = Number(iso.slice(11, 13));
  return `${h % 12 || 12}${h < 12 ? "a" : "p"}`;
};
const dayName = (iso, i) => (i === 0 ? "TODAY" : new Date(`${iso}T12:00:00Z`).toLocaleDateString("en-US", { weekday: "short", timeZone: "UTC" }).toUpperCase());
const deg = (v, pos, neg) => `${Math.abs(v).toFixed(2)}°${v >= 0 ? pos : neg}`;

async function getJSON(url) {
  const res = await fetch(url);
  if (!res.ok) throw new Error(`Weather service said ${res.status}`);
  return res.json();
}

async function loadWeather({ lat, lon }) {
  const at = `latitude=${lat.toFixed(4)}&longitude=${lon.toFixed(4)}&timezone=auto`;
  const [w, air] = await Promise.all([
    getJSON(
      `https://api.open-meteo.com/v1/forecast?${at}&forecast_days=7` +
        "&current=temperature_2m,apparent_temperature,relative_humidity_2m,is_day,weather_code,cloud_cover,pressure_msl,wind_speed_10m,wind_direction_10m,wind_gusts_10m,precipitation,visibility,dew_point_2m" +
        "&hourly=temperature_2m,weather_code,precipitation_probability,is_day" +
        "&daily=weather_code,temperature_2m_max,temperature_2m_min,precipitation_probability_max,sunrise,sunset,uv_index_max",
    ),
    getJSON(`https://air-quality-api.open-meteo.com/v1/air-quality?${at}&current=us_aqi,pm2_5`).catch(() => null),
  ]);
  return { ...w, air: air?.current ?? null };
}

/** Suraj abhi kahan seedha upar hai, aur raat wala hissa (GeoJSON). */
function sunNow(date = new Date()) {
  const day = (Date.UTC(date.getUTCFullYear(), date.getUTCMonth(), date.getUTCDate()) - Date.UTC(date.getUTCFullYear(), 0, 0)) / 864e5;
  const g = (TAU / 365) * (day - 1 + (date.getUTCHours() - 12) / 24);
  const dec = 0.006918 - 0.399912 * Math.cos(g) + 0.070257 * Math.sin(g) - 0.006758 * Math.cos(2 * g) + 0.000907 * Math.sin(2 * g) - 0.002697 * Math.cos(3 * g) + 0.00148 * Math.sin(3 * g);
  const eqt = 229.18 * (0.000075 + 0.001868 * Math.cos(g) - 0.032077 * Math.sin(g) - 0.014615 * Math.cos(2 * g) - 0.040849 * Math.sin(2 * g));
  const utcMin = date.getUTCHours() * 60 + date.getUTCMinutes() + date.getUTCSeconds() / 60;
  const lon = ((-((utcMin + eqt) / 4 - 180) + 540) % 360) - 180;
  const ring = [];
  for (let x = -180; x <= 180; x += 2) {
    const y = (Math.atan(-Math.cos(((x - lon) * Math.PI) / 180) / Math.tan(dec)) * 180) / Math.PI;
    ring.push([x, Math.max(-85, Math.min(85, y))]);
  }
  const pole = dec > 0 ? -85 : 85;
  return { type: "Feature", properties: {}, geometry: { type: "Polygon", coordinates: [[...ring, [180, pole], [-180, pole], ring[0]]] } };
}

/** Globe par lat/lon ka jaal. */
function graticule() {
  const lines = [];
  for (let x = -180; x < 180; x += 15) lines.push(Array.from({ length: 35 }, (_, i) => [x, -85 + i * 5]));
  for (let y = -75; y <= 75; y += 15) lines.push(Array.from({ length: 73 }, (_, i) => [-180 + i * 5, y]));
  return { type: "Feature", properties: {}, geometry: { type: "MultiLineString", coordinates: lines } };
}

const yesterday = () => new Date(Date.now() - 864e5).toISOString().slice(0, 10);
const CYAN = "#4fd8ff";

function style() {
  const raster = (url, maxzoom) => ({ type: "raster", tiles: [url], tileSize: 256, maxzoom });
  const v = (layer) => ({ source: "v", "source-layer": layer });
  return {
    version: 8,
    glyphs: "https://tiles.openfreemap.org/fonts/{fontstack}/{range}.pbf",
    projection: { type: "globe" },
    sky: { "atmosphere-blend": ["interpolate", ["linear"], ["zoom"], 0, 1, 5, 1, 7, 0] },
    sources: {
      earth: raster(`${GIBS}/BlueMarble_NextGeneration/default/GoogleMapsCompatible_Level8/{z}/{y}/{x}.jpeg`, 8),
      today: raster(`${GIBS}/VIIRS_NOAA20_CorrectedReflectance_TrueColor/default/${yesterday()}/GoogleMapsCompatible_Level9/{z}/{y}/{x}.jpg`, 9),
      ir: raster(`${GIBS}/Himawari_AHI_Band13_Clean_Infrared/default/default/GoogleMapsCompatible_Level6/{z}/{y}/{x}.png`, 6),
      irWest: raster(`${GIBS}/GOES-East_ABI_Band13_Clean_Infrared/default/default/GoogleMapsCompatible_Level6/{z}/{y}/{x}.png`, 6),
      rain: raster(`${GIBS}/IMERG_Precipitation_Rate/default/default/GoogleMapsCompatible_Level6/{z}/{y}/{x}.png`, 6),
      v: { type: "vector", url: "https://tiles.openfreemap.org/planet" },
      night: { type: "geojson", data: sunNow() },
      grid: { type: "geojson", data: graticule() },
    },
    layers: [
      // Hologram: zameen gehri neeli-hari, samundar lagbhag kaala, kinare chamakte
      { id: "land", type: "background", paint: { "background-color": "#04212b" } },
      { id: "water", type: "fill", ...v("water"), paint: { "fill-color": "#010a12" } },
      { id: "earth", type: "raster", source: "earth", layout: { visibility: "none" }, paint: { "raster-brightness-max": 0.8, "raster-saturation": -0.1 } },
      { id: "today", type: "raster", source: "today", layout: { visibility: "none" }, paint: { "raster-brightness-max": 0.9 } },
      { id: "ir", type: "raster", source: "ir", layout: { visibility: "none" }, paint: { "raster-opacity": 0.8 } },
      { id: "irWest", type: "raster", source: "irWest", layout: { visibility: "none" }, paint: { "raster-opacity": 0.8 } },
      { id: "rain", type: "raster", source: "rain", layout: { visibility: "none" }, paint: { "raster-opacity": 0.9 } },
      { id: "night", type: "fill", source: "night", paint: { "fill-color": "#000306", "fill-opacity": 0.45, "fill-antialias": false } },
      { id: "grid", type: "line", source: "grid", paint: { "line-color": CYAN, "line-opacity": 0.13, "line-width": 0.6 } },
      { id: "coastGlow", type: "line", ...v("water"), paint: { "line-color": CYAN, "line-opacity": 0.35, "line-width": 3, "line-blur": 3 } },
      { id: "coast", type: "line", ...v("water"), paint: { "line-color": "#8ff0ff", "line-opacity": 0.85, "line-width": 0.8 } },
      { id: "states", type: "line", ...v("boundary"), minzoom: 3, filter: ["==", ["get", "admin_level"], 4], paint: { "line-color": CYAN, "line-opacity": 0.28, "line-width": 0.6, "line-dasharray": [2, 3] } },
      { id: "countries", type: "line", ...v("boundary"), filter: ["all", ["==", ["get", "admin_level"], 2], ["!=", ["get", "maritime"], 1]], paint: { "line-color": CYAN, "line-opacity": 0.6, "line-width": ["interpolate", ["linear"], ["zoom"], 1, 0.5, 6, 1.2] } },
      {
        id: "cityDots", type: "circle", ...v("place"), minzoom: 3.5, filter: ["in", ["get", "class"], ["literal", ["city"]]],
        paint: { "circle-radius": 2, "circle-color": "#bff6ff", "circle-blur": 0.2 },
      },
      {
        id: "cities", type: "symbol", ...v("place"), minzoom: 3.5, filter: ["in", ["get", "class"], ["literal", ["city", "town"]]],
        layout: { "text-field": ["upcase", ["get", "name:en"]], "text-font": ["Noto Sans Regular"], "text-size": ["interpolate", ["linear"], ["zoom"], 4, 9, 8, 12], "text-letter-spacing": 0.12, "text-offset": [0, 0.9] },
        paint: { "text-color": "#bff6ff", "text-halo-color": "#010a12", "text-halo-width": 1.2 },
      },
      {
        id: "countryNames", type: "symbol", ...v("place"), maxzoom: 5, filter: ["==", ["get", "class"], "country"],
        layout: { "text-field": ["upcase", ["get", "name:en"]], "text-font": ["Noto Sans Regular"], "text-size": 10, "text-letter-spacing": 0.3 },
        paint: { "text-color": "rgb(143 240 255 / .7)", "text-halo-color": "#010a12", "text-halo-width": 1 },
      },
    ],
  };
}

/** RainViewer ke pichhle 2 ghante ke radar frame. */
async function radarFrames() {
  const j = await getJSON("https://api.rainviewer.com/public/weather-maps.json");
  return [...(j.radar?.past ?? []), ...(j.radar?.nowcast ?? [])].map((f) => ({ time: f.time, url: `${j.host}${f.path}/256/{z}/{x}/{y}/2/1_1.png` }));
}

function Globe({ place, mode, now }) {
  const box = useRef(null);
  const map = useRef(null);
  const pin = useRef(null);
  const [frames, setFrames] = useState([]);
  const [frame, setFrame] = useState(0);
  const [playing, setPlaying] = useState(!still);

  useEffect(() => {
    const m = (map.current = new maplibregl.Map({
      container: box.current,
      style: style(),
      center: [place.lon - 80, Math.max(-25, Math.min(25, place.lat * 0.4))],
      zoom: 0.9,
      attributionControl: false,
      maxPitch: 60,
    }));
    m.on("load", () => m.flyTo({ center: [place.lon, place.lat], zoom: 3.1, pitch: 24, duration: still ? 0 : 4500, curve: 1.7, essential: true }));
    const tick = setInterval(() => m.getSource("night")?.setData(sunNow()), 60_000);
    return () => {
      clearInterval(tick);
      m.remove();
    };
  }, []);

  // Jagah badli: wahan udo, aur nishana lagao.
  useEffect(() => {
    const m = map.current;
    const el = document.createElement("div");
    el.className = "hud-reticle";
    el.innerHTML = `<svg viewBox="-50 -50 100 100" aria-hidden="true"><circle r="30" class="r1"/><circle r="20" class="r2"/><circle r="3" class="c"/><path d="M-46 0h12M34 0h12M0 -46v12M0 34v12" class="x"/></svg><span class="hud-callout"><b></b><small></small></span>`;
    el.querySelector("small").textContent = place.name.toUpperCase();
    pin.current?.remove();
    pin.current = new maplibregl.Marker({ element: el }).setLngLat([place.lon, place.lat]).addTo(m);
    if (m.loaded()) m.flyTo({ center: [place.lon, place.lat], zoom: Math.max(3.1, m.getZoom()), duration: still ? 0 : 2600, essential: true });
  }, [place.lat, place.lon, place.seek]);

  useEffect(() => {
    if (pin.current && now) pin.current.getElement().querySelector("b").textContent = `${Math.round(now.temperature_2m)}°C`;
  }, [now]);

  // Parat badlo
  useEffect(() => {
    const m = map.current;
    const apply = () => {
      const show = (id, on) => m.getLayer(id) && m.setLayoutProperty(id, "visibility", on ? "visible" : "none");
      const sat = mode === "satellite";
      show("earth", sat);
      show("today", sat);
      show("ir", mode === "clouds");
      show("irWest", mode === "clouds");
      show("rain", mode === "rain");
      for (let i = 0; m.getLayer(`radar${i}`); i++) show(`radar${i}`, mode === "rain");
      m.setPaintProperty("coast", "line-opacity", sat ? 0.35 : 0.85);
      m.setPaintProperty("coastGlow", "line-opacity", sat ? 0 : 0.35);
    };
    if (m.isStyleLoaded()) apply();
    else m.once("load", apply);
    if (mode === "rain" && !frames.length) radarFrames().then(setFrames, () => {});
  }, [mode, frames.length]);

  // Radar ke frame: sab pehle se laga do, phir baari-baari dikhao
  useEffect(() => {
    const m = map.current;
    if (!frames.length) return;
    const add = () => {
      frames.forEach((f, i) => {
        if (m.getSource(`radar${i}`)) return;
        m.addSource(`radar${i}`, { type: "raster", tiles: [f.url], tileSize: 256, maxzoom: 7 });
        m.addLayer({ id: `radar${i}`, type: "raster", source: `radar${i}`, paint: { "raster-opacity": 0, "raster-opacity-transition": { duration: 0 }, "raster-fade-duration": 0 } }, "night");
      });
      setFrame(frames.length - 1);
    };
    if (m.isStyleLoaded()) add();
    else m.once("load", add);
  }, [frames]);

  useEffect(() => {
    const m = map.current;
    frames.forEach((_, i) => m.getLayer(`radar${i}`) && m.setPaintProperty(`radar${i}`, "raster-opacity", i === frame && mode === "rain" ? 0.9 : 0));
  }, [frame, frames, mode]);

  useEffect(() => {
    if (!playing || mode !== "rain" || frames.length < 2) return;
    const t = setInterval(() => setFrame((f) => (f + 1) % frames.length), 650);
    return () => clearInterval(t);
  }, [playing, mode, frames.length]);

  const at = frames[frame];
  return (
    <div className="hud-globe">
      <div ref={box} className="hud-map" />
      {mode === "rain" && (
        <div className="hud-timeline">
          <button type="button" onClick={() => setPlaying((p) => !p)} aria-label={playing ? "Pause radar" : "Play radar"}>
            {playing ? <Pause size={14} /> : <Play size={14} />}
          </button>
          <input type="range" min={0} max={Math.max(0, frames.length - 1)} value={frame} onChange={(e) => (setPlaying(false), setFrame(Number(e.target.value)))} aria-label="Radar time" />
          <span>{at ? `RADAR ${new Date(at.time * 1000).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" })}` : "LOADING RADAR"}</span>
        </div>
      )}
    </div>
  );
}

/** HUD ka panna: kono par brackets, upar code jaisa naam. */
function Panel({ code, title, className = "", children }) {
  return (
    <section className={`hud-panel ${className}`} aria-label={title}>
      <header>
        <span>{title}</span>
        <i aria-hidden="true" />
        <small>{code}</small>
      </header>
      {children}
    </section>
  );
}

/** Bada gol gauge: aaj ke kam se zyada ke beech abhi ka taapmaan. */
function TempGauge({ w }) {
  const c = w.current;
  const lo = Math.min(w.daily.temperature_2m_min[0], c.temperature_2m);
  const hi = Math.max(w.daily.temperature_2m_max[0], c.temperature_2m);
  const f = (c.temperature_2m - lo) / Math.max(1, hi - lo);
  const start = -225;
  const sweep = 270;
  const R = 84;
  const at = ((start + sweep * f) * Math.PI) / 180;
  const arc = (from, to, r) => {
    const a = (from * Math.PI) / 180;
    const b = (to * Math.PI) / 180;
    return `M${Math.cos(a) * r} ${Math.sin(a) * r} A${r} ${r} 0 ${to - from > 180 ? 1 : 0} 1 ${Math.cos(b) * r} ${Math.sin(b) * r}`;
  };
  const look = sky(c.weather_code, c.is_day === 1);
  return (
    <div className="hud-gauge">
      <svg viewBox="-110 -110 220 220" aria-hidden="true">
        <circle r="104" className="g-ring spin-slow" />
        <circle r="96" className="g-dash spin-back" />
        {Array.from({ length: 55 }, (_, i) => {
          const a = ((start + (sweep * i) / 54) * Math.PI) / 180;
          const long = i % 9 === 0;
          return <line key={i} x1={Math.cos(a) * 70} y1={Math.sin(a) * 70} x2={Math.cos(a) * (long ? 62 : 66)} y2={Math.sin(a) * (long ? 62 : 66)} className={i / 54 <= f ? "t on" : "t"} />;
        })}
        <path d={arc(start, start + sweep, R)} className="g-track" />
        <path d={arc(start, start + sweep * Math.max(0.01, f), R)} className="g-fill" />
        <circle cx={Math.cos(at) * R} cy={Math.sin(at) * R} r="5" className="g-dot" />
      </svg>
      <div className="hud-gauge-mid">
        <small>TEMP</small>
        <strong>
          {Math.round(c.temperature_2m)}
          <sup>°C</sup>
        </strong>
        <span>{look.text.toUpperCase()}</span>
      </div>
      <div className="hud-gauge-ends">
        <span>L {Math.round(w.daily.temperature_2m_min[0])}°</span>
        <span>H {Math.round(w.daily.temperature_2m_max[0])}°</span>
      </div>
    </div>
  );
}

function Bar({ value, max, tone }) {
  const on = Math.round(Math.max(0, Math.min(1, value / max)) * 12);
  return (
    <span className={`hud-bar ${tone}`} aria-hidden="true">
      {Array.from({ length: 12 }, (_, i) => (
        <i key={i} className={i < on ? "on" : ""} />
      ))}
    </span>
  );
}

function Telemetry({ w }) {
  const c = w.current;
  const uv = w.daily.uv_index_max[0];
  const aqi = w.air?.us_aqi;
  const rows = [
    ["HUMIDITY", `${c.relative_humidity_2m}%`, c.relative_humidity_2m, 100, level(c.relative_humidity_2m, 80, 92)],
    ["FEELS LIKE", `${Math.round(c.apparent_temperature)}°C`, c.apparent_temperature, 50, level(c.apparent_temperature, 35, 41)],
    ["UV INDEX", `${Math.round(uv)} ${uvName(uv).toUpperCase()}`, uv, 12, level(uv, 6, 8)],
    ["AIR QUALITY", aqi != null ? `${aqi} ${aqiName(aqi).toUpperCase()}` : "NO DATA", aqi ?? 0, 300, level(aqi ?? 0, 101, 151)],
    ["CLOUD COVER", `${c.cloud_cover}%`, c.cloud_cover, 100, "ok"],
    ["VISIBILITY", c.visibility != null ? `${(c.visibility / 1000).toFixed(1)} KM` : "NO DATA", c.visibility != null ? 20000 - Math.min(20000, c.visibility) : 0, 20000, level(c.visibility != null ? 20000 - c.visibility : 0, 15000, 19000)],
    ["PRESSURE", `${Math.round(c.pressure_msl)} HPA`, c.pressure_msl - 960, 80, "ok"],
    ["DEW POINT", `${Math.round(c.dew_point_2m)}°C`, c.dew_point_2m, 35, level(c.dew_point_2m, 22, 26)],
  ];
  return (
    <Panel code="TLM-02" title="Telemetry">
      <dl className="hud-rows">
        {rows.map(([k, text, v, max, tone]) => (
          <div key={k} className={tone}>
            <dt>{k}</dt>
            <dd>{text}</dd>
            <Bar value={v} max={max} tone={tone} />
          </div>
        ))}
      </dl>
    </Panel>
  );
}

function WindRose({ c }) {
  const dir = c.wind_direction_10m;
  return (
    <Panel code="WND-03" title="Wind">
      <div className="hud-wind">
        <svg viewBox="-60 -60 120 120" aria-hidden="true">
          <circle r="54" className="w-ring" />
          <circle r="40" className="w-ring dim" />
          {Array.from({ length: 72 }, (_, i) => {
            const a = (i / 72) * TAU;
            const long = i % 9 === 0;
            return <line key={i} x1={Math.sin(a) * 54} y1={-Math.cos(a) * 54} x2={Math.sin(a) * (long ? 47 : 51)} y2={-Math.cos(a) * (long ? 47 : 51)} className="w-tick" />;
          })}
          {["N", "E", "S", "W"].map((t, i) => (
            <text key={t} x={Math.sin((i * TAU) / 4) * 33} y={-Math.cos((i * TAU) / 4) * 33 + 3.5} className="w-text">
              {t}
            </text>
          ))}
          <g style={{ rotate: `${dir + 180}deg` }} className="w-needle">
            <path d="M0 -46 L5 -30 L0 -34 L-5 -30 Z" />
            <line y1="-34" y2="24" />
          </g>
        </svg>
        <div>
          <strong>{Math.round(c.wind_speed_10m)}</strong>
          <small>KM/H</small>
          <p>
            FROM {compass(dir)} · {Math.round(dir)}°
          </p>
          <p>GUST {Math.round(c.wind_gusts_10m)} KM/H</p>
        </div>
      </div>
    </Panel>
  );
}

function Solar({ w }) {
  const rise = minutes(w.daily.sunrise[0]);
  const set = minutes(w.daily.sunset[0]);
  const now = minutes(w.current.time);
  const f = Math.max(0, Math.min(1, (now - rise) / (set - rise)));
  const up = now > rise && now < set;
  const a = Math.PI * (1 - f);
  const x = 100 + 82 * Math.cos(a);
  const y = 90 - 70 * Math.sin(a);
  const long = set - rise;
  return (
    <Panel code="SOL-04" title="Solar track">
      <svg viewBox="0 0 200 100" className="hud-solar" aria-hidden="true">
        <path d="M18 90 A82 70 0 0 1 182 90" className="s-track" />
        <path d={`M18 90 A82 70 0 0 1 ${x} ${y}`} className="s-done" />
        {Array.from({ length: 13 }, (_, i) => {
          const b = Math.PI * (1 - i / 12);
          return <line key={i} x1={100 + 82 * Math.cos(b)} y1={90 - 70 * Math.sin(b)} x2={100 + 76 * Math.cos(b)} y2={90 - 64 * Math.sin(b)} className="s-tick" />;
        })}
        <line x1="4" x2="196" y1="90" y2="90" className="s-horizon" />
        {up && <circle cx={x} cy={y} r="11" className="s-glow" />}
        <circle cx={x} cy={y} r="4.5" className={up ? "s-sun" : "s-sun down"} />
      </svg>
      <div className="hud-solar-times">
        <span>
          <small>RISE</small> {clock(w.daily.sunrise[0])}
        </span>
        <span>
          <small>DAYLIGHT</small> {Math.floor(long / 60)}H {String(long % 60).padStart(2, "0")}M
        </span>
        <span>
          <small>SET</small> {clock(w.daily.sunset[0])}
        </span>
      </div>
    </Panel>
  );
}

function Hours({ w }) {
  const list = useMemo(() => {
    const h = w.hourly;
    const from = Math.max(0, h.time.findIndex((t) => t >= w.current.time.slice(0, 13)));
    return h.time.slice(from, from + 24).map((t, i) => ({ t, temp: h.temperature_2m[from + i], code: h.weather_code[from + i], rain: h.precipitation_probability[from + i], day: h.is_day[from + i] === 1 }));
  }, [w]);
  const temps = list.map((x) => x.temp);
  const lo = Math.floor(Math.min(...temps)) - 1;
  const hi = Math.ceil(Math.max(...temps)) + 1;
  const W = 1000;
  const H = 120;
  const X = (i) => 20 + (i / (list.length - 1)) * (W - 40);
  const Y = (v) => 18 + (1 - (v - lo) / Math.max(1, hi - lo)) * 62;
  const line = list.map((x, i) => `${i ? "L" : "M"}${X(i).toFixed(1)} ${Y(x.temp).toFixed(1)}`).join(" ");
  return (
    <Panel code="FCST-24H" title="Next 24 hours" className="hud-hours">
      <svg viewBox={`0 0 ${W} ${H}`} preserveAspectRatio="none" className="hud-chart" aria-hidden="true">
        {[0, 1, 2, 3].map((k) => (
          <line key={k} x1="0" x2={W} y1={18 + k * 20.7} y2={18 + k * 20.7} className="c-grid" />
        ))}
        {list.map((x, i) => (
          <rect key={x.t} x={X(i) - 9} width="18" y={H - 4 - x.rain * 0.3} height={x.rain * 0.3} className="c-rain" />
        ))}
        <path d={`${line} L${X(list.length - 1)} ${H - 4} L${X(0)} ${H - 4} Z`} className="c-area" />
        <path d={line} className="c-line" />
      </svg>
      <div className="hud-hours-labels">
        {list.map((x, i) => {
          if (i % 3) return null;
          const { Icon } = sky(x.code, x.day);
          return (
            <div key={x.t} style={{ left: `${(X(i) / W) * 100}%` }}>
              <b>{Math.round(x.temp)}°</b>
              <Icon size={16} strokeWidth={1.6} />
              <small className={x.rain >= 30 ? "wet" : ""}>{x.rain}%</small>
              <time>{i === 0 ? "NOW" : hourOnly(x.t)}</time>
            </div>
          );
        })}
      </div>
    </Panel>
  );
}

function Days({ w }) {
  const d = w.daily;
  const lo = Math.min(...d.temperature_2m_min);
  const hi = Math.max(...d.temperature_2m_max);
  const pct = (v) => ((v - lo) / Math.max(1, hi - lo)) * 100;
  return (
    <Panel code="FCST-7D" title="7-day outlook">
      <ul className="hud-days">
        {d.time.map((t, i) => {
          const { Icon, text } = sky(d.weather_code[i]);
          const rain = d.precipitation_probability_max[i];
          return (
            <li key={t}>
              <span className="d-name">{dayName(t, i)}</span>
              <Icon size={16} strokeWidth={1.6} aria-label={text} />
              <span className={rain >= 30 ? "d-rain wet" : "d-rain"}>{rain}%</span>
              <span className="d-lo">{Math.round(d.temperature_2m_min[i])}°</span>
              <span className="d-range">
                <i style={{ left: `${pct(d.temperature_2m_min[i])}%`, right: `${100 - pct(d.temperature_2m_max[i])}%` }} />
              </span>
              <span className="d-hi">{Math.round(d.temperature_2m_max[i])}°</span>
            </li>
          );
        })}
      </ul>
    </Panel>
  );
}

function Finder({ onPick }) {
  const [q, setQ] = useState("");
  const [found, setFound] = useState([]);
  useEffect(() => {
    if (q.trim().length < 2) return setFound([]);
    const t = setTimeout(() => {
      getJSON(`https://geocoding-api.open-meteo.com/v1/search?count=5&language=en&name=${encodeURIComponent(q.trim())}`).then(
        (j) => setFound(j.results ?? []),
        () => setFound([]),
      );
    }, 280);
    return () => clearTimeout(t);
  }, [q]);
  const pick = (r) => {
    onPick({ name: r.name, region: r.admin1 ?? "", country: r.country ?? "", lat: r.latitude, lon: r.longitude });
    setQ("");
    setFound([]);
  };
  return (
    <div className="hud-search">
      <Search size={14} aria-hidden="true" />
      <input value={q} onChange={(e) => setQ(e.target.value)} onKeyDown={(e) => e.key === "Enter" && found[0] && pick(found[0])} placeholder="SCAN A CITY" aria-label="Search a city" />
      {found.length > 0 && (
        <ul role="listbox">
          {found.map((r) => (
            <li key={r.id}>
              <button type="button" onClick={() => pick(r)}>
                <strong>{r.name}</strong> <span>{[r.admin1, r.country].filter(Boolean).join(", ")}</span>
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}


export default function Weather({ place: asked, onClose }) {
  const [place, setPlace] = useState(asked);
  const [w, setW] = useState(null);
  const [error, setError] = useState("");
  const [note, setNote] = useState("");
  const [finding, setFinding] = useState(false);
  const findMe = () => {
    if (finding) return;
    setFinding(true);
    setNote("LOCATING…");
    whereAmI().then(
      (spot) => {
        setPlace({ ...spot, seek: Date.now() });
        setNote(`LOCKED · ${spot.name.toUpperCase()}`);
      },
      () => {
        setPlace({ ...HOME, seek: Date.now() });
        setNote("LOCATION OFFLINE · SHOWING BHUBANESWAR");
      },
    ).finally(() => setFinding(false));
  };
  useEffect(() => {
    if (!note || finding) return;
    const t = setTimeout(() => setNote(""), 3500);
    return () => clearTimeout(t);
  }, [note, finding]);
  const [mode, setMode] = useState("holo");
  const [tick, setTick] = useState(Date.now());

  useEffect(() => setPlace(asked), [asked]);
  useEffect(() => {
    let gone = false;
    setError("");
    loadWeather(place).then(
      (x) => !gone && setW(x),
      (e) => !gone && setError(e.message),
    );
    const again = setInterval(() => loadWeather(place).then((x) => !gone && setW(x), () => {}), 10 * 60_000);
    return () => {
      gone = true;
      clearInterval(again);
    };
  }, [place.lat, place.lon]);
  useEffect(() => {
    const t = setInterval(() => setTick(Date.now()), 1000);
    const esc = (e) => e.key === "Escape" && onClose();
    addEventListener("keydown", esc);
    return () => {
      clearInterval(t);
      removeEventListener("keydown", esc);
    };
  }, [onClose]);

  const local = w ? new Date(tick + w.utc_offset_seconds * 1000) : null;
  const localText = local ? local.toLocaleTimeString("en-GB", { timeZone: "UTC", hour12: false }) : "--:--:--";
  const utc = new Date(tick).toISOString().slice(11, 19);

  return (
    <div className="hud-weather" role="dialog" aria-label={`Weather in ${place.name}`}>
      <Globe place={place} mode={mode} now={w?.current} />
      <div className="hud-fx" aria-hidden="true" />
      <div className="hud-frame" aria-hidden="true">
        <i />
        <i />
        <i />
        <i />
      </div>

      <header className="hud-top">
        <div className="hud-title">
          <p className="hud-kicker">
            <span className="live" /> SARA // ATMOSPHERIC SCAN
          </p>
          <h2>{place.name.toUpperCase()}</h2>
          <p className="hud-sub">
            {[place.region, place.country].filter(Boolean).join(" · ").toUpperCase()} <span>|</span> {deg(place.lat, "N", "S")} {deg(place.lon, "E", "W")}
          </p>
        </div>
        <div className="hud-clock">
          <div>
            <small>LOCAL</small>
            <b>{localText}</b>
          </div>
          <div>
            <small>UTC</small>
            <b>{utc}</b>
          </div>
        </div>
        <div className="hud-tools">
          <Finder onPick={setPlace} />
          <button type="button" className="hud-btn" onClick={findMe} disabled={finding} aria-busy={finding} aria-label="My location" title="My location">
            <LocateFixed size={16} />
          </button>
          <button type="button" className="hud-btn" onClick={onClose} aria-label="Close weather" title="Close (Esc)">
            <X size={18} />
          </button>
        </div>
      </header>

      {note && <p className="hud-note" role="status">{note}</p>}
      {!w ? (
        <p className="hud-wait">{error || "ACQUIRING ATMOSPHERIC DATA…"}</p>
      ) : (
        <>
          <aside className="hud-left">
            <Panel code="CUR-01" title="Current conditions">
              <TempGauge w={w} />
            </Panel>
            <Telemetry w={w} />
          </aside>
          <aside className="hud-right">
            <WindRose c={w.current} />
            <Solar w={w} />
            <Days w={w} />
          </aside>
          <footer className="hud-bottom">
            <Hours w={w} />
          </footer>
        </>
      )}

      <div className="hud-dock">
        <div className="hud-modes" role="radiogroup" aria-label="Map layer">
          {MODES.map((m) => (
            <button key={m.id} type="button" role="radio" aria-checked={mode === m.id} className={mode === m.id ? "on" : ""} onClick={() => setMode(m.id)}>
              {m.label}
            </button>
          ))}
        </div>
        {mode === "clouds" && <p className="hud-legend">LIVE INFRARED · CLOUD-TOP TEMP <i /> WARM → STORM</p>}
        {mode === "satellite" && <p className="hud-legend">TRUE-COLOUR SATELLITE · LAST FULL PASS</p>}
        {mode === "rain" && <p className="hud-legend">RAIN RADAR · LAST 2 HOURS + GLOBAL RAINFALL</p>}
        <p className="hud-credit">
          NASA GIBS · <a href="https://www.rainviewer.com" target="_blank" rel="noreferrer">RAINVIEWER</a> · <a href="https://open-meteo.com" target="_blank" rel="noreferrer">OPEN-METEO</a> · © OPENSTREETMAP · OPENFREEMAP
        </p>
      </div>
    </div>
  );
}
