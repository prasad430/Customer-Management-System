// SAMPLE DATA.
//
// Everything in this file is illustrative content for the public website's visual listings: it is NOT
// read from the backend and nothing here is a real price, availability or booking. Real data comes from
// the API (menus, published content and listings from Content Management); where it exists it is
// shown instead of, or next to, these samples (see SampleNote.jsx for the notice shown to visitors).
// Prices are placeholders: the final price is always confirmed in the quote.

export const SAMPLE_NOTICE = 'Sample listings: names, photos and prices on this page are illustrative placeholders. The final price is confirmed in your quote.'

// ------------------------------------------------------------------ destinations

export const DESTINATIONS = [
  {
    slug: 'shimla', name: 'Shimla', tagline: "Nature's Paradise", state: 'Himachal Pradesh', scene: 'shimla', tone: 'mist',
    accent: '#7fb7d9', bestTime: 'March to June, and December to January for snow', altitude: '2,200 m',
    summary: 'A Himalayan hill station of colonial-era buildings, pine forests and long mountain views.',
    intro: [
      'Shimla, the capital of Himachal Pradesh, is a hill station in the Himalayan foothills, known for its colonial-era buildings, its pine and deodar forests and its mountain views.',
      'It is a place for slow walks along the Ridge, tea with a view, and day trips to apple orchards and meadows. Our homestays sit away from the busiest streets, so mornings start quiet.',
    ],
    attractions: [
      ['The Ridge and Mall Road', 'The open heart of the town: walks, cafes and views of the snow peaks on clear days.'],
      ['Christ Church', 'A landmark of the Ridge, one of the oldest churches in north India.'],
      ['Jakhu Temple', 'A hilltop temple among deodars, reached by a steady climb or a short drive.'],
      ['Kufri', 'A short drive out for meadows, pony rides and, in winter, snow.'],
      ['Mashobra', 'Quiet forest walks and apple orchards away from the crowds.'],
    ],
    experiences: [
      ['Heritage walk', 'A guided walk through the old town and its colonial lanes.'],
      ['Snow day trip', 'Winter transfers to the snow line with a driver who knows the roads.'],
      ['Orchard morning', 'Breakfast among apple trees in season.'],
    ],
    stays: [
      { name: 'Pine View Homestay', type: 'Homestay', sleeps: 4, from: 3200, features: ['Valley view', 'Home-cooked breakfast', 'Heater'] },
      { name: 'Ridge Heritage Villa', type: 'Villa', sleeps: 8, from: 8500, features: ['Fireplace', 'Garden', 'Private parking'] },
      { name: 'Deodar Cottage', type: 'Cottage', sleeps: 2, from: 2600, features: ['Balcony', 'Mountain view', 'Quiet lane'] },
    ],
    gallery: [['Morning mist', 'mist'], ['The Ridge at noon', 'day'], ['Evening lights', 'dusk'], ['Winter night', 'night'], ['Golden hour', 'gold'], ['Clear sky', 'day']],
    cars: [['Self Drive', 'self-drive'], ['With Driver', 'with-driver']],
    carNote: 'Hill roads are best with a driver who knows them; a self-drive SUV suits confident drivers.',
    tours: ['shimla-tour', 'manali-tour'],
  },
  {
    slug: 'delhi', name: 'Delhi', tagline: 'Heritage & Culture', state: 'National Capital Territory', scene: 'delhi', tone: 'dusk',
    accent: '#d9803a', bestTime: 'October to March', altitude: '216 m',
    summary: "India's capital: centuries of monuments beside a busy, modern city.",
    intro: [
      "Delhi, India's capital, combines historic monuments with a busy modern city and is the main arrival point for travel across north India.",
      'Stay with us when you land late, start a trip early or want a calm base between the Mughal and colonial sights. Airport transfers can be arranged with your booking.',
    ],
    attractions: [
      ['India Gate', 'The war memorial on Rajpath, best in the evening when the lawns fill up.'],
      ['Red Fort', 'The Mughal fortress of Old Delhi, with the sound-and-light show in the evening.'],
      ["Humayun's Tomb", 'A garden tomb that came before the Taj Mahal, with calm lawns.'],
      ['Qutub Minar', 'A towering 13th-century minaret in a historic complex.'],
      ['Lotus Temple', 'A lotus-shaped house of worship, open to visitors of every faith.'],
    ],
    experiences: [
      ['Old Delhi food walk', 'Lanes, parathas and sweets, with someone who knows the shops.'],
      ['Monuments by car', 'A full day with a driver across the major sights.'],
      ['Airport pick-up', 'A driver at arrivals and a quiet room waiting.'],
    ],
    stays: [
      { name: 'Garden Court Homestay', type: 'Homestay', sleeps: 4, from: 3800, features: ['Near the metro', 'Breakfast', 'Air conditioning'] },
      { name: 'Lutyens Heritage Suite', type: 'Suite', sleeps: 3, from: 6800, features: ['Tree-lined street', 'Work desk', 'Airport transfer'] },
      { name: 'South Delhi Villa', type: 'Villa', sleeps: 8, from: 9200, features: ['Private terrace', 'Kitchen', 'Parking'] },
    ],
    gallery: [['Monument at dusk', 'dusk'], ['Morning light', 'day'], ['Golden hour', 'gold'], ['City after dark', 'night'], ['Hazy afternoon', 'mist'], ['Clear sky', 'day']],
    cars: [['Car Rental', 'car-rental'], ['With Driver', 'with-driver'], ['Luxury Cars', 'luxury-cars']],
    carNote: 'City traffic is easier with a driver; airport transfers are one of our most requested services.',
    tours: ['delhi-heritage'],
  },
  {
    slug: 'hyderabad', name: 'Hyderabad', tagline: 'City of Pearls', state: 'Telangana', scene: 'hyderabad', tone: 'gold',
    accent: '#c58b3c', bestTime: 'October to February', altitude: '505 m',
    summary: 'The city of the Charminar, pearls and biryani, with forts, lakes and a modern skyline.',
    intro: [
      'Hyderabad, the capital of Telangana, is known for the Charminar, its pearls and its biryani.',
      'The old city rewards slow walking at dusk; the new city is a short drive away. We can plan food, fort and lakeside days around your dates.',
    ],
    attractions: [
      ['Charminar', 'The 16th-century monument at the heart of the old city, surrounded by bazaars.'],
      ['Golconda Fort', 'A hilltop fort with remarkable acoustics and a sunset sound-and-light show.'],
      ['Hussain Sagar', 'A large lake with a lakeside promenade and the Buddha statue.'],
      ['Chowmahalla Palace', 'The restored palace of the Nizams, with courtyards and a car collection.'],
      ['Ramoji Film City', 'A full day out at one of the largest film studio complexes.'],
    ],
    experiences: [
      ['Biryani trail', 'Old-city kitchens and tea at an Irani cafe.'],
      ['Pearl and bangle bazaar', 'A guided walk around Laad Bazaar.'],
      ['Fort at sunset', 'Golconda in the evening light, with a driver waiting.'],
    ],
    stays: [
      { name: 'Banjara Hills Homestay', type: 'Homestay', sleeps: 4, from: 3400, features: ['Quiet street', 'Breakfast', 'Air conditioning'] },
      { name: 'Nizam Quarter Suite', type: 'Suite', sleeps: 3, from: 5600, features: ['Old-city access', 'Terrace', 'Late check-in'] },
      { name: 'Lakeview Villa', type: 'Villa', sleeps: 8, from: 8800, features: ['Lake view', 'Private kitchen', 'Parking'] },
    ],
    gallery: [['Charminar glow', 'gold'], ['Old city at dusk', 'dusk'], ['Morning haze', 'mist'], ['Night market', 'night'], ['Clear noon', 'day'], ['Late afternoon', 'gold']],
    cars: [['Car Rental', 'car-rental'], ['With Driver', 'with-driver']],
    carNote: 'A car with a driver is the easiest way to link the old city, Golconda and the lakes in one day.',
    tours: ['hyderabad-heritage'],
  },
  {
    slug: 'dehradun', name: 'Dehradun', tagline: 'Valley of Peace', state: 'Uttarakhand', scene: 'dehradun', tone: 'day',
    accent: '#5aa05a', bestTime: 'September to November, and February to April', altitude: '435 m',
    summary: 'The green Doon Valley at the foothills of the Himalayas, gateway to Mussoorie and Rishikesh.',
    intro: [
      'Dehradun, the capital of Uttarakhand, sits in the Doon Valley at the foothills of the Himalayas and is the usual gateway to Mussoorie and Rishikesh.',
      'Mornings are green and cool, the hills are close and the town is easy to cross. It suits families, long weekends and the first night of a mountain trip.',
    ],
    attractions: [
      ["Robber's Cave", 'A river that runs through a narrow cave gorge; best in the dry season.'],
      ['Sahastradhara', 'Sulphur springs and a cascading waterfall in the hills outside town.'],
      ['Forest Research Institute', 'A colonial-era campus with museums and wide lawns.'],
      ['Mindrolling Monastery', 'A large Tibetan Buddhist monastery with a tall stupa.'],
      ['Mussoorie', 'The hill station above Dehradun, an easy day trip by road.'],
    ],
    experiences: [
      ['Doon valley drive', 'A scenic loop through tea estates and foothills.'],
      ['Rishikesh day trip', 'Ganga aarti and riverside cafes, with a driver.'],
      ['Mussoorie by road', 'Winding hill roads, Kempty Falls and Mall Road.'],
    ],
    stays: [
      { name: 'Doon Valley Homestay', type: 'Homestay', sleeps: 4, from: 2900, features: ['Garden', 'Home-cooked meals', 'Hill view'] },
      { name: 'Rajpur Road Suite', type: 'Suite', sleeps: 3, from: 4200, features: ['Central', 'Breakfast', 'Work desk'] },
      { name: 'Foothills Villa', type: 'Villa', sleeps: 8, from: 7800, features: ['Lawn', 'Private parking', 'Kitchen'] },
    ],
    gallery: [['Valley morning', 'day'], ['Hills in mist', 'mist'], ['Sunset ridge', 'dusk'], ['Starry night', 'night'], ['Golden fields', 'gold'], ['Clear afternoon', 'day']],
    cars: [['Self Drive', 'self-drive'], ['Car Rental', 'car-rental'], ['With Driver', 'with-driver']],
    carNote: 'Dehradun is a good place to start a self-drive trip into the hills.',
    tours: ['dehradun-mussoorie'],
  },
  {
    slug: 'chandigarh', name: 'Chandigarh', tagline: 'The City Beautiful', state: 'Punjab and Haryana', scene: 'chandigarh', tone: 'day',
    accent: '#4a8fb0', bestTime: 'October to March', altitude: '321 m',
    summary: 'A planned city of wide green sectors and the architecture of Le Corbusier.',
    intro: [
      'Chandigarh, a planned city and the shared capital of Punjab and Haryana, is known for its wide green sectors and the architecture of Le Corbusier.',
      'It is a calm, well-organised base for the road north to Shimla and Manali, and a pleasant stop in its own right.',
    ],
    attractions: [
      ['Rock Garden', "A sculpture garden made from industrial and household waste."],
      ['Sukhna Lake', 'A man-made lake with a promenade, best at sunrise and sunset.'],
      ['Capitol Complex', "Le Corbusier's government buildings, including the Open Hand monument."],
      ['Rose Garden', 'A large garden with a very wide range of roses; best in February and March.'],
      ['Sector 17 Plaza', 'The central pedestrian plaza of the city, for shopping and cafes.'],
    ],
    experiences: [
      ['Architecture tour', 'Le Corbusier, the Capitol Complex and the museums.'],
      ['Lake morning', 'Sunrise at Sukhna Lake followed by breakfast.'],
      ['Road to the hills', 'A car and driver for the drive on to Shimla or Manali.'],
    ],
    stays: [
      { name: 'Sector 9 Homestay', type: 'Homestay', sleeps: 4, from: 3000, features: ['Leafy sector', 'Breakfast', 'Air conditioning'] },
      { name: 'Lakeside Suite', type: 'Suite', sleeps: 3, from: 4800, features: ['Near the lake', 'Balcony', 'Parking'] },
      { name: 'Green Belt Villa', type: 'Villa', sleeps: 8, from: 8200, features: ['Lawn', 'Kitchen', 'Parking'] },
    ],
    gallery: [['Wide avenues', 'day'], ['Lake at dusk', 'dusk'], ['Morning light', 'mist'], ['City evening', 'night'], ['Golden hour', 'gold'], ['Clear noon', 'day']],
    cars: [['Car Rental', 'car-rental'], ['Self Drive', 'self-drive']],
    carNote: 'Collect a car here for the drive up to the hills.',
    tours: ['shimla-tour'],
  },
]
export const destinationBySlug = (slug) => DESTINATIONS.find((d) => d.slug === String(slug).toLowerCase()) ?? null

// ------------------------------------------------------------------ cars

export const CAR_CATEGORIES = [
  {
    slug: 'car-rental', name: 'Car Rental', short: 'Rent a car', scene: 'road', tone: 'day', mode: 'rental',
    tagline: 'Drive Your Journey in Comfort',
    summary: 'Hatchbacks, sedans and SUVs for a day, a week or a one-way transfer.',
    intro: 'Choose a car for the airport, a day in the city or a longer trip. Tell us your route and dates and we reply with the options and the price.',
  },
  {
    slug: 'self-drive', name: 'Self Drive Cars', short: 'Drive it yourself', scene: 'selfdrive', tone: 'gold', mode: 'self',
    tagline: 'Your Road, Your Pace',
    summary: 'Pick up a well-kept car, set your own route and bring it back when you are done.',
    intro: 'Pick a pickup point and your dates, choose a car and send a booking request. A valid driving licence is needed at pickup; we confirm the details with you.',
  },
  {
    slug: 'with-driver', name: 'With Driver', short: 'Chauffeur service', scene: 'chauffeur', tone: 'dusk', mode: 'driver',
    tagline: 'Sit Back. We Drive.',
    summary: 'Professional, courteous drivers who know the roads, in clean, comfortable cars.',
    intro: 'For airport transfers, hill roads, city days and family trips. Your driver handles the road, the parking and the route.',
  },
  {
    slug: 'luxury-cars', name: 'Luxury Cars', short: 'Premium collection', scene: 'luxury', tone: 'night', mode: 'luxury',
    tagline: 'Arrive in Style',
    summary: 'Premium saloons and SUVs for weddings, business and special occasions.',
    intro: 'A small collection of premium cars, with or without a chauffeur. Tell us the occasion and we will suggest the right car.',
  },
]
export const carCategoryBySlug = (slug) => CAR_CATEGORIES.find((c) => c.slug === String(slug).toLowerCase()) ?? null

// legacy menu addresses of the car services
export const CAR_ALIASES = { 'self-drive-cars': 'self-drive', 'selfdrive': 'self-drive', 'luxury': 'luxury-cars', 'chauffeur': 'with-driver' }

// kind: hatchback | sedan | suv | muv | luxury. modes: which of the four pages shows it.
export const VEHICLES = [
  { id: 'swift', name: 'Maruti Swift', kind: 'hatchback', label: 'Hatchback', seats: 5, bags: 2, fuel: 'Petrol', gear: 'Manual', perDay: 1500, color: '#c0392b', modes: ['rental', 'self'] },
  { id: 'i20', name: 'Hyundai i20', kind: 'hatchback', label: 'Hatchback', seats: 5, bags: 2, fuel: 'Petrol', gear: 'Manual', perDay: 1700, color: '#cfd6de', modes: ['rental', 'self'] },
  { id: 'dzire', name: 'Maruti Dzire', kind: 'sedan', label: 'Sedan', seats: 5, bags: 3, fuel: 'Petrol / CNG', gear: 'Manual', perDay: 2000, color: '#e9edf1', modes: ['rental', 'self', 'driver'] },
  { id: 'city', name: 'Honda City', kind: 'sedan', label: 'Sedan', seats: 5, bags: 3, fuel: 'Petrol', gear: 'Automatic', perDay: 2500, color: '#2c3e50', modes: ['rental', 'self', 'driver'] },
  { id: 'creta', name: 'Hyundai Creta', kind: 'suv', label: 'SUV', seats: 5, bags: 3, fuel: 'Diesel', gear: 'Automatic', perDay: 3200, color: '#1b2a41', modes: ['rental', 'self', 'driver'] },
  { id: 'thar', name: 'Mahindra Thar', kind: 'suv', label: 'SUV', seats: 4, bags: 2, fuel: 'Diesel', gear: 'Manual', perDay: 3800, color: '#7a5c3a', modes: ['self'] },
  { id: 'innova', name: 'Toyota Innova Crysta', kind: 'muv', label: 'SUV / MUV', seats: 7, bags: 4, fuel: 'Diesel', gear: 'Manual', perDay: 5800, color: '#dfe3e8', modes: ['rental', 'driver'] },
  { id: 'fortuner', name: 'Toyota Fortuner', kind: 'suv', label: 'SUV', seats: 7, bags: 4, fuel: 'Diesel', gear: 'Automatic', perDay: 7500, color: '#0d1b2a', modes: ['rental', 'driver', 'luxury'] },
  { id: 'eclass', name: 'Mercedes-Benz E-Class', kind: 'luxury', label: 'Luxury saloon', seats: 5, bags: 3, fuel: 'Petrol / Diesel', gear: 'Automatic', perDay: 14000, color: '#0a0f1a', modes: ['luxury'], spec: ['Leather interior', 'Rear-seat comfort', 'Climate control', 'Chauffeur optional'] },
  { id: 'bmw5', name: 'BMW 5 Series', kind: 'luxury', label: 'Luxury saloon', seats: 5, bags: 3, fuel: 'Petrol / Diesel', gear: 'Automatic', perDay: 13000, color: '#16202e', modes: ['luxury'], spec: ['Sport-luxury drive', 'Panoramic roof (selected models)', 'Climate control', 'Chauffeur optional'] },
  { id: 'audi-a6', name: 'Audi A6', kind: 'luxury', label: 'Luxury saloon', seats: 5, bags: 3, fuel: 'Petrol', gear: 'Automatic', perDay: 12500, color: '#8e98a4', modes: ['luxury'], spec: ['Quiet cabin', 'Leather interior', 'Climate control', 'Chauffeur optional'] },
  { id: 'vclass', name: 'Mercedes-Benz V-Class', kind: 'luxury', label: 'Luxury van', seats: 7, bags: 5, fuel: 'Diesel', gear: 'Automatic', perDay: 16000, color: '#1c2430', modes: ['luxury'], spec: ['Lounge-style seating', 'Space for the whole party', 'Climate control', 'Chauffeur included'] },
]
export const vehiclesFor = (mode) => VEHICLES.filter((v) => v.modes.includes(mode))
export const money = (n) => `\u20B9${Number(n).toLocaleString('en-IN')}`

export const DRIVER_FEATURES = [
  ['Experienced drivers', 'Drivers who know city traffic and mountain roads.'],
  ['Clean, serviced cars', 'Cars cleaned and checked before every trip.'],
  ['On-time pickups', 'We agree a time and place, and plan for the road.'],
  ['Fixed route, clear price', 'Tell us the route; the price is confirmed before you travel.'],
]
export const SELF_DRIVE_STEPS = [
  ['Choose a car', 'Pick a category and a car that fits your group.'],
  ['Send your dates', 'Give us your pickup point, pickup and return dates.'],
  ['We confirm', 'We reply with availability, the price and what to bring.'],
  ['Pick up and go', 'Show your licence at pickup, then drive at your pace.'],
]

// ------------------------------------------------------------------ tours

export const TOUR_CATEGORIES = ['All', 'Hills', 'Heritage', 'Beach & backwaters']

export const TOURS = [
  {
    slug: 'shimla-tour', title: 'Shimla Tour', destination: 'Shimla', days: 3, nights: 2, category: 'Hills', scene: 'shimla', tone: 'mist', from: 12500,
    summary: 'Pine forests, the Ridge and a day at Kufri.',
    highlights: ['The Ridge and Mall Road', 'Kufri meadows', 'Christ Church', 'Jakhu Temple'],
    itinerary: [['Arrive in Shimla', 'Check in, an easy evening walk on the Ridge and Mall Road.'], ['Kufri and Mashobra', 'A day among meadows and orchards, with time for tea.'], ['Old town and departure', 'Christ Church and a last walk before you leave.']],
    includes: ['2 nights at a homestay', 'Breakfast', 'Sightseeing by car', 'Driver and fuel'],
  },
  {
    slug: 'manali-tour', title: 'Manali Tour', destination: 'Manali', days: 4, nights: 3, category: 'Hills', scene: 'manali', tone: 'day', from: 16500,
    summary: 'Snow valleys, the Beas river and mountain cafes.',
    highlights: ['Solang Valley', 'Hadimba Temple', 'Old Manali', 'Beas riverside'],
    itinerary: [['Arrive in Manali', 'Settle in, then a walk through Old Manali.'], ['Solang Valley', 'Mountain views and, in season, snow activities.'], ['Temples and river', 'Hadimba Temple and the Beas riverside.'], ['Departure', 'Breakfast and the drive out.']],
    includes: ['3 nights at a homestay', 'Breakfast', 'Sightseeing by car', 'Driver and fuel'],
  },
  {
    slug: 'goa-tour', title: 'Goa Tour', destination: 'Goa', days: 5, nights: 4, category: 'Beach & backwaters', scene: 'beach', tone: 'gold', from: 21000,
    summary: 'Beaches, old churches and slow seaside evenings.',
    highlights: ['North and South Goa beaches', 'Old Goa churches', 'Fort Aguada', 'Seaside sunsets'],
    itinerary: [['Arrive in Goa', 'Check in and an easy first evening.'], ['North Goa', 'Beaches and Fort Aguada.'], ['Old Goa', 'The churches and the old Portuguese quarter.'], ['South Goa', 'Quieter beaches and a long lunch.'], ['Departure', 'Breakfast and transfer.']],
    includes: ['4 nights at a villa or homestay', 'Breakfast', 'Sightseeing by car', 'Airport transfer'],
  },
  {
    slug: 'kerala-tour', title: 'Kerala Tour', destination: 'Kerala', days: 6, nights: 5, category: 'Beach & backwaters', scene: 'backwater', tone: 'dusk', from: 27000,
    summary: 'Backwaters, tea hills and spice gardens.',
    highlights: ['Alleppey backwaters', 'Munnar tea hills', 'Spice gardens', 'Kochi old town'],
    itinerary: [['Arrive in Kochi', 'The old town and the waterfront at dusk.'], ['Munnar', 'Tea hills and cool mountain air.'], ['Munnar', 'Waterfalls, viewpoints and a tea estate.'], ['Thekkady', 'Spice gardens and the forest edge.'], ['Alleppey', 'A day on the backwaters.'], ['Departure', 'Breakfast and transfer.']],
    includes: ['5 nights at homestays', 'Breakfast', 'Sightseeing by car', 'Houseboat afternoon'],
  },
  {
    slug: 'delhi-heritage', title: 'Delhi Heritage Tour', destination: 'Delhi', days: 3, nights: 2, category: 'Heritage', scene: 'delhi', tone: 'dusk', from: 11000,
    summary: 'Mughal tombs, forts and the lanes of Old Delhi.',
    highlights: ['Red Fort', "Humayun's Tomb", 'India Gate', 'Old Delhi lanes'],
    itinerary: [['Arrive in Delhi', 'Check in and an evening at India Gate.'], ['Old and new Delhi', 'Red Fort, the lanes of Old Delhi and Humayun\u2019s Tomb.'], ['Qutub Minar and departure', 'A last monument before you go.']],
    includes: ['2 nights at a homestay', 'Breakfast', 'Sightseeing by car', 'Airport transfer'],
  },
  {
    slug: 'hyderabad-heritage', title: 'Hyderabad Heritage Tour', destination: 'Hyderabad', days: 3, nights: 2, category: 'Heritage', scene: 'hyderabad', tone: 'gold', from: 10500,
    summary: 'The Charminar, Golconda and the best of the old city.',
    highlights: ['Charminar and Laad Bazaar', 'Golconda Fort', 'Chowmahalla Palace', 'Hussain Sagar'],
    itinerary: [['Arrive in Hyderabad', 'Check in and a walk to the lake.'], ['Old city', 'Charminar, the bazaars and Chowmahalla Palace.'], ['Golconda and departure', 'The fort in the morning, then your transfer.']],
    includes: ['2 nights at a homestay', 'Breakfast', 'Sightseeing by car', 'A biryani lunch'],
  },
  {
    slug: 'dehradun-mussoorie', title: 'Dehradun and Mussoorie', destination: 'Dehradun', days: 3, nights: 2, category: 'Hills', scene: 'dehradun', tone: 'day', from: 11500,
    summary: 'The Doon Valley, waterfalls and the hills of Mussoorie.',
    highlights: ['Sahastradhara', "Robber's Cave", 'Mussoorie Mall Road', 'Kempty Falls'],
    itinerary: [['Arrive in Dehradun', 'Check in; an evening drive in the valley.'], ['Mussoorie', 'Mall Road and Kempty Falls.'], ['Sahastradhara and departure', 'Springs and waterfall on the way out.']],
    includes: ['2 nights at a homestay', 'Breakfast', 'Sightseeing by car', 'Driver and fuel'],
  },
  {
    slug: 'custom-tour', title: 'Customised Tour', destination: 'Anywhere we serve', days: 0, nights: 0, category: 'Heritage', scene: 'tour', tone: 'gold', from: 0, custom: true,
    summary: 'Tell us where, when and with whom, and we build the trip around you.',
    highlights: ['Your route', 'Your dates', 'Your pace', 'One price'],
    itinerary: [['Tell us your plan', 'Send destinations, dates and group size.'], ['We design it', 'We suggest stays, cars and a day-by-day plan.'], ['You approve the price', 'The final price is confirmed in your quote.']],
    includes: ['Stays chosen for you', 'Car and driver as needed', 'Local suggestions', 'One clear quote'],
  },
]
export const tourBySlug = (slug) => TOURS.find((t) => t.slug === String(slug).toLowerCase()) ?? null
export const TOUR_EXPERIENCES = [
  ['Mountain mornings', 'Early starts, hot tea and the first light on the peaks.', 'mist'],
  ['Heritage walks', 'Forts, tombs and old bazaars with someone who knows them.', 'dusk'],
  ['Slow seaside days', 'Beaches and backwaters at an unhurried pace.', 'gold'],
]

// ------------------------------------------------------------------ services

export const SERVICE_LIST = [
  {
    slug: 'homestay-villa', title: 'Homestay & Villa Accommodation', short: 'Homestay & Villa Accommodation', scene: 'villa', tone: 'day', icon: 'bed',
    summary: 'Comfortable rooms and whole villas, chosen for quiet streets and good views.',
    body: ['Stay in a family homestay or take a whole villa for your group. Each place is picked for its location, its comfort and the way it is looked after.', 'Tell us your destination, dates and group size and we suggest the right stay.'],
    features: ['Rooms and whole villas', 'Home-cooked breakfast on request', 'Quiet, well-placed locations', 'Help with late check-ins'],
    cta: ['Book a stay', '/book-now'], more: [['Browse destinations', '/locations']],
  },
  {
    slug: 'car-rental', title: 'Car Rental', short: 'Car Rental', scene: 'road', tone: 'day', icon: 'car',
    summary: 'Hatchbacks, sedans and SUVs for a day, a week or a one-way trip.',
    body: ['A car for the airport, a day in the city or a long road trip, rented by the day.', 'Send your route and dates; we reply with options and a price.'],
    features: ['Hatchbacks, sedans and SUVs', 'Daily and multi-day rental', 'One-way trips on request', 'Clean, serviced cars'],
    cta: ['See rental cars', '/cars/car-rental'], more: [['Request a car quote', '/request-a-quote?service=car']],
  },
  {
    slug: 'self-drive-cars', title: 'Self Drive Cars', short: 'Self Drive Cars', scene: 'selfdrive', tone: 'gold', icon: 'key',
    summary: 'Pick up a car, plan your own route and bring it back when you are done.',
    body: ['For travellers who like to drive themselves. Choose a pickup point and your dates and send a booking request.', 'A valid driving licence is needed at pickup.'],
    features: ['Your route, your pace', 'Pickup point of your choice', 'Cars checked before each trip', 'Clear return process'],
    cta: ['Book a self-drive car', '/book-now/car?mode=self'], more: [['See self-drive cars', '/cars/self-drive']],
  },
  {
    slug: 'chauffeur-services', title: 'Chauffeur Services', short: 'Chauffeur Services', scene: 'chauffeur', tone: 'dusk', icon: 'driver',
    summary: 'A professional driver for city days, hill roads and airport runs.',
    body: ['Sit back while an experienced driver handles the road, the route and the parking.', 'Sedans, SUVs and larger vehicles for families and groups.'],
    features: ['Experienced, courteous drivers', 'Airport and station pickups', 'Day hire and outstation trips', 'Fixed price confirmed in advance'],
    cta: ['Request a chauffeur', '/cars/with-driver'], more: [['See cars with driver', '/cars/with-driver']],
  },
  {
    slug: 'tour-planning', title: 'Tour Planning', short: 'Tour Planning', scene: 'tour', tone: 'mist', icon: 'route',
    summary: 'Day-by-day plans for the hills, the heritage cities and the coast.',
    body: ['We plan the stays, the roads and the sights so you can enjoy the trip rather than organise it.', 'Start from a ready package or have one made.'],
    features: ['Ready packages and custom plans', 'Stays, cars and sightseeing together', 'Local knowledge', 'One clear quote'],
    cta: ['See tour packages', '/tours'], more: [['Request a tour quote', '/request-a-quote?service=tour']],
  },
  {
    slug: 'airport-transfers', title: 'Airport Transfers', short: 'Airport Transfers', scene: 'airport', tone: 'dusk', icon: 'plane',
    summary: 'A driver at arrivals, or a pickup that gets you there in good time.',
    body: ['Land late, leave early or travel with a lot of luggage: a driver waits for you, and the price is agreed before you travel.', 'Available with your stay or on its own.'],
    features: ['Pickup and drop', 'Flight timing taken into account', 'Space for luggage', 'Price agreed in advance'],
    cta: ['Request a transfer', '/request-a-quote?service=car&about=Airport+transfer'], more: [],
  },
  {
    slug: 'travel-assistance', title: 'Travel Assistance', short: 'Travel Assistance', scene: 'assist', tone: 'night', icon: 'headset',
    summary: 'A person to call when plans change or you need a hand on the road.',
    body: ['Questions before the trip and help during it: changing a pickup, finding a doctor, rebooking a day.', 'Call or message us on WhatsApp.'],
    features: ['Phone and WhatsApp support', 'Help while you travel', 'Trip changes handled by us', 'Local contacts'],
    cta: ['Ask us a question', '/request-a-quote'], more: [],
  },
  {
    slug: 'customised-packages', title: 'Customized Travel Packages', short: 'Customized Packages', scene: 'beach', tone: 'gold', icon: 'compass',
    summary: 'A trip built around your dates, budget and group.',
    body: ['Honeymoon, family reunion or a quiet week away: tell us what matters and we build the plan.', 'You see one price before anything is booked.'],
    features: ['Built for your group', 'Stays, cars and sights combined', 'Budget-aware suggestions', 'Quote before you commit'],
    cta: ['Request a custom package', '/request-a-quote?service=tour&about=Customized+package'], more: [['See ready packages', '/tours']],
  },
]
export const serviceBySlug = (slug) => SERVICE_LIST.find((s) => s.slug === String(slug).toLowerCase()) ?? null

// ------------------------------------------------------------------ shared

export const FEATURES = [
  ['bed', 'Comfortable Rooms', 'Clean, quiet homestays and villas'],
  ['car', 'Car Hire Services', 'Self drive and with a driver'],
  ['pin', 'Tour Packages', 'Hills, heritage and the coast'],
  ['headset', '24/7 Support', 'Call or WhatsApp any time'],
]
export const WHY_US = [
  ['bed', 'Comfort Stay', 'Relax in luxury', 'Rooms and villas picked for comfort, quiet and a good welcome.'],
  ['headset', 'Travel Support', "We're always here", 'A real person on the phone or WhatsApp before and during your trip.'],
  ['tag', 'Best Price', 'Great deals', 'Stay, car and tour in one quote, with the price agreed before you commit.'],
]
