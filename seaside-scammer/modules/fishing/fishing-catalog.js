export const fishingSpots = {
  ocean: {
    name: "Ocean",
    special: "Wolfram Fish",
    treasures: [
      { name: "Captain’s Chest", icon: "🧰", coins: 1500, unlockLevel: 22, oneIn: 2500 },
      { name: "Abyssal Vault", icon: "⚓", coins: 4000, unlockLevel: 34, oneIn: 5000 },
    ],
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
      ["Skipjack tuna", "Ray", "Bluefin", "Dolphi", "Sealfish", "Bonefish", "Gilthead bream", "Gale Herring"],
      ["Mahi-mahi", "Mini Whale", "Crowfish", "Owlfish", "Eaglefish", "Striped red mullet"],
      ["Opah", "King Crab", "Orca", "Icecrown"],
    ],
  },
  lake: {
    name: "Lake",
    special: "Noz Fish",
    treasures: [
      { name: "Silver Ingot", icon: "🪙", coins: 400, unlockLevel: 14, oneIn: 1250 },
    ],
    fish: [
      ["Bass", "Tilapia", "Baby Tilapia", "Whitefish", "Bluegill", "Grass Carp"],
      ["Chubber", "Northern Pike", "Common Carp", "Koi", "Omul", "Hatbass", "Sailfin Perch"],
      ["Ghostfish", "Snowglow", "Aquamarine", "Frost Char"],
      ["Lapis Brow", "Mirrorscale", "Meltling"],
    ],
  },
  river: {
    name: "River",
    special: "Monkeyfish",
    treasures: [
      { name: "River Chest", icon: "🧰", coins: 200, unlockLevel: 10, oneIn: 1000 },
      { name: "Gilded Locket", icon: "📿", coins: 500, unlockLevel: 16, oneIn: 2000 },
    ],
    fish: [
      ["Bullhead", "Catfish", "Dace", "Grayling", "Salmo", "Brown Trout", "Brook Minnow", "Rain Dace"],
      ["Tunneler", "Peeker", "Digfish"],
      ["Payara", "Duskfish", "Moonveil Sturgeon"],
      ["Golden Guppy", "Nightsky"],
    ],
  },
  swamp: {
    name: "Swamp",
    special: "Thuban Fish",
    treasures: [
      { name: "Mossbound Coffer", icon: "🧰", coins: 700, unlockLevel: 18, oneIn: 2000 },
    ],
    fish: [
      ["Mudfish", "Mudgill", "Crawler", "Betta"],
      ["Slither", "Swamp Leech", "Frogill", "Nightcrawler", "Lantern Loach", "Mire Gourami"],
      ["Piranha", "Croc"],
      ["Mousears", "Fenfang"],
    ],
  },
  reef: {
    name: "Reef",
    special: "Opabinia Fish",
    treasures: [
      { name: "Amber Idol", icon: "🗿", coins: 1000, unlockLevel: 20, oneIn: 2500 },
      { name: "Pearl Crown", icon: "👑", coins: 2400, unlockLevel: 29, oneIn: 5000 },
    ],
    fish: [
      ["Bicolor damselfish", "Dart", "Flora", "Meowfish", "Coraleen", "Shrimp", "Sea Urchin"],
      ["Bluehead wrasse", "Baby Ray", "Lumy", "Sunrise", "Leely", "Raintail", "Octopus"],
      ["French angelfish", "Reef Ent", "Showerfin", "Chillgill", "Puffer", "Sunburst Lionfish", "Ember Parrotfish"],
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
  ["Gale Herring", { time: ["Dawn", "Dusk"], weather: ["Windy"] }],
  ["Frost Char", { time: ["Dawn", "Day"], weather: ["Snow"] }],
  ["Rain Dace", { weather: ["Rain"] }],
  ["Mire Gourami", { time: ["Dusk", "Night"], weather: ["Fog"] }],
  ["Ember Parrotfish", { time: ["Day"], weather: ["Heatwave"] }],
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
  "Tangled Earbuds",
  "Cracked Buoy",
];

const basePearlWeight = 14;
const basePearlReward = 3_000;
export const fishingPearls = [
  { name: "Blue Pearl", spot: "ocean", weight: basePearlWeight },
  { name: "Red Pearl", spot: "reef", weight: basePearlWeight },
  { name: "Amethyst Pearl", spot: "river", weight: basePearlWeight },
  { name: "Green Pearl", spot: "swamp", weight: 6 },
  { name: "Crystal Pearl", spot: "lake", weight: 3 },
].map((pearl) => ({
  ...pearl,
  coins: Math.round(basePearlReward * basePearlWeight / pearl.weight),
}));

export const fishingSalvage = [
  ...ordinarySalvage.map((name) => ({ name, weight: 1000 })),
  { name: "Sea Pottery Shard", weight: 150 },
  { name: "Lost Nh3 d4 Golden Chain", weight: 120 },
  { name: "Message in a Bottle", weight: 100 },
  { name: "Diamond Necklace", weight: 80 },
  ...fishingPearls,
];

export function fishingArtFile({ kind, name }) {
  if (kind === "treasure") return "coin.webp";
  const label = name ?? kind;
  return `${label.toLowerCase().replace(/[^a-z0-9]+/g, "-")}.webp`;
}
