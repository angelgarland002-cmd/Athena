// ============================================================
// ATHENA — OWNER SETTINGS
// This is the one file to edit to change plans and song limits.
// ============================================================

module.exports = {
  // ElevenLabs music model. "music_v2_5" is the newest/best.
  // Older options: "music_v2", "music_v1".
  elevenLabsModel: process.env.ELEVENLABS_MODEL || "music_v2_5",

  // Longest song a subscriber can ask for, in seconds.
  // Longer songs cost more ElevenLabs credits (~15 cents per minute).
  maxSongSeconds: 180,

  // Subscription plans. "songsPerMonth" is the generation limit that
  // protects the owner's ElevenLabs credits. Change the numbers here.
  plans: {
    rocker: {
      name: "Rocker",
      price: "$10/month",
      songsPerMonth: 10,
      stripeLink: "https://buy.stripe.com/00waEZ0CH4Bj2t6dO5c3m05",
      perks: ["10 AI songs a month", "Every music style", "Your own lyrics", "Athena Radio play"],
    },
    rockstar: {
      name: "Rock star",
      price: "$20/month",
      songsPerMonth: 25,
      stripeLink: "https://buy.stripe.com/eVq8wR2KP9VD5Fi6lDc3m04",
      perks: ["25 AI songs a month", "Every music style", "Your own lyrics", "Athena Radio play", "Podcast Room access"],
    },
    celebrity: {
      name: "Celebrity",
      price: "$30/month",
      songsPerMonth: 40,
      stripeLink: "https://buy.stripe.com/3cI5kFgBF9VD9VycK1c3m03",
      perks: ["40 AI songs a month", "Every music style", "Your own lyrics", "Athena Radio play", "Podcast Room + Studio Room", "The whole platform"],
    },
  },
};
