export function toSeriesSlug(value: string | null | undefined): string | null {
  if (!value) return null;
  const normalized = value
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 64);

  return normalized.length > 0 ? normalized : null;
}

export function formatSlugAsTitle(slug: string): string {
  return slug
    .split("-")
    .filter(Boolean)
    .map((word) => word.charAt(0).toUpperCase() + word.slice(1))
    .join(" ");
}

export function resolveSeriesIdentity(input: {
  series_slug?: string | null;
  series_name?: string | null;
  series_tag?: string | null;
}): { slug: string | null; name: string | null } {
  const slug =
    toSeriesSlug(input.series_slug) ??
    toSeriesSlug(input.series_tag) ??
    toSeriesSlug(input.series_name);

  if (!slug) {
    return { slug: null, name: null };
  }

  const trimmedName = input.series_name?.trim();
  const name =
    trimmedName && trimmedName.length > 0
      ? trimmedName
      : formatSlugAsTitle(slug);

  return { slug, name };
}
