const US_STATE_ABBR = {
  Alabama: 'AL',
  Alaska: 'AK',
  Arizona: 'AZ',
  Arkansas: 'AR',
  California: 'CA',
  Colorado: 'CO',
  Connecticut: 'CT',
  Delaware: 'DE',
  'District of Columbia': 'DC',
  Florida: 'FL',
  Georgia: 'GA',
  Hawaii: 'HI',
  Idaho: 'ID',
  Illinois: 'IL',
  Indiana: 'IN',
  Iowa: 'IA',
  Kansas: 'KS',
  Kentucky: 'KY',
  Louisiana: 'LA',
  Maine: 'ME',
  Maryland: 'MD',
  Massachusetts: 'MA',
  Michigan: 'MI',
  Minnesota: 'MN',
  Mississippi: 'MS',
  Missouri: 'MO',
  Montana: 'MT',
  Nebraska: 'NE',
  Nevada: 'NV',
  'New Hampshire': 'NH',
  'New Jersey': 'NJ',
  'New Mexico': 'NM',
  'New York': 'NY',
  'North Carolina': 'NC',
  'North Dakota': 'ND',
  Ohio: 'OH',
  Oklahoma: 'OK',
  Oregon: 'OR',
  Pennsylvania: 'PA',
  'Rhode Island': 'RI',
  'South Carolina': 'SC',
  'South Dakota': 'SD',
  Tennessee: 'TN',
  Texas: 'TX',
  Utah: 'UT',
  Vermont: 'VT',
  Virginia: 'VA',
  Washington: 'WA',
  'West Virginia': 'WV',
  Wisconsin: 'WI',
  Wyoming: 'WY',
  'Puerto Rico': 'PR',
};

function stateAbbr(admin1) {
  const text = String(admin1 || '').trim();
  if (US_STATE_ABBR[text]) return US_STATE_ABBR[text];
  if (/^[A-Z]{2}$/.test(text)) return text;
  return '';
}

/**
 * Suggestion label. US places are "Town, ST". Other places keep the region and country.
 */
export function formatPlace(place) {
  const name = String(place?.name || '').trim();
  if (!name) return null;
  const us = place.country_code === 'US';
  const abbr = us ? stateAbbr(place.admin1) : '';
  let label = name;
  if (us && abbr) label = `${name}, ${abbr}`;
  else if (!us) {
    const parts = [name];
    if (place.admin1 && place.admin1 !== name) parts.push(place.admin1);
    if (place.country && place.country !== name) parts.push(place.country);
    label = parts.join(', ');
  }
  const latitude = Number(place.latitude);
  const longitude = Number(place.longitude);
  return {
    label,
    region: us ? abbr : (place.country_code || ''),
    latitude: Number.isFinite(latitude) ? latitude : null,
    longitude: Number.isFinite(longitude) ? longitude : null,
  };
}

export function formatPlaceLabel(place) {
  return formatPlace(place)?.label || '';
}

/** Saved town plus state, when the stored town does not already include it. */
export function displayLocation(settings) {
  const town = String(settings?.weatherTown || '').trim();
  const region = String(settings?.weatherRegion || '').trim();
  if (!town) return '';
  if (town.includes(',') || !region) return town;
  return `${town}, ${region}`;
}

/** Open-Meteo geocoding. No key. count defaults to 5. */
export function geocodeSearchUrl(name, count = 5) {
  const url = new URL('https://geocoding-api.open-meteo.com/v1/search');
  url.searchParams.set('name', String(name || '').trim());
  url.searchParams.set('count', String(count));
  url.searchParams.set('language', 'en');
  url.searchParams.set('format', 'json');
  return url;
}
