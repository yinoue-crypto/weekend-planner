import type { Place } from "./types";

export type PlaceEnrichment = {
  placeId: string;
  rating?: number;
  userRatingCount?: number;
  openNow?: boolean;
  googleMapsUri?: string;
  photoUrl?: string;
};

export function applyEnrichment(
  place: Place,
  enrichment: PlaceEnrichment | undefined,
): Place {
  if (!enrichment || enrichment.placeId !== place.id) return place;
  return {
    ...place,
    rating: enrichment.rating ?? place.rating,
    userRatingCount: enrichment.userRatingCount ?? place.userRatingCount,
    openNow: enrichment.openNow ?? place.openNow,
    googleMapsUri: enrichment.googleMapsUri ?? place.googleMapsUri,
    photoUrl: enrichment.photoUrl ?? place.photoUrl,
  };
}
