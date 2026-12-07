import { getAppConfig } from "../config";
import { logEvent } from "../logger";
import { withRetry } from "../retry";

export interface DiscoveredBusiness {
  external_place_id: string;
  business_name: string;
  business_category: string;
  city: string | null;
  state: string | null;
  country: string | null;
  address: string | null;
  public_phone: string | null;
  public_email: string | null;
  candidate_website_url: string | null;
  instagram_url: string | null;
  facebook_url: string | null;
  google_business_url: string | null;
  google_rating: number | null;
  google_review_count: number | null;
  discovery_source: "google_places" | "osm_overpass";
  source_urls: string[];
}

interface GooglePlaceItem {
  id?: string;
  displayName?: { text?: string };
  formattedAddress?: string;
  addressComponents?: Array<{
    longText?: string;
    shortText?: string;
    types?: string[];
  }>;
  nationalPhoneNumber?: string;
  internationalPhoneNumber?: string;
  websiteUri?: string;
  googleMapsUri?: string;
  businessStatus?: string;
  rating?: number;
  userRatingCount?: number;
}

function parseAddressComponents(
  components: GooglePlaceItem["addressComponents"],
  fallbackCity: string,
  fallbackState?: string,
  fallbackCountry?: string
) {
  let city = fallbackCity || null;
  let state = fallbackState || null;
  let country = fallbackCountry || null;

  for (const c of components ?? []) {
    const types = c.types ?? [];
    if (types.includes("locality") && c.longText) city = c.longText;
    if (types.includes("administrative_area_level_1") && c.longText) state = c.longText;
    if (types.includes("country") && c.longText) country = c.longText;
  }

  return { city, state, country };
}

export async function discoverViaGooglePlaces(params: {
  category: string;
  city: string;
  state?: string;
  country: string;
  limit?: number;
}): Promise<DiscoveredBusiness[]> {
  const cfg = getAppConfig();
  if (!cfg.googlePlacesApiKey) {
    return [];
  }

  const textQuery = [params.category, "in", params.city, params.state, params.country]
    .filter(Boolean)
    .join(" ");

  const data = await withRetry(
    async () => {
      const res = await fetch("https://places.googleapis.com/v1/places:searchText", {
        method: "POST",
        signal: AbortSignal.timeout(12000),
        headers: {
          "Content-Type": "application/json",
          "X-Goog-Api-Key": cfg.googlePlacesApiKey,
          "X-Goog-FieldMask": [
            "places.id",
            "places.displayName",
            "places.formattedAddress",
            "places.addressComponents",
            "places.nationalPhoneNumber",
            "places.internationalPhoneNumber",
            "places.websiteUri",
            "places.googleMapsUri",
            "places.businessStatus",
            "places.rating",
            "places.userRatingCount",
          ].join(","),
        },
        body: JSON.stringify({
          textQuery,
          maxResultCount: Math.min(20, params.limit ?? 10),
        }),
      });
      if (!res.ok) {
        const text = await res.text();
        throw new Error(`Google Places API (${res.status}): ${text}`);
      }
      return (await res.json()) as { places?: GooglePlaceItem[] };
    },
    { retries: 2, label: "google_places" }
  );

  const results: DiscoveredBusiness[] = [];
  for (const p of data.places ?? []) {
    if (!p.id || !p.displayName?.text) continue;
    if (p.businessStatus && p.businessStatus !== "OPERATIONAL") continue;

    const loc = parseAddressComponents(
      p.addressComponents,
      params.city,
      params.state,
      params.country
    );

    const sources: string[] = [];
    if (p.googleMapsUri) sources.push(p.googleMapsUri);
    if (p.websiteUri) sources.push(p.websiteUri);

    results.push({
      external_place_id: `gplace_${p.id}`,
      business_name: p.displayName.text,
      business_category: params.category,
      city: loc.city,
      state: loc.state,
      country: loc.country,
      address: p.formattedAddress ?? null,
      public_phone: p.internationalPhoneNumber || p.nationalPhoneNumber || null,
      public_email: null,
      candidate_website_url: p.websiteUri ?? null,
      instagram_url: null,
      facebook_url: null,
      google_business_url: p.googleMapsUri ?? null,
      google_rating: typeof p.rating === "number" ? p.rating : null,
      google_review_count: typeof p.userRatingCount === "number" ? p.userRatingCount : null,
      discovery_source: "google_places",
      source_urls: sources,
    });
  }

  return results;
}

const CATEGORY_TO_OSM_FILTERS: Array<{ match: RegExp; osmTag: string }> = [
  { match: /interior|modular kitchen|renovation/i, osmTag: '["shop"~"interior_decoration|kitchen|furniture|doityourself"]' },
  { match: /architect/i, osmTag: '["office"="architect"]' },
  { match: /construction/i, osmTag: '["office"="construction_company"]' },
  { match: /real estate|property/i, osmTag: '["office"="estate_agent"]' },
  { match: /restaurant|cafe/i, osmTag: '["amenity"~"restaurant|cafe"]' },
  { match: /hotel/i, osmTag: '["tourism"~"hotel|guest_house"]' },
  { match: /clinic|dental/i, osmTag: '["amenity"~"clinic|dentist|doctors"]' },
  { match: /beauty|salon/i, osmTag: '["shop"~"beauty|hairdresser"]' },
  { match: /gym|fitness/i, osmTag: '["leisure"="fitness_centre"]' },
  { match: /travel/i, osmTag: '["shop"="travel_agency"]' },
  { match: /photography/i, osmTag: '["shop"="photo"]' },
  { match: /educational|coaching/i, osmTag: '["amenity"~"school|college|training"]' },
  { match: /boutique|retail|fashion/i, osmTag: '["shop"~"boutique|clothes|jewelry|gift"]' },
  { match: /manufactur|wholesale|supplier/i, osmTag: '["craft"]["name"]' },
  { match: /consultant|lawyer|ca|account/i, osmTag: '["office"~"lawyer|accountant|consulting"]' },
];

function getOsmFilterForCategory(category: string): string {
  for (const entry of CATEGORY_TO_OSM_FILTERS) {
    if (entry.match.test(category)) return entry.osmTag;
  }
  return '["office"~"company|consulting|estate_agent|architect"]["name"]';
}

const OVERPASS_ENDPOINTS = [
  "https://maps.mail.ru/osm/tools/overpass/api/interpreter",
  "https://overpass.osm.ch/api/interpreter",
  "https://overpass-api.de/api/interpreter",
];

const cityCoordCache = new Map<string, { lat: number; lon: number } | null>();

async function resolveCityCoordinates(
  city: string,
  state: string | undefined,
  country: string
): Promise<{ lat: number; lon: number } | null> {
  const cacheKey = `${city}|${state || ""}|${country}`.toLowerCase();
  if (cityCoordCache.has(cacheKey)) {
    return cityCoordCache.get(cacheKey) ?? null;
  }

  try {
    const q = [city, state, country].filter(Boolean).join(", ");
    const res = await fetch(
      `https://nominatim.openstreetmap.org/search?format=json&limit=1&q=${encodeURIComponent(q)}`,
      {
        signal: AbortSignal.timeout(8000),
        headers: {
          "User-Agent": "IndependentWebDevLeadFinder/1.0",
        },
      }
    );
    if (res.ok) {
      const rows = (await res.json()) as Array<{ lat?: string; lon?: string }>;
      const first = rows[0];
      if (first?.lat && first?.lon) {
        const coords = { lat: Number(first.lat), lon: Number(first.lon) };
        if (Number.isFinite(coords.lat) && Number.isFinite(coords.lon)) {
          cityCoordCache.set(cacheKey, coords);
          return coords;
        }
      }
    }
  } catch {
    // Fall back to Overpass area query below
  }

  cityCoordCache.set(cacheKey, null);
  return null;
}

export async function discoverViaOverpass(params: {
  category: string;
  city: string;
  state?: string;
  country: string;
  limit?: number;
}): Promise<DiscoveredBusiness[]> {
  const tagFilter = getOsmFilterForCategory(params.category);
  const limit = Math.min(20, params.limit ?? 10);

  const coords = await resolveCityCoordinates(params.city, params.state, params.country);
  const safeCity = params.city.replace(/"/g, "");
  const query = coords
    ? `
[out:json][timeout:15];
(
  node${tagFilter}["name"](around:9000,${coords.lat},${coords.lon});
  way${tagFilter}["name"](around:9000,${coords.lat},${coords.lon});
);
out center ${limit};
`.trim()
    : `
[out:json][timeout:15];
area["name"="${safeCity}"]["boundary"="administrative"]["admin_level"~"^[4-8]$"]->.searchArea;
(
  node${tagFilter}["name"](area.searchArea);
  way${tagFilter}["name"](area.searchArea);
);
out center ${limit};
`.trim();

  let json: {
    elements?: Array<{
      type: string;
      id: number;
      tags?: Record<string, string>;
    }>;
  } | null = null;
  let lastError = "No Overpass endpoint responded";

  for (const endpoint of OVERPASS_ENDPOINTS) {
    try {
      const res = await fetch(endpoint, {
        method: "POST",
        signal: AbortSignal.timeout(15000),
        headers: {
          "Content-Type": "application/x-www-form-urlencoded",
          "User-Agent": "IndependentWebDevLeadFinder/1.0",
        },
        body: `data=${encodeURIComponent(query)}`,
      });

      if (!res.ok) {
        lastError = `${endpoint} returned HTTP ${res.status}`;
        continue;
      }

      const contentType = res.headers.get("content-type") || "";
      if (!contentType.includes("json")) {
        lastError = `${endpoint} returned non-JSON (${contentType || "unknown"})`;
        continue;
      }

      json = (await res.json()) as {
        elements?: Array<{
          type: string;
          id: number;
          tags?: Record<string, string>;
        }>;
      };
      break;
    } catch (err) {
      lastError = `${endpoint}: ${err instanceof Error ? err.message : String(err)}`;
    }
  }

  if (!json) {
    await logEvent("warn", "discovery.overpass", `Overpass query failed for ${params.city}/${params.category}`, {
      error: lastError,
    });
    return [];
  }

  const results: DiscoveredBusiness[] = [];
  for (const el of json.elements ?? []) {
    const tags = el.tags ?? {};
    const name = tags.name;
    if (!name) continue;

    const osmUrl = `https://www.openstreetmap.org/${el.type}/${el.id}`;
    const website = tags.website || tags["contact:website"] || null;
    const phone = tags.phone || tags["contact:phone"] || null;
    const email = tags.email || tags["contact:email"] || null;
    const instagram = tags["contact:instagram"] || null;
    const facebook = tags["contact:facebook"] || null;

    const addrParts = [
      tags["addr:housenumber"],
      tags["addr:street"],
      tags["addr:suburb"],
      tags["addr:city"] || params.city,
      tags["addr:postcode"],
    ].filter(Boolean);

    const sources = [osmUrl];
    if (website) sources.push(website);

    results.push({
      external_place_id: `osm_${el.type}_${el.id}`,
      business_name: name,
      business_category: params.category,
      city: tags["addr:city"] || params.city,
      state: tags["addr:state"] || params.state || null,
      country: tags["addr:country"] || params.country,
      address: addrParts.length > 0 ? addrParts.join(", ") : null,
      public_phone: phone,
      public_email: email,
      candidate_website_url: website,
      instagram_url: instagram,
      facebook_url: facebook,
      google_business_url: null,
      google_rating: null,
      google_review_count: null,
      discovery_source: "osm_overpass",
      source_urls: sources,
    });
  }

  return results;
}

export async function discoverBusinesses(params: {
  category: string;
  city: string;
  state?: string;
  country: string;
  limit?: number;
}): Promise<{
  businesses: DiscoveredBusiness[];
  usedSource: string;
  warnings: string[];
}> {
  const cfg = getAppConfig();
  const warnings: string[] = [];

  if (cfg.googlePlacesApiKey) {
    try {
      const places = await discoverViaGooglePlaces(params);
      if (places.length > 0) {
        return { businesses: places, usedSource: "google_places", warnings };
      }
      warnings.push(`Google Places returned 0 results for "${params.category}" in ${params.city}; trying OpenStreetMap Overpass.`);
    } catch (err) {
      warnings.push(
        `Google Places failed (${err instanceof Error ? err.message : String(err)}); falling back to OpenStreetMap Overpass.`
      );
    }
  } else {
    warnings.push(
      "GOOGLE_PLACES_API_KEY is not configured; using free public OpenStreetMap Overpass API instead (Google Business Profile links & reviews unavailable without Places API)."
    );
  }

  const osm = await discoverViaOverpass(params);
  return { businesses: osm, usedSource: "osm_overpass", warnings };
}
