// Fractions of the pinned NHD west-bank shoreline in pendOreilleValley.js.
export const pendOreilleFeatures = Object.freeze({
  // Descriptive names for the sampled spurs. USGS 3DEP saddle connections
  // lead up to the nearest higher GNIS summit on the connected ridge.
  // Ruby Mountain is GNIS 1525280. Granite Peak is GNIS 1520238.
  spurs: [
    { position: .33, name: 'Jared Spur', neighbor: 'Ruby Mountain' },
    { position: .41571, name: 'Ruby Mountain Spur', neighbor: 'Ruby Mountain' },
    { position: .48143, name: 'South Blueslide Spur', neighbor: 'Ruby Mountain' },
    { position: .57571, name: 'North Blueslide Spur', neighbor: 'Granite Peak' },
    { position: .7, name: 'South Tiger Spur', neighbor: 'Granite Peak' },
  ],
  // WSDA mapped pasture and hay/silage where the near bank stays low.
  // The stage draws these as field patterns at the source stretches.
  fields: [
    { start: 0, end: .028 },
    { start: .038, end: .115 },
    { start: .126, end: .159 },
    { start: .204, end: .266 },
    { start: .273, end: .297 },
    { start: .315, end: .332 },
    { start: .882, end: .899 },
  ],
  // NHD flowline-normal reservoir widths under 250 m with over 70 m
  // of 3DEP west-bank rise in the first 700 m. Rocks and logs are composed.
  narrows: [
    { start: .477, end: .493 },
    { start: .53, end: .556 },
    { start: .576, end: .589 },
    { start: .984, end: 1 },
  ],
});
