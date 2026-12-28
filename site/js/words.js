// What the page knows by heart: names for the catalogue's codes, and a line about some satellites.

// Owners, by Space-Track's code.
export const OWNERS = {
  US: 'United States', ISS: 'International partnership', ARGN: 'Argentina', PRC: 'China', ESA: 'European Space Agency',
  EUME: 'EUMETSAT, Europe', LUXE: 'Luxembourg', GER: 'Germany', SES: 'SES, Luxembourg', ITSO: 'Intelsat', CIS: 'Russia',
  IND: 'India', EUTE: 'Eutelsat', JPN: 'Japan', IM: 'Inmarsat', CA: 'Canada', SPN: 'Spain', AB: 'Arabsat',
  UK: 'United Kingdom', SKOR: 'South Korea', AUS: 'Australia', INDO: 'Indonesia', AC: 'AsiaSat',
  UAE: 'United Arab Emirates', BRAZ: 'Brazil', TURK: 'Turkey', ABS: 'ABS', ISRA: 'Israel', MEX: 'Mexico',
  THAI: 'Thailand', NOR: 'Norway', MALA: 'Malaysia', EGYP: 'Egypt', GREC: 'Greece', VTNM: 'Vietnam', KAZ: 'Kazakhstan',
  AZER: 'Azerbaijan', FR: 'France', RASC: 'RascomStar-QAF', STCT: 'Singapore and Taiwan', NIG: 'Nigeria', BOL: 'Bolivia',
  FRIT: 'France and Italy', TMMC: 'Turkmenistan and Monaco', LAOS: 'Laos', BELA: 'Belarus', BGR: 'Bulgaria',
  ALG: 'Algeria', BGD: 'Bangladesh', AGO: 'Angola', SWED: 'Sweden', PAKI: 'Pakistan', IRAN: 'Iran', QAT: 'Qatar',
  TWN: 'Taiwan',
};

// Launch sites, by Space-Track's code.
export const SITES = {
  AFETR: 'Cape Canaveral, Florida', AFWTR: 'Vandenberg, California', TTMTR: 'Baikonur, Kazakhstan', WSC: 'Wenchang, China',
  XSC: 'Xichang, China', FRGUI: 'Kourou, French Guiana', PKMTR: 'Plesetsk, Russia', RLLC: 'Mahia, New Zealand',
  SRI: 'Sriharikota, India', OREN: 'Dombarovsky, Russia', SEAL: 'the Sea Launch platform', TNSTA: 'Tanegashima, Japan',
};

const WEATHER_READINGS = 'Gathers the global readings behind weather forecasts.';
const LANDSAT = "Photographs Earth's land, continuing a record that began in 1972.";
const SENTINEL_2 = 'Photographs land and coasts to follow crops, forests and floods.';

export const ABOUT = {
  Hubble: 'A telescope that has photographed the universe since 1990. It has no engine, so only a visiting spacecraft can lift it.',
  ISS: 'A laboratory about the size of a football pitch, lived in without a break since November 2000.',
  Tiangong: "China's space station, usually home to three astronauts.",
  Fermi: 'A telescope that watches for gamma rays, the most energetic light there is.',
  Terra: "NASA's first big Earth-watching satellite, tracking land, oceans, clouds and heat.",
  Aqua: "Follows Earth's water: rain, clouds, ice and oceans.",
  Aura: 'Measures the ozone layer and air pollution.',
  'Landsat 8': LANDSAT, 'Landsat 9': LANDSAT,
  'Sentinel-2A': SENTINEL_2, 'Sentinel-2B': SENTINEL_2, 'Sentinel-2C': SENTINEL_2,
  'Sentinel-1A': 'Uses radar to see the ground through cloud and at night.',
  'Sentinel-3A': 'Measures sea height, temperature and colour.',
  'Sentinel-6A': 'Measures sea level across the world.',
  Envisat: 'One of the largest Earth-watching satellites ever built. Contact was lost in 2012, and it is still up there.',
  'ICESat-2': 'Measures the height of ice sheets with a laser.',
  'CryoSat-2': 'Measures how thick polar ice is.',
  SWOT: 'Maps the height of oceans, lakes and rivers.',
  'NOAA-20': WEATHER_READINGS, 'NOAA-21': WEATHER_READINGS, 'MetOp-B': WEATHER_READINGS,
  'James Webb': 'The largest telescope ever sent to space. It looks for the faint heat of the first galaxies, so it has to stay cold and far from the Earth.',
  Chandra: 'Sees X-rays from exploded stars and black holes. Its long oval path keeps it clear of the Earth for most of each lap.',
  'XMM-Newton': "Europe's X-ray telescope. Its long oval path keeps it clear of the Earth for most of each lap.",
  'GOES-19': 'Watches storms and hurricanes across the Americas, always from the same spot.',
  'Meteosat-12': 'Watches the weather over Europe and Africa, always from the same spot.',
  'Himawari-9': 'Watches the weather over Asia and the Pacific, always from the same spot.',
  'Astra 2E': 'Sends television to homes in the UK and Ireland. Dishes there never have to move, because it never leaves its spot.',
  'TDRS-13': 'One of the satellites NASA uses to pass on data from Hubble and the space station.',
  SDO: 'Photographs the Sun around the clock.',
};

export const ABOUT_FAMILY = {
  'ÑuSat': 'One of a group of small satellites that photograph Earth, run by Satellogic.',
  Dove: 'One of a large group of shoebox-sized satellites that photograph Earth, run by Planet.',
  LEMUR: 'One of a group of small satellites that collect weather, ship and aircraft data, run by Spire.',
  GPS: 'One of the satellites your phone listens to when it works out where you are.',
};
