export const fishingSpots = {
  ocean: {
    name: "Ocean",
    special: "Wolfram Fish",
    fish: [
      [
        "Atlantic mackerel",
        "Sardella",
        "Sea Bass",
        "Hectocod",
        "Jellyfish",
        "European seabass",
        "Sand smelt",
        "Rockfish",
        "Haddock",
        "Silver Sprat",
      ],
      ["Skipjack tuna", "Ray", "Bluefin", "Dolphi", "Sealfish", "Bonefish", "Gilthead bream"],
      ["Mahi-mahi", "Mini Whale", "Crowfish", "Owlfish", "Eaglefish", "Striped red mullet"],
      ["Opah", "King Crab", "Orca", "Icecrown"],
    ],
  },
  lake: {
    name: "Lake",
    special: "Noz Fish",
    fish: [
      ["Bass", "Tilapia", "Baby Tilapia", "Whitefish", "Bluegill", "Grass Carp"],
      ["Chubber", "Northern Pike", "Common Carp", "Koi", "Omul", "Hatbass", "Sailfin Perch"],
      ["Ghostfish", "Snowglow", "Aquamarine"],
      ["Lapis Brow", "Mirrorscale", "Meltling"],
    ],
  },
  river: {
    name: "River",
    special: "Monkeyfish",
    fish: [
      ["Bullhead", "Catfish", "Dace", "Grayling", "Salmo", "Brown Trout", "Brook Minnow"],
      ["Tunneler", "Peeker", "Digfish"],
      ["Payara", "Duskfish", "Moonveil Sturgeon"],
      ["Golden Guppy", "Nightsky"],
    ],
  },
  swamp: {
    name: "Swamp",
    special: "Thuban Fish",
    fish: [
      ["Mudfish", "Mudgill", "Crawler", "Betta"],
      ["Slither", "Swamp Leech", "Frogill", "Nightcrawler", "Lantern Loach"],
      ["Piranha", "Croc"],
      ["Mousears", "Fenfang"],
    ],
  },
  reef: {
    name: "Reef",
    special: "Opabinia Fish",
    fish: [
      ["Bicolor damselfish", "Dart", "Flora", "Meowfish", "Coraleen", "Shrimp", "Sea Urchin"],
      ["Bluehead wrasse", "Baby Ray", "Lumy", "Sunrise", "Leely", "Raintail", "Octopus"],
      ["French angelfish", "Reef Ent", "Showerfin", "Chillgill", "Puffer", "Sunburst Lionfish"],
      ["Spotted trunkfish", "Cloudfin", "Rainbowfin"],
    ],
  },
};

export const catchConditions = new Map([
  ["Wolfram Fish", { time: ["Night"] }],
  ["Noz Fish", { time: ["Night"] }],
  ["Monkeyfish", { time: ["Dawn"], weather: ["Fog"] }],
  ["Thuban Fish", { weather: ["Storm"] }],
  ["Opabinia Fish", { time: ["Dawn"] }],
  ["Jellyfish", { time: ["Night", "Dusk"] }],
  ["King Crab", { time: ["Night"], weather: ["Storm"] }],
  ["Orca", { time: ["Day"], weather: ["Clear"] }],
  ["Icecrown", { weather: ["Snow"] }],
  ["Owlfish", { time: ["Night"] }],
  ["Eaglefish", { time: ["Day", "Dawn"] }],
  ["Ghostfish", { time: ["Night"] }],
  ["Snowglow", { weather: ["Snow"] }],
  ["Mirrorscale", { time: ["Dawn", "Dusk"], weather: ["Clear"] }],
  ["Meltling", { weather: ["Snow"] }],
  ["Sailfin Perch", { weather: ["Windy"] }],
  ["Koi", { weather: ["Clear"] }],
  ["Brown Trout", { time: ["Dawn", "Dusk"] }],
  ["Duskfish", { time: ["Dusk"] }],
  ["Moonveil Sturgeon", { time: ["Night"], weather: ["Fog"] }],
  ["Nightsky", { time: ["Night"] }],
  ["Nightcrawler", { time: ["Night"] }],
  ["Lantern Loach", { weather: ["Fog"] }],
  ["Frogill", { weather: ["Rain"] }],
  ["Croc", { weather: ["Storm"] }],
  ["Fenfang", { time: ["Dusk", "Night"] }],
  ["Meowfish", { time: ["Night"] }],
  ["Sunrise", { time: ["Dawn"] }],
  ["Lumy", { time: ["Night"] }],
  ["Raintail", { weather: ["Rain", "Storm"] }],
  ["Showerfin", { weather: ["Rain"] }],
  ["Chillgill", { weather: ["Snow"] }],
  ["Sunburst Lionfish", { weather: ["Heatwave"] }],
  ["Cloudfin", { time: ["Day"], weather: ["Storm"] }],
  ["Rainbowfin", { time: ["Dawn", "Day"], weather: ["Rain"] }],
]);

export function fishIsAvailable(name, { time, weather }) {
  const conditions = catchConditions.get(name);
  return (
    !conditions ||
    ((!conditions.time || conditions.time.includes(time)) &&
      (!conditions.weather || conditions.weather.includes(weather)))
  );
}

const ordinarySalvage = [
  "A piece of sea glass",
  "A brass swivel",
  "A scrap of driftwood",
  "Fishing Net",
  "Seaweed",
  "Plastic Bottle",
  "Plastic Bag",
  "Old Shoe",
  "Surfboard",
  "Belt",
  "Can",
  "Discarded NFT",
  "Ancient Coin",
  "New Boot",
  "Sock",
  "Branch",
  "Broken Smartphone",
  "Eye Glasses",
  "Empty Reeds Basket",
  "Anchor",
  "Fishbone",
  "Matryoshka Doll",
  "Tire",
  "Empty Clam",
  "Lucky Charm",
  "Message in a Bottle",
  "Tangled Earbuds",
  "Cracked Buoy",
];

export const fishingSalvage = [
  ...ordinarySalvage.map((name) => ({ name, weight: 1000 })),
  { name: "Sea Pottery Shard", weight: 150 },
  { name: "Lost Nh3 d4 Golden Chain", weight: 120 },
  { name: "Diamond Necklace", weight: 80 },
  { name: "Blue Pearl", weight: 14 },
  { name: "Turquoise Pearl", weight: 14 },
  { name: "Green Pearl", weight: 6 },
  { name: "Crystal Pearl", weight: 3 },
];

export function fishingArtFile({ kind, name }) {
  const label = name ?? kind;
  return `${label.toLowerCase().replace(/[^a-z0-9]+/g, "-")}.webp`;
}
