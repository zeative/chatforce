// A hand winder for 50 m of kite line. Millimetres, Z up; it prints flat, without supports.
const { primitives, booleans, transforms, colors, extrusions, hulls } = require("@jscad/modeling");
const { circle, roundedRectangle, roundedCuboid, cylinder } = primitives;
const { subtract, union } = booleans;
const { translate, mirrorX } = transforms;
const { colorize } = colors;
const { extrudeLinear } = extrusions;
const { hull } = hulls;

const LENGTH = 150, WIDTH = 78, THICK = 14, WAIST = 40;

// The outline: two round ends, a waist the line sits on.
const half = () => union(
  hull(translate([LENGTH / 2 - 20, WIDTH / 2 - 14], circle({ radius: 14, segments: 64 })), translate([LENGTH / 2 - 20, -WIDTH / 2 + 14], circle({ radius: 14, segments: 64 }))),
  translate([LENGTH / 4 - 8, 0], roundedRectangle({ size: [LENGTH / 2 - 6, WAIST], roundRadius: 6, segments: 48 })),
);
const body = () => {
  const outline = union(half(), mirrorX(half()));
  const plate = translate([0, 0, -THICK / 2], extrudeLinear({ height: THICK }, outline));
  // The end of the line is caught in a slit at each end.
  const slit = (x) => translate([x, 26, 0], union(cylinder({ radius: 2.2, height: THICK + 2, segments: 32 }), translate([Math.sign(x) * 9, 0, 0], roundedCuboid({ size: [20, 1.6, THICK + 2], roundRadius: 0.7, segments: 12 }))));
  return subtract(plate, slit(60), slit(-60));
};
// 50 m of line, wound: only to look at, it isn't part of the print.
const line = () => {
  const turns = [];
  for (let i = 0; i < 9; i++) turns.push(translate([-32 + i * 8, 0, 0], subtract(roundedCuboid({ size: [8.4, WAIST + 11, THICK + 11], roundRadius: 4, segments: 24 }), roundedCuboid({ size: [20, WAIST - 0.5, THICK - 0.5], roundRadius: 2, segments: 16 }))));
  return turns;
};

const main = () => [
  Object.assign(colorize([0.91, 0.25, 0.17], body()), { name: "Winder", roughness: 0.55 }),
  ...line().map((t) => Object.assign(colorize([1, 0.82, 0.23], t), { name: "Line", roughness: 0.75, print: false })),
];
module.exports = { main };
