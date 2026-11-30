import { apiDownloadBlob } from "@/src/lib/api";

export const CSV_EXPORT_ROW_LIMIT = 10_000;
export const GEOJSON_EXPORT_SITE_LIMIT = 2_000;

export interface ExportDownloadResult {
  filename: string;
}

export interface SitesCsvDownloadOptions {
  province?: string;
  signal?: AbortSignal;
}

export interface SurveysCsvDownloadOptions {
  province?: string;
  from?: string;
  to?: string;
  token?: string | null;
  signal?: AbortSignal;
}

export interface SitesGeoJsonDownloadOptions {
  province?: string;
  bbox?: string;
  signal?: AbortSignal;
}

function hasControlCharacter(value: string): boolean {
  for (let index = 0; index < value.length; index += 1) {
    const code = value.charCodeAt(index);
    if (code <= 0x1f || code === 0x7f) {
      return true;
    }
  }
  return false;
}

function sanitizeFilename(candidate: string, fallbackFilename: string): string {
  const trimmed = candidate.trim();
  if (
    !trimmed ||
    trimmed === "." ||
    trimmed === ".." ||
    trimmed.includes("/") ||
    trimmed.includes("\\") ||
    trimmed.includes("..") ||
    hasControlCharacter(trimmed)
  ) {
    return fallbackFilename;
  }
  return trimmed;
}

/** Extracts a safe attachment filename from a Content-Disposition header or returns fallback. */
export function parseContentDispositionFilename(
  headerValue: string | null | undefined,
  fallbackFilename: string,
): string {
  if (!headerValue) return fallbackFilename;

  const rfc5987Match = /filename\*\s*=\s*([^;]+)/i.exec(headerValue);
  if (rfc5987Match) {
    const rawValue = rfc5987Match[1]!.trim().replace(/^"(.*)"$/, "$1");
    const encodingSplit = rawValue.indexOf("''");
    const encodedPart = encodingSplit >= 0 ? rawValue.slice(encodingSplit + 2) : rawValue;
    try {
      const decoded = decodeURIComponent(encodedPart);
      return sanitizeFilename(decoded, fallbackFilename);
    } catch {
      return fallbackFilename;
    }
  }

  const quotedMatch = /filename\s*=\s*"([^"]*)"/i.exec(headerValue);
  if (quotedMatch) {
    return sanitizeFilename(quotedMatch[1]!, fallbackFilename);
  }

  const unquotedMatch = /filename\s*=\s*([^;\s]+)/i.exec(headerValue);
  if (unquotedMatch) {
    return sanitizeFilename(unquotedMatch[1]!, fallbackFilename);
  }

  return fallbackFilename;
}

/** Triggers a browser download for a Blob and always revokes its temporary object URL. */
export function triggerBlobDownload(blob: Blob, filename: string): void {
  const objectUrl = URL.createObjectURL(blob);
  try {
    const anchor = document.createElement("a");
    anchor.href = objectUrl;
    anchor.download = filename;
    anchor.style.display = "none";
    document.body?.appendChild(anchor);
    try {
      anchor.click();
    } finally {
      if (typeof anchor.remove === "function") {
        anchor.remove();
      } else {
        anchor.parentNode?.removeChild(anchor);
      }
    }
  } finally {
    URL.revokeObjectURL(objectUrl);
  }
}

function buildExportParams(entries: Record<string, string | undefined>): Record<string, string> {
  const params: Record<string, string> = {};
  for (const [key, value] of Object.entries(entries)) {
    const trimmed = value?.trim();
    if (trimmed) {
      params[key] = trimmed;
    }
  }
  return params;
}

function buildFallbackFilename(
  prefix: "sites" | "surveys",
  extension: "csv" | "geojson",
  province?: string,
): string {
  const trimmedProvince = province?.trim();
  return trimmedProvince
    ? `${prefix}-${trimmedProvince}.${extension}`
    : `${prefix}.${extension}`;
}

async function performExportDownload(options: {
  path: string;
  params: Record<string, string>;
  accept: string;
  fallbackFilename: string;
  token?: string | null;
  signal?: AbortSignal;
}): Promise<ExportDownloadResult> {
  const { blob, contentDisposition } = await apiDownloadBlob(options.path, {
    params: options.params,
    accept: options.accept,
    token: options.token,
    signal: options.signal,
  });
  const filename = parseContentDispositionFilename(
    contentDisposition,
    options.fallbackFilename,
  );
  triggerBlobDownload(blob, filename);
  return { filename };
}

/** Downloads the public bounded active Sites CSV export. */
export function downloadSitesCsv({
  province,
  signal,
}: SitesCsvDownloadOptions = {}): Promise<ExportDownloadResult> {
  return performExportDownload({
    path: "/exports/sites.csv",
    params: buildExportParams({ province }),
    accept: "text/csv, application/json",
    fallbackFilename: buildFallbackFilename("sites", "csv", province),
    signal,
  });
}

/** Downloads the protected bounded Surveys CSV export using an explicit Bearer token. */
export function downloadSurveysCsv({
  province,
  from,
  to,
  token,
  signal,
}: SurveysCsvDownloadOptions = {}): Promise<ExportDownloadResult> {
  return performExportDownload({
    path: "/exports/surveys.csv",
    params: buildExportParams({ province, from, to }),
    accept: "text/csv, application/json",
    fallbackFilename: buildFallbackFilename("surveys", "csv", province),
    token,
    signal,
  });
}

/** Downloads the public bounded active Sites GeoJSON export (requires province or bbox). */
export function downloadSitesGeoJson({
  province,
  bbox,
  signal,
}: SitesGeoJsonDownloadOptions = {}): Promise<ExportDownloadResult> {
  return performExportDownload({
    path: "/exports/sites.geojson",
    params: buildExportParams({ province, bbox }),
    accept: "application/geo+json, application/json",
    fallbackFilename: buildFallbackFilename("sites", "geojson", province),
    signal,
  });
}
