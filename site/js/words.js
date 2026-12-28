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
  Chandra: "Sees X-rays from exploded stars and black holes. It's one of NASA's four Great Observatories, like Hubble.",
  'XMM-Newton': "Europe's X-ray telescope. It looks at black holes, exploded stars and hot gas.",
  'GOES-19': 'Watches storms and hurricanes across the Americas.',
  'Meteosat-12': 'Watches the weather over Europe and Africa.',
  'Himawari-9': 'Watches the weather over Asia and the Pacific.',
  'Astra 2E': 'Sends television to homes in the UK and Ireland. Dishes there never have to move.',
  'TDRS-13': 'One of the satellites NASA uses to pass on data from Hubble and the space station.',
  SDO: 'Photographs the Sun around the clock.',
  'SHIJIAN-21 (SJ-21)': 'In 2022 it towed a dead Chinese navigation satellite out of the way, to a higher orbit.',
  'SHIJIAN-25 (SJ-25)': 'Built to test refuelling other satellites. In 2025, companies that track satellites saw it meet Shijian-21, and think the two docked.',
  'GALAXY 28 (G-28)': 'Built to carry television and data links for the Americas. In 2026 it was working from a new spot over the Atlantic.',
  'HELLAS-SAT 3': 'Carries television and data links for Europe, the Middle East and southern Africa. It also helps connect passenger aircraft over Europe.',
  'LUDI TANCE-4 01A': 'Uses radar to see the ground through cloud and at night.',
  'GEO-KOMPSAT-2B': 'Watches the sea and air pollution around Korea.',
  'NIMIQ 5': 'Built to send Dish Network television to homes in the United States. Telesat, a Canadian company, owns it.',
  'EUTELSAT KA-SAT 9A': 'Carries internet for homes across Europe. It was launched for Eutelsat, and Viasat bought it in 2021.',
  'APSTAR-6D': 'Carries data links across Asia and the Pacific. APT Mobile Satcom, a company in Shenzhen, runs it.',
  'APSTAR-6E': 'Carries internet and data links for Southeast Asia.',
  'GSAT-9': 'Also called the South Asia Satellite. India built it as a gift to its neighbours, for television, phone and data links.',
  'ECHOSTAR 21': 'Built to connect phones and other mobile devices across Europe.',
  'AMC-14': 'Built to send television to the United States. Its rocket left it too low in 2008, and its owner gave it up as lost. It was later nudged up to this height.',
  'EXPRESS-AT1': 'Sent television to homes in Russia until it failed in March 2026.',
  'SXM-7': 'Built to send radio to cars in the United States and Canada. It failed soon after its launch and was never used.',
  'LUCH-5X (OLYMP-K 2)': 'Has moved close to one satellite after another. Outside analysts think it listens in on them, but Russia has said little about it.',
};

// By series, the groups in satellites.csv.  Written from what operators, space agencies and armed forces
// publish, and from news reports.  A series that isn't here gets a sentence from its purpose and owner.
export const ABOUT_SERIES = {
  'ÑuSat': 'One of a group of small satellites that photograph Earth, run by Satellogic.',
  Dove: 'One of a large group of shoebox-sized satellites that photograph Earth, run by Planet.',
  LEMUR: "One of a group of small satellites built by Spire. Most collect weather, ship and aircraft data, and some carry other companies' equipment.",

  GPS: 'One of the satellites your phone listens to when it works out where you are. The US Space Force runs them, and anyone can use them for free.',
  BeiDou: "Part of BeiDou, China's version of GPS. The whole system works all over the world.",
  NavIC: "Part of NavIC, India's version of GPS. It covers India and about 1,500 km around it.",
  QZSS: 'Helps phones and cars in Japan work out where they are, alongside GPS.',

  Intelsat: 'Carries television and data links between countries. Another operator, SES, bought Intelsat in 2025.',
  Galaxy: 'Built to carry television to cable companies across North America. The group belonged to Intelsat, which SES bought in 2025.',
  SES: 'Carries television and data links for SES, a company based in Luxembourg.',
  Astra: 'Sends television to homes across Europe. SES, a company based in Luxembourg, runs it.',
  Eutelsat: "Carries television and internet links. Eutelsat's satellites serve Europe, the Middle East, Africa, Asia and the Americas.",
  Inmarsat: 'Keeps ships, aircraft and remote places connected. Another operator, Viasat, bought Inmarsat in 2023.',
  Viasat: 'Carries internet for homes and aircraft. Viasat, a US company, runs it.',
  EchoStar: "EchoStar's satellites mostly carry Dish Network television or Hughesnet internet to homes in the Americas.",
  DirecTV: 'Sends television to homes across the United States.',
  'Sirius XM': 'Sends radio to cars and homes in the United States and Canada.',
  Anik: 'Carries television, internet and data links for Canada. Telesat, a Canadian company, runs it.',
  Nimiq: 'Sends television to homes in Canada. Telesat, a Canadian company, runs it.',
  Telstar: 'Carries television and data links across several continents. Telesat, a Canadian company, runs it.',
  'Star One': 'Carries television and data links for Brazil. It was launched for a company owned by Embratel, a Brazilian phone company.',
  Amazonas: 'Carries television and data links for Latin America. Hispasat, a Spanish company, runs it.',
  Hispasat: 'Carries television and data links for Europe and the Americas. Hispasat, a Spanish company, runs it.',
  Arabsat: 'Carries television and data links across the Middle East, Africa and Europe. Arab League countries set up its operator, Arabsat, in 1976.',
  'Türksat': 'Carries television and data links for Turkey and the countries around it.',
  Express: 'Carries television and data links for Russia and its neighbours. A state company, RSCC, runs it.',
  Yamal: 'Carries television and data links for Russia and its neighbours. Gazprom, the Russian gas company, owns its operator.',
  KazSat: 'Carries television and data links for Kazakhstan.',
  GSAT: "Carries television, phone and data links, mostly for India. India's space agency, ISRO, built it.",
  ChinaSat: 'Carries television, radio and data links for China and nearby countries. A state company, China Satcom, runs the group.',
  AsiaSat: 'Carries television and data links across Asia and the Pacific. Its operator, AsiaSat, is based in Hong Kong.',
  Apstar: 'Carries television and data links across Asia and the Pacific. Its operator, APT Satellite, is based in Hong Kong.',
  JCSAT: 'Carries television and data links for Japan and the countries around it. SKY Perfect JSAT, a Japanese company, runs it.',
  BSAT: 'Sends television to homes across Japan.',
  Koreasat: 'Carries television and data links for South Korea. KT SAT, a Korean company, runs it.',
  Optus: 'Carries television and data links for Australia and New Zealand.',

  WGS: 'Carries high-speed links for the US military and its partners. The group is called Wideband Global Satcom, or WGS.',
  AEHF: "Carries the US military's best protected messages, made hard to jam. Canada, the UK, the Netherlands and Australia use it too.",
  Milstar: "Carries the US military's protected messages, made hard to jam. The newer AEHF satellites follow on from it.",
  DSCS: 'Carries data links for the US military. The newer WGS satellites follow on from it.',
  MUOS: 'Works like a mobile phone network for US forces, on land, at sea and in the air.',
  'UHF Follow-On': 'Connects US ships, aircraft and troops on the move. The newer MUOS satellites follow on from it.',
  Skynet: "Carries secure links for the UK's armed forces.",
  SBIRS: 'Spots missile launches by their heat, for the US military.',
  GSSAP: 'Moves around near the busy ring where most television satellites are, keeping track of what else is there.',
  TJS: 'China says it tests communications technology. Outside analysts think most of the group listens to radio signals or watches for missile launches.',

  TDRS: 'Built to pass on data to NASA from spacecraft such as Hubble and the space station.',
  Tianlian: "Passes on data between the ground and Chinese spacecraft, such as China's space station.",
  Luch: 'Passes on data between the ground and Russian spacecraft, such as the Russian part of the space station.',

  GOES: 'Built to watch storms and hurricanes across the Americas.',
  'EWS-G': 'Once one of the GOES weather satellites that watch the Americas. The US Space Force uses the EWS-G group to watch the Indian Ocean.',
  Meteosat: "Watches the weather for Europe's weather satellite agency, EUMETSAT. The group covers Europe, Africa and the Indian Ocean.",
  Himawari: 'Built to watch the weather over Asia and the Pacific.',
  Fengyun: 'Watches the weather over China and the rest of Asia.',
  'Elektro-L': 'Watches the weather for Russia, one whole side of the Earth at a time.',
  'INSAT-3D': 'Watches the weather over India and the Indian Ocean.',

  Shijian: 'China uses the Shijian satellites to try out new technology.',
  'Mission Extension Vehicle': 'Built to dock with satellites that are low on fuel and do their steering for them, so they can keep working.',
};

// The same, for the military ones of a series that has both.
export const ABOUT_MILITARY = {
  ChinaSat: 'China calls it a communications satellite. Outside analysts believe the Chinese military uses it.',
  GSAT: "Carries links for India's armed forces.",
  Koreasat: "Carries links for South Korea's armed forces.",
  Optus: "Carries links for Australia's armed forces.",
};

// How a sentence about one starts, by its purpose.
export const A_SATELLITE = {
  'Commercial communications': 'A commercial communications satellite', 'Civil communications': 'A civil communications satellite',
  'Military communications': 'A military communications satellite',
  'Civil and commercial communications': 'A civil and commercial communications satellite',
  'Civil and military communications': 'A civil and military communications satellite',
  'Relay for other spacecraft': 'A data relay satellite for other spacecraft', Weather: 'A weather satellite',
  'Missile early warning test': 'A test satellite for spotting missile launches', 'Earth imaging': 'A satellite that photographs Earth',
  'Technology tests': 'A satellite for testing new technology',
};
