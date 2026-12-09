// App-wide settings and wording. Safe to tweak; nothing else needs to change.
'use strict';

const CONFIG = {
  appName: 'BloomLy',
  siteUrl: 'https://paracry.github.io/BloomLy/',   // used for link previews (WhatsApp etc.)
  startFlower: 'lilies',      // flower shown when someone opens the page without a link
  density: 750000,            // point budget per bouquet (fixed; stems, leaves, wrap and smooth petals are meshes)
  maxSharp: Infinity,         // drawing pixels per screen pixel: full screen resolution (steps down only if it lags)
  // ⚙ Settings: each person's choices are remembered on their own phone (never in links)
  settings: {
    glow: 'normal',           // 'off' | 'low' | 'normal'
    motion: 'normal',         // 'off' | 'gentle' | 'normal' (breeze sway + petal flutter)
    battery: false            // Battery saver: sharpness capped at 2x, max 30 fps, lighter glow
  },
  build: {                    // how a bouquet assembles itself when you pick a flower
    growSec: 1.1,             // how long each piece takes to bloom
    gapSec: 0.10,             // pause between one piece starting and the next
    foldSec: 0.45,            // how long the old bouquet takes to fold away
    minPiece: 15000,          // builder never sends pieces smaller than this (points)
    maxPiece: 100000          // ...or bigger than this
  },
  limits: { to: 24, msg: 140, note: 140, from: 24 },  // max characters on the card
  photo: { width: 1800, height: 3200 },               // saved photo size (9:16)
  vibrateOnOpen: [18, 40, 26],                        // Android only; [] to turn off

  // ---- wording (kept here so it can be changed without touching the code) ----
  text: {
    createTitle: 'BloomLy \u2014 make a bouquet \uD83D\uDC90',
    surpriseTitle: 'Surprise \uD83C\uDF81',
    shareTitle: 'A little surprise \uD83C\uDF81',
    shareText: (from) => (from ? `\uD83C\uDF81 ${from} made you a little surprise \u2014 tap to open` : '\uD83C\uDF81 Someone made you a little surprise \u2014 tap to open'),
    trustLine: 'A gift page \u00B7 no login, no payment',
    tapToOpen: 'tap to open',
    receiverHintNote: 'There\u2019s a note on the back of the card \u2014 spin the bouquet \u21BB',
    receiverHint: 'Drag to spin it around \u2022 pinch to zoom',
    brokenTitle: 'This link looks incomplete',
    brokenText: 'Part of it may have been cut off while copying. Ask the sender to share it again.',
    welcomeTitle: 'Welcome to BloomLy',
    welcomeText: 'Make a 3D bouquet, write a card, and send it as a surprise link.',
    // guided tour (first visit, or "?" → Show me around). Each step highlights `target`; doing its `done`
    // action or pressing Next moves on (doing a later one first skips ahead).
    tips: [
      { target: 'flower-pill', text: 'Tap \u2039 \u203A to try different flowers.', done: ['flower', 'closed:sheet-flower'] },
      { target: 'color-pill', text: 'Tap \u2039 \u203A to change their colour.', done: 'colour' },
      { target: 'btn-wrap', text: 'Pick the wrapping paper and ribbon here.', done: 'closed:sheet-wrap' },
      { target: 'btn-card', text: 'Write your card here \u2014 there\u2019s a secret side on the back too.', done: 'closed:sheet-card' },
      { target: 'btn-send', text: 'All set? Send it as a surprise link \uD83C\uDF81', done: 'send' }
    ]
  }
};
