/**
 * Deterministic Saturday 19:00 drop scheduling and seed dataset for 14 artisans.
 */

const SHOP_UTC_OFFSET_MINUTES = 540; // Asia/Seoul (KST, UTC+09:00)

/**
 * Returns the Saturday 19:00 UTC Date relative to `referenceDate`.
 * @param {number} weeksFromCurrent - 0 for most recent/current weekend Saturday, +1 for next Saturday, -1 for last Saturday.
 * @param {Date} referenceDate
 * @returns {Date}
 */
function getSaturday1900UTC(weeksFromCurrent = 0, referenceDate = new Date()) {
  const offsetMs = SHOP_UTC_OFFSET_MINUTES * 60 * 1000;
  const shopLocal = new Date(referenceDate.getTime() + offsetMs);

  // Align to Saturday (day 6) at 19:00:00.000 in shop local time
  const dayOfWeek = shopLocal.getUTCDay();
  const daysSinceSaturday = (dayOfWeek + 1) % 7; // Sat->0, Sun->1, ..., Fri->6
  const saturdayLocal = new Date(
    Date.UTC(
      shopLocal.getUTCFullYear(),
      shopLocal.getUTCMonth(),
      shopLocal.getUTCDate() - daysSinceSaturday + weeksFromCurrent * 7,
      19,
      0,
      0,
      0
    )
  );

  return new Date(saturdayLocal.getTime() - offsetMs);
}

const ARTISANS_SEED = [
  {
    name: "Asha Rao Studio",
    slug: "asha-rao-studio",
    craftType: "ceramics",
    commissionRate: 72,
    email: "asha@kilnandloom.shop",
    location: "Jaipur, Rajasthan",
    bio: "Wood-ash glazed stoneware bowls and pouring vessels thrown in small weekly kiln batches.",
  },
  {
    name: "Meera Handloom",
    slug: "meera-handloom",
    craftType: "textiles",
    commissionRate: 75,
    email: "meera@kilnandloom.shop",
    location: "Kutch, Gujarat",
    bio: "Naturally dyed indigo and madder table runners woven on traditional pit looms.",
  },
  {
    name: "Kabir Clayworks",
    slug: "kabir-clayworks",
    craftType: "ceramics",
    commissionRate: 70,
    email: "kabir@kilnandloom.shop",
    location: "Pondicherry",
    bio: "Raw speckled stoneware espresso cups, matchas, and sculptural tea caddies.",
  },
  {
    name: "Loom & Warp Collective",
    slug: "loom-and-warp-collective",
    craftType: "textiles",
    commissionRate: 74,
    email: "loomwarp@kilnandloom.shop",
    location: "Maheshwar, MP",
    bio: "Fine unbleached cotton-linen throws and hand-hemmed napkins with selvedge borders.",
  },
  {
    name: "Devika Porcelain",
    slug: "devika-porcelain",
    craftType: "ceramics",
    commissionRate: 70,
    email: "devika@kilnandloom.shop",
    location: "Bengaluru, Karnataka",
    bio: "Translucent fluted porcelain carafes and delicate celadon dinner plates.",
  },
  {
    name: "Rohan Blockprint",
    slug: "rohan-blockprint",
    craftType: "textiles",
    commissionRate: 72,
    email: "rohan@kilnandloom.shop",
    location: "Bagru, Rajasthan",
    bio: "Teakwood block-printed organic cotton cushion covers and quilted bedspreads.",
  },
  {
    name: "Soraia Earthenware",
    slug: "soraia-earthenware",
    craftType: "ceramics",
    commissionRate: 68,
    email: "soraia@kilnandloom.shop",
    location: "Goa",
    bio: "Hand-built terracotta platters and salt-fired olive vessels inspired by coastal kilns.",
  },
  {
    name: "Nandini Khadi",
    slug: "nandini-khadi",
    craftType: "textiles",
    commissionRate: 76,
    email: "nandini@kilnandloom.shop",
    location: "Santiniketan, WB",
    bio: "Hand-spun khadi shawls and textured raw-silk cushion wraps in earth tones.",
  },
  {
    name: "Vikram Wheelcraft",
    slug: "vikram-wheelcraft",
    craftType: "ceramics",
    commissionRate: 70,
    email: "vikram@kilnandloom.shop",
    location: "Andretta, Himachal",
    bio: "Slipware jugs and iron-oxide noodle bowls fired in mountain reduction kilns.",
  },
  {
    name: "Tanya Indigo",
    slug: "tanya-indigo",
    craftType: "textiles",
    commissionRate: 73,
    email: "tanya@kilnandloom.shop",
    location: "Chettinad, TN",
    bio: "Fermented indigo shibori wall hangings and hand-stitched kantha throws.",
  },
  {
    name: "Kiran Terracotta",
    slug: "kiran-terracotta",
    craftType: "ceramics",
    commissionRate: 69,
    email: "kiran@kilnandloom.shop",
    location: "Kumbharwada, Mumbai",
    bio: "Burnished black clay water pitchers and minimalist incense holders.",
  },
  {
    name: "Zoya Weaves",
    slug: "zoya-weaves",
    craftType: "textiles",
    commissionRate: 74,
    email: "zoya@kilnandloom.shop",
    location: "Varanasi, UP",
    bio: "Extra-weft jamdani table linens and heirloom tussar silk stoles.",
  },
  {
    name: "Ishan Stoneware",
    slug: "ishan-stoneware",
    craftType: "both",
    commissionRate: 71,
    email: "ishan@kilnandloom.shop",
    location: "Auroville",
    bio: "Matched tea-ritual sets pairing stoneware teapots with woven linen tea mats.",
  },
  {
    name: "Paloma Atelier",
    slug: "paloma-atelier",
    craftType: "both",
    commissionRate: 72,
    email: "paloma@kilnandloom.shop",
    location: "Kochi, Kerala",
    bio: "Coastal stoneware bud vases paired with hand-dyed coir and cotton placemats.",
  },
];

function buildDropsSeed(referenceDate = new Date()) {
  const prevSat = getSaturday1900UTC(-1, referenceDate);
  const currentSat = getSaturday1900UTC(0, referenceDate);
  const nextSat = getSaturday1900UTC(1, referenceDate);
  const HOUR = 60 * 60 * 1000;

  return [
    {
      dropNumber: 41,
      title: "Winter Solstice Kiln & Loom",
      slug: "drop-41-winter-solstice-kiln-loom",
      description: "Archived weekend release featuring wood-ash ceramics and indigo textiles.",
      startsAt: prevSat,
      endsAt: new Date(prevSat.getTime() + 48 * HOUR),
      freezeAt: new Date(prevSat.getTime() - 2 * HOUR),
      status: "closed",
      expenses: {
        packaging: 75000,
        shippingSubsidy: 62000,
        marketing: 115000,
        hostingAllocation: 45000,
        otherAmount: 15000,
        otherNotes: "Corrugated double-wall ceramic inserts",
      },
    },
    {
      dropNumber: 42,
      title: "Earth & Indigo Weekend Drop",
      slug: "drop-42-earth-indigo-weekend-drop",
      description:
        "Live limited-edition ceramics and handwoven textiles crafted across 14 independent studios.",
      startsAt: currentSat,
      endsAt: new Date(currentSat.getTime() + 53 * HOUR),
      freezeAt: new Date(currentSat.getTime() - 2 * HOUR),
      status: "live",
      expenses: {
        packaging: 68000,
        shippingSubsidy: 52000,
        marketing: 92000,
        hostingAllocation: 45000,
        otherAmount: 0,
        otherNotes: "",
      },
    },
    {
      dropNumber: 43,
      title: "Monsoon Ash & Raw Khadi Preview",
      slug: "drop-43-monsoon-ash-raw-khadi-preview",
      description: "Releasing Saturday 19:00 KST. Preview all pieces ahead of the drop bell.",
      startsAt: nextSat,
      endsAt: new Date(nextSat.getTime() + 48 * HOUR),
      freezeAt: new Date(nextSat.getTime() - 2 * HOUR),
      status: "preview",
      expenses: {
        packaging: 28000,
        shippingSubsidy: 0,
        marketing: 54000,
        hostingAllocation: 45000,
        otherAmount: 0,
        otherNotes: "",
      },
    },
  ];
}

function buildProductsSeed(artisanBySlug, dropByNumber) {
  const drop41 = dropByNumber.get(41);
  const drop42 = dropByNumber.get(42);
  const drop43 = dropByNumber.get(43);

  const specs = [
    // Drop 42 (Live) — one item from each of the 14 artisans so all 14 are active
    {
      title: "Wood-Ash Glazed Pouring Bowl",
      artisanSlug: "asha-rao-studio",
      drop: drop42,
      category: "ceramics",
      price: 49000,
      totalStock: 1,
      isOneOfAKind: true,
      dimensions: "18cm dia × 9cm H",
      materials: "Wild clay stoneware, rice-husk ash glaze",
      careInstructions: "Hand wash gently with mild soap; avoid thermal shock.",
      description: "Wheel-thrown pouring bowl with natural kiln-fly ash speckles.",
      image: "/craft/ceramic-bowl.svg",
    },
    {
      title: "Indigo Pit-Loom Table Runner",
      artisanSlug: "meera-handloom",
      drop: drop42,
      category: "textiles",
      price: 58000,
      totalStock: 4,
      isOneOfAKind: false,
      dimensions: "210cm × 40cm",
      materials: "Handspun organic cotton, natural indigo dye",
      careInstructions: "Cold gentle soak separately; line dry in shade.",
      description: "Deep fermented-indigo table runner finished with hand-twisted fringe.",
      image: "/craft/textile-runner.svg",
    },
    {
      title: "Speckled Espresso Pair & Saucer",
      artisanSlug: "kabir-clayworks",
      drop: drop42,
      category: "ceramics",
      price: 34000,
      totalStock: 5,
      isOneOfAKind: false,
      dimensions: "8cm × 6.5cm (120ml each)",
      materials: "Iron-rich Pondicherry stoneware",
      careInstructions: "Dishwasher safe on gentle cycle.",
      description: "Tactile unglazed foot ring paired with warm satin oatmeal glaze.",
      image: "/craft/ceramic-cup.svg",
    },
    {
      title: "Unbleached Linen Selvedge Throw",
      artisanSlug: "loom-and-warp-collective",
      drop: drop42,
      category: "textiles",
      price: 78000,
      totalStock: 3,
      isOneOfAKind: false,
      dimensions: "145cm × 215cm",
      materials: "60% Belgian flax linen, 40% handloom cotton",
      careInstructions: "Gentle cold wash; steam while damp.",
      description: "Airy woven sofa throw with subtle oatmeal and charcoal check borders.",
      image: "/craft/textile-throw.svg",
    },
    {
      title: "Fluted Celadon Carafe",
      artisanSlug: "devika-porcelain",
      drop: drop42,
      category: "ceramics",
      price: 72000,
      totalStock: 1,
      isOneOfAKind: true,
      dimensions: "11cm dia × 24cm H (850ml)",
      materials: "High-fire translucent porcelain, pale celadon glaze",
      careInstructions: "Hand wash with bottle brush.",
      description: "Individually hand-fluted porcelain carafe that catches afternoon light.",
      image: "/craft/ceramic-vase.svg",
    },
    {
      title: "Bagru Madder Cushion Set (2 pcs)",
      artisanSlug: "rohan-blockprint",
      drop: drop42,
      category: "textiles",
      price: 42000,
      totalStock: 6,
      isOneOfAKind: false,
      dimensions: "45cm × 45cm",
      materials: "Hand-carved teak block print on heavyweight cotton canvas",
      careInstructions: "Cold wash inside out.",
      description: "Botanical dabu mud-resist motifs dyed in madder root and pomegranate rind.",
      image: "/craft/textile-cushion.svg",
    },
    {
      title: "Salt-Fired Coastal Platter",
      artisanSlug: "soraia-earthenware",
      drop: drop42,
      category: "ceramics",
      price: 67000,
      totalStock: 1,
      isOneOfAKind: true,
      dimensions: "34cm × 26cm",
      materials: "Hand-built red grogged stoneware",
      careInstructions: "Hand wash only; food-safe interior glaze.",
      description: "Organic oval serving platter kissed by orange-peel salt kiln texture.",
      image: "/craft/ceramic-platter.svg",
    },
    {
      title: "Raw Khadi & Tussar Stole",
      artisanSlug: "nandini-khadi",
      drop: drop42,
      category: "textiles",
      price: 63000,
      totalStock: 3,
      isOneOfAKind: false,
      dimensions: "200cm × 70cm",
      materials: "Handspun khadi warp, wild tussar silk weft",
      careInstructions: "Dry clean or cold hand wash with pH-neutral wash.",
      description: "Warm slub texture with subtle golden sheen from wild cocoon silk.",
      image: "/craft/textile-runner.svg",
    },
    {
      title: "Mountain Reduction Noodle Bowl",
      artisanSlug: "vikram-wheelcraft",
      drop: drop42,
      category: "ceramics",
      price: 31000,
      totalStock: 8,
      isOneOfAKind: false,
      dimensions: "19cm dia × 10cm H",
      materials: "Andretta clay body, iron-oxide slip",
      careInstructions: "Microwave and warm-wash safe.",
      description: "Generous deep bowl designed for broth, ramen, or shared salads.",
      image: "/craft/ceramic-bowl.svg",
    },
    {
      title: "Shibori Arashi Wall Hanging",
      artisanSlug: "tanya-indigo",
      drop: drop42,
      category: "textiles",
      price: 88000,
      totalStock: 1,
      isOneOfAKind: true,
      dimensions: "65cm × 95cm",
      materials: "Organic kala cotton, fermented indigo, teak dowel",
      careInstructions: "Dust lightly; keep out of harsh direct noon sun.",
      description: "One-of-a-kind pole-wrapped shibori textile mounted on oiled teak.",
      image: "/craft/textile-throw.svg",
    },
    {
      title: "Burnished Black Clay Water Pitcher",
      artisanSlug: "kiran-terracotta",
      drop: drop42,
      category: "ceramics",
      price: 38000,
      totalStock: 4,
      isOneOfAKind: false,
      dimensions: "14cm dia × 23cm H (1.2L)",
      materials: "Smoke-fired black terracotta burnished with river pebbles",
      careInstructions: "Rinse with warm water and baking soda; no detergent.",
      description: "Naturally cools drinking water while adding earthy mineral sweetness.",
      image: "/craft/ceramic-vase.svg",
    },
    {
      title: "Jamdani Ivory Napkin Quartet",
      artisanSlug: "zoya-weaves",
      drop: drop42,
      category: "textiles",
      price: 45000,
      totalStock: 5,
      isOneOfAKind: false,
      dimensions: "45cm × 45cm (set of 4)",
      materials: "Fine mulberry-cotton jamdani weave",
      careInstructions: "Hand wash cold; press lightly.",
      description: "Discontinuous supplementary-weft geometric florets woven by hand.",
      image: "/craft/textile-cushion.svg",
    },
    {
      title: "Tea Ritual Teapot & Linen Mat",
      artisanSlug: "ishan-stoneware",
      drop: drop42,
      category: "ceramics",
      price: 82000,
      totalStock: 2,
      isOneOfAKind: false,
      dimensions: "Teapot 550ml + 32cm × 44cm mat",
      materials: "Auroville stoneware + handwoven raw linen mat",
      careInstructions: "Rinse teapot with hot water; machine wash mat cold.",
      description: "Clean-pouring side-handle kyusu paired with an indigo-stitched tea cloth.",
      image: "/craft/ceramic-cup.svg",
    },
    {
      title: "Coastal Bud Vase & Coir Placemats",
      artisanSlug: "paloma-atelier",
      drop: drop42,
      category: "ceramics",
      price: 51000,
      totalStock: 3,
      isOneOfAKind: false,
      dimensions: "Vase 15cm H + 2 mats (38cm dia)",
      materials: "Matte sea-foam stoneware & natural braided coir-cotton",
      careInstructions: "Spot clean placemats; rinse vase gently.",
      description: "Minimalist centerpiece trio uniting wheel-thrown stoneware and woven fiber.",
      image: "/craft/ceramic-platter.svg",
    },

    // Drop 43 (Preview — next Saturday 19:00)
    {
      title: "Monsoon Ash Tea Chawan",
      artisanSlug: "asha-rao-studio",
      drop: drop43,
      category: "ceramics",
      price: 54000,
      totalStock: 1,
      isOneOfAKind: true,
      dimensions: "12cm dia × 8cm H",
      materials: "Coarse stoneware, pine-ash glaze",
      careInstructions: "Hand wash gently.",
      description: "Sculpted ceremonial tea bowl releasing Saturday 19:00 KST.",
      image: "/craft/ceramic-bowl.svg",
    },
    {
      title: "Kutch Bandhani Table Cloth",
      artisanSlug: "meera-handloom",
      drop: drop43,
      category: "textiles",
      price: 92000,
      totalStock: 2,
      isOneOfAKind: false,
      dimensions: "150cm × 225cm",
      materials: "Handwoven kala cotton, natural pomegranate & iron dye",
      careInstructions: "Cold hand wash separately.",
      description: "Limited two-piece heritage weave releasing next Saturday.",
      image: "/craft/textile-runner.svg",
    },
    {
      title: "Fluted Porcelain Ikebana Vessel",
      artisanSlug: "devika-porcelain",
      drop: drop43,
      category: "ceramics",
      price: 64000,
      totalStock: 1,
      isOneOfAKind: true,
      dimensions: "16cm dia × 12cm H",
      materials: "Porcelain with raw brass kenzan frog",
      careInstructions: "Rinse vessel and dry brass frog after use.",
      description: "One-of-one shallow floral arranging dish.",
      image: "/craft/ceramic-vase.svg",
    },

    // Drop 41 (Closed past drop)
    {
      title: "Solstice Stoneware Pitcher",
      artisanSlug: "vikram-wheelcraft",
      drop: drop41,
      category: "ceramics",
      price: 46000,
      totalStock: 3,
      availableStock: 0,
      isOneOfAKind: false,
      status: "sold_out",
      dimensions: "13cm dia × 22cm H",
      materials: "Reduction-fired stoneware",
      careInstructions: "Hand wash.",
      description: "Sold-out archival stoneware pitcher from Drop #41.",
      image: "/craft/ceramic-vase.svg",
    },
    {
      title: "Solstice Kantha Quilt",
      artisanSlug: "tanya-indigo",
      drop: drop41,
      category: "textiles",
      price: 115000,
      totalStock: 1,
      availableStock: 0,
      isOneOfAKind: true,
      status: "sold_out",
      dimensions: "220cm × 240cm",
      materials: "Vintage cotton layers, hand-quilted running stitch",
      careInstructions: "Gentle cold wash.",
      description: "Sold-out archival kantha quilt from Drop #41.",
      image: "/craft/textile-throw.svg",
    },
  ];

  return specs.map((item, idx) => {
    const artisan = artisanBySlug.get(item.artisanSlug);
    const availableStock =
      item.availableStock !== undefined ? item.availableStock : item.totalStock;
    const status =
      item.status ||
      (availableStock === 0 ? "sold_out" : "active");

    return {
      title: item.title,
      slug: `${item.drop.slug.split("-").slice(0, 2).join("-")}-${item.artisanSlug.split("-")[0]}-${idx + 1}`,
      artisanId: artisan._id,
      dropId: item.drop._id,
      category: item.category,
      description: item.description,
      dimensions: item.dimensions,
      materials: item.materials,
      careInstructions: item.careInstructions,
      price: item.price,
      totalStock: item.totalStock,
      availableStock,
      reservedStock: 0,
      isOneOfAKind: item.isOneOfAKind,
      images: [{ url: item.image, alt: item.title, width: 800, height: 800 }],
      status,
    };
  });
}

module.exports = {
  SHOP_UTC_OFFSET_MINUTES,
  getSaturday1900UTC,
  ARTISANS_SEED,
  buildDropsSeed,
  buildProductsSeed,
};
