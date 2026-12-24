export const BLOG_CATEGORIES = Object.freeze([
  'style',
  'trends',
  'styling',
  'lookbook',
  'drops',
  'news',
]);

export const SEED_BLOG_POSTS = Object.freeze([
  Object.freeze({
    postId: 'post_y2k_trends',
    slug: '10-y2k-trends-were-obsessed-with',
    title: "10 y2k trends we're obsessed with",
    excerpt: 'From glossy baguette bags and butterfly clips to pixel-graphic baby tees, here is our Nairobi-to-cyber-space edit for 2026.',
    body: [
      'Early-2000s fashion never really left — it just upgraded its gloss finish. This season our studio is leaning hard into tactile contrasts: glossy bubblegum patent next to chunky brushed silver hardware, soft velour zip-ups styled with sharp rimless shades, and fitted graphic baby tees built for warm Nairobi afternoons.',
      'Accessories carry the whole mood when you keep silhouettes tight. Start with one hero statement bag (the Starlet Shoulder Bag holds phone, gloss, and keys without losing its crisp baguette shape), stack a pair of iridescent butterfly hair clips, and finish with a glass-glaze lip.',
      'The best rule of Y2K dressing is playful proportion. Pair cropped tops with relaxed low-rise denim or a pleated mini, echo the accent color on your nails or hair clips, and let one metallic piece catch the flash.',
    ].join('\n\n'),
    category: 'trends',
    featuredProductIds: Object.freeze(['starlet-bag', 'butterfly-hair-clip-set', 'pixel-baby-tee']),
    authorName: 'dollhouse editorial',
    isPublished: true,
    publishedAt: '2026-12-18T10:00:00Z',
  }),
  Object.freeze({
    postId: 'post_bubblegum_pink',
    slug: 'how-to-style-bubblegum-pink',
    title: 'how to style bubblegum pink',
    excerpt: 'Three foolproof ways to wear bubblegum pink day-to-night without feeling overdressed — from crisp chrome pairings to soft denim.',
    body: [
      'Bubblegum pink works like a neutral when you anchor it with white, icy silver, or washed indigo denim. Instead of mixing five shades of pink at once, pick one glossy pink hero piece and let crisp white and chrome do the framing.',
      'For daytime errands or studio runs, ground the Starlet Shoulder Bag with a white tee, baggy jeans, and Bubble Platform Boots. The lug-sole lift adds instant attitude while keeping the palette airy and effortless.',
      'When evening hits, double down on shine rather than volume. Swap in the Angel Charm Necklace to pull light up toward your collar, layer on subtle body glitter across the shoulders, and keep your lip glassy.',
    ].join('\n\n'),
    category: 'styling',
    featuredProductIds: Object.freeze(['bubble-platform', 'starlet-bag', 'angel-charm-necklace']),
    authorName: 'dollhouse editorial',
    isPublished: true,
    publishedAt: '2026-12-15T10:00:00Z',
  }),
  Object.freeze({
    postId: 'post_2000s_cyber_guide',
    slug: 'the-ultimate-2000s-cyber-guide',
    title: 'the ultimate 2000s cyber style guide',
    excerpt: 'Translucent tints, liquid-chrome chains, and chunky lug soles: build a compact cyber-core capsule that mixes and matches effortlessly.',
    body: [
      'Cyber-core is all about clean lines, reflective surfaces, and tinted sky-blue lenses straight out of a year-2000 music video. You do not need a closet full of costumes — three sculptural anchors turn everyday basics into a full look.',
      'Start with the Tinted Cyber Rimless Shades for instant retro-futuristic energy, then layer the chunky curb link of the Angel Charm Necklace over a fitted black or white tank. Silver hardware visually links your eyewear to your jewelry.',
      'Finish from the ground up with Bubble Platform Boots. Their chunky white-and-pink sole balances sleek eyewear and keeps the silhouette grounded whether you are heading to a pop-up drop, rooftop set, or coffee run.',
    ].join('\n\n'),
    category: 'lookbook',
    featuredProductIds: Object.freeze(['tinted-cyber-rimless-shades', 'angel-charm-necklace', 'bubble-platform']),
    authorName: 'dollhouse editorial',
    isPublished: true,
    publishedAt: '2026-12-12T10:00:00Z',
  }),
]);
