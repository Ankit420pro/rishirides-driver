export const UTTARAKHAND_BOUNDS = {
  south: 28.7243243,
  north: 31.459016,
  west: 77.57133,
  east: 81.0455296,
} as const;

export const UTTARAKHAND_BBOX = [
  UTTARAKHAND_BOUNDS.west,
  UTTARAKHAND_BOUNDS.south,
  UTTARAKHAND_BOUNDS.east,
  UTTARAKHAND_BOUNDS.north,
].join(",");
