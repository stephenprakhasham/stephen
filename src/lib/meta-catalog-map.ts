export const META_CONTENT_ID_MAP: Record<string, string> = {
  "cbbd2b57-a087-405a-9144-4c5f15c95189": "hc0g3pkx17",
  "dc4ee8b2-f0da-42c5-a359-a295e8c00be3": "hc0g3pkx17",
  "d883bd87-60d0-4840-82f4-c0b578366b56": "l4q72cnbah",
  "a2a41d6c-1081-484e-bfca-bc6dc79e18e6": "mmfessqxi6",
  "fa3d9071-92dc-418e-98b6-96647a89e3f3": "mmfessqxi6",
  "c2fcd358-c9d7-4698-8794-2c3959d50194": "igou5p99z2",
  "792fc68d-a9f6-4191-96a8-15e29da11ede": "fw8mdxvitk",
  "03aeccbf-cad3-4b5f-a529-1543ab892468": "fw8mdxvitk",
};

export const META_TO_FIREBASE_ID: Record<string, string> = {
  hc0g3pkx17: "cbbd2b57-a087-405a-9144-4c5f15c95189",
  l4q72cnbah: "d883bd87-60d0-4840-82f4-c0b578366b56",
  mmfessqxi6: "a2a41d6c-1081-484e-bfca-bc6dc79e18e6",
  igou5p99z2: "c2fcd358-c9d7-4698-8794-2c3959d50194",
  fw8mdxvitk: "792fc68d-a9f6-4191-96a8-15e29da11ede",
};

export function resolveMetaContentId(product: { id?: string; metaId?: string }): string {
  const custom = product.metaId?.trim();
  if (custom) return custom;
  const id = product.id?.trim() || "";
  return META_CONTENT_ID_MAP[id] || id;
}

export function resolveFirebaseProductId(idOrMetaId: string): string {
  const clean = idOrMetaId.trim();
  return META_TO_FIREBASE_ID[clean] || clean;
}
