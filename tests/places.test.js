import assert from 'node:assert/strict';
import test from 'node:test';
import { displayLocation, formatPlace, geocodeSearchUrl } from '../js/places.js';

test('US places are Town, State and other places keep the country', () => {
  const springfield = formatPlace({
    name: 'Springfield',
    admin1: 'Illinois',
    country: 'United States',
    country_code: 'US',
    latitude: 39.7817,
    longitude: -89.6501,
  });
  assert.equal(springfield.label, 'Springfield, IL');
  assert.equal(springfield.region, 'IL');
  assert.equal(springfield.latitude, 39.7817);
  assert.equal(springfield.longitude, -89.6501);

  const paris = formatPlace({
    name: 'Paris',
    admin1: 'Île-de-France',
    country: 'France',
    country_code: 'FR',
    latitude: 48.85341,
    longitude: 2.3488,
  });
  assert.equal(paris.label, 'Paris, Île-de-France, France');
  assert.equal(paris.region, 'FR');
  assert.equal(formatPlace({ name: '' }), null);
});

test('a saved town and state display as one location', () => {
  assert.equal(displayLocation({ weatherTown: 'Springfield', weatherRegion: 'IL' }), 'Springfield, IL');
  assert.equal(displayLocation({ weatherTown: 'Springfield, IL', weatherRegion: 'IL' }), 'Springfield, IL');
  assert.equal(displayLocation({ weatherTown: 'Paris, Île-de-France, France', weatherRegion: 'FR' }), 'Paris, Île-de-France, France');
  assert.equal(displayLocation({ weatherTown: '', weatherRegion: '' }), '');
});

test('geocoding URL is the keyless Open-Meteo search', () => {
  const url = geocodeSearchUrl('Springfield');
  assert.equal(url.origin + url.pathname, 'https://geocoding-api.open-meteo.com/v1/search');
  assert.equal(url.searchParams.get('name'), 'Springfield');
  assert.equal(url.searchParams.get('count'), '5');
  assert.equal(url.searchParams.get('language'), 'en');
});
