import type { Ionicons } from '@expo/vector-icons';

type IconName = React.ComponentProps<typeof Ionicons>['name'];

// Keywords match whole words in the lowercased name, apostrophes dropped, with an optional plural
// or possessive "s"/"es" ("Mariano's" -> "marianos" matches "mariano"; "bar" doesn't match "barber").
// First match wins, so specific entries ("uber eats", "whole foods", "gas bill") sit above broader ones.
const ICON_KEYWORDS: [IconName, string[]][] = [
  // Delivery and restaurants
  ['fast-food-outline', [
    'uber eats', 'ubereats', 'doordash', 'grubhub', 'postmates', 'seamless', 'caviar',
    'mcdonald', 'chick fil a', 'chickfila', 'taco bell', 'wendy', 'burger', 'five guys', 'shake shack', 'in n out',
    'wingstop', 'popeyes', 'kfc', 'chipotle', 'qdoba', 'cava', 'sweetgreen', 'panera', 'subway', 'jimmy john',
    'potbelly', 'jersey mike', 'firehouse', 'panda express', 'domino', 'papa john', 'pizza', 'dunkin', 'krispy',
    'donut', 'doughnut', 'bagel', 'taco', 'burrito', 'sandwich', 'deli', 'wrap', 'fries', 'nugget', 'portillo',
  ]],
  // Groceries
  ['cart-outline', [
    'grocer', 'mariano', 'jewel', 'whole foods', 'trader joe', 'aldi', 'kroger', 'safeway', 'publix', 'heb', 'h e b',
    'wegmans', 'sprouts', 'costco', 'sams club', 'meijer', 'food lion', 'stop and shop', 'giant', 'harris teeter',
    'instacart', 'fresh thyme', 'market', 'grocery', 'groceries', 'target', 'walmart', 'produce', 'supermarket',
  ]],

  ['restaurant-outline', [
    'dinner', 'lunch', 'breakfast', 'brunch', 'restaurant', 'food', 'sushi', 'ramen', 'pho', 'thai', 'indian',
    'mexican', 'chinese', 'korean', 'italian', 'bbq', 'steak', 'salad', 'diner', 'bistro', 'eat', 'meal', 'takeout',
  ]],
  ['cafe-outline', ['coffee', 'starbucks', 'peets', 'blue bottle', 'intelligentsia', 'cafe', 'latte', 'espresso', 'tea', 'boba']],
  ['ice-cream-outline', ['ice cream', 'gelato', 'froyo', 'dessert', 'bakery', 'cookie', 'cake', 'crumbl']],
  ['wine-outline', ['drink', 'bar', 'beer', 'wine', 'cocktail', 'brewery', 'pub', 'tavern', 'liquor', 'binny', 'happy hour', 'shots']],

  // Travel and transport
  ['airplane-outline', [
    'airport', 'flight', 'airline', 'plane', 'united', 'delta', 'american airlines', 'southwest', 'jetblue',
    'spirit', 'frontier', 'alaska air', 'tsa', 'ohare', 'midway', 'lax', 'jfk',
  ]],
  ['bed-outline', ['hotel', 'airbnb', 'vrbo', 'marriott', 'hilton', 'hyatt', 'motel', 'hostel', 'lodging']],
  ['train-outline', ['train', 'metra', 'amtrak', 'cta', 'ventra', 'transit', 'metro', 'bart', 'mta', 'bus']],
  ['flash-outline', ['electric', 'comed', 'utility', 'utilities', 'water bill', 'gas bill']],
  ['car-outline', [
    'uber', 'lyft', 'taxi', 'cab', 'parking', 'gas', 'shell', 'bp', 'exxon', 'mobil', 'chevron',
    'speedway', 'marathon', 'citgo', 'fuel', 'toll', 'ipass', 'car', 'zipcar', 'rental', 'oil change', 'mechanic',
  ]],

  // Shopping
  ['cube-outline', ['amazon', 'package', 'shipping', 'ups', 'fedex', 'usps']],
  ['shirt-outline', [
    'clothes', 'clothing', 'shirt', 'shoes', 'jacket', 'pants', 'jeans', 'dress', 'nike', 'adidas', 'uniqlo',
    'zara', 'h m', 'gap', 'old navy', 'lululemon', 'nordstrom', 'laundry', 'dry clean',
  ]],
  ['bag-handle-outline', ['shopping', 'mall', 'ikea', 'home depot', 'lowes', 'best buy', 'apple store', 'etsy', 'sephora', 'ulta']],
  ['gift-outline', ['gift', 'present', 'birthday', 'flowers']],
  ['book-outline', ['book', 'kindle', 'barnes']],

  // Health and self care
  ['medkit-outline', ['pharmacy', 'cvs', 'walgreens', 'doctor', 'dentist', 'medicine', 'prescription', 'copay', 'hospital', 'urgent care']],
  ['barbell-outline', ['gym', 'workout', 'equinox', 'orangetheory', 'peloton', 'yoga', 'pilates', 'classpass', 'climbing', 'smoothie']],
  ['cut-outline', ['haircut', 'barber', 'salon', 'nails', 'manicure', 'spa', 'massage']],

  // Fun
  ['film-outline', ['movie', 'cinema', 'amc', 'regal', 'theater', 'theatre']],
  ['game-controller-outline', ['steam', 'xbox', 'playstation', 'nintendo', 'video game']],
  ['ticket-outline', ['concert', 'ticket', 'ticketmaster', 'stubhub', 'show', 'game', 'museum', 'zoo', 'festival']],
  ['golf-outline', ['golf', 'topgolf', 'driving range']],
  ['tv-outline', ['netflix', 'hulu', 'disney', 'hbo', 'peacock', 'paramount', 'youtube', 'hbo max']],
  ['musical-notes-outline', ['spotify', 'apple music', 'music', 'vinyl']],

  // Home and bills
  ['home-outline', ['rent', 'mortgage', 'furniture', 'home', 'cleaning', 'cleaner']],
  ['wifi-outline', ['internet', 'wifi', 'comcast', 'xfinity', 'att', 'at t', 'spectrum']],
  ['phone-portrait-outline', ['phone', 'verizon', 't mobile', 'tmobile', 'mint mobile']],
  ['paw-outline', ['pet', 'dog', 'cat', 'vet', 'petco', 'petsmart', 'chewy']],
  ['mail-outline', ['postcard', 'stamp', 'mail', 'post office']],
  ['cash-outline', ['venmo', 'zelle', 'cash', 'atm', 'tip', 'paypal']],
];

// Precompiled once per icon: any keyword as a whole word, optionally followed by "s" or "es".
const ICON_PATTERNS: [IconName, RegExp][] = ICON_KEYWORDS.map(([icon, keywords]) => [
  icon,
  new RegExp(`(^|\\s)(${keywords.join('|')})(s|es)?(?=\\s|$)`),
]);

// An icon picked from the purchase name, or null to fall back to its first letter.
export function getPurchaseIcon(name: string): IconName | null {
  // Drop apostrophes, turn other punctuation (& - / .) into spaces: "Chick-fil-A" -> "chick fil a".
  const normalized = name.toLowerCase().replace(/['’]/g, '').replace(/[^a-z0-9]+/g, ' ').trim();
  const match = ICON_PATTERNS.find(([, pattern]) => pattern.test(normalized));
  return match ? match[0] : null;
}
