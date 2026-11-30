import { ApiClientError } from "@/src/lib/api";
import {
  CSV_EXPORT_ROW_LIMIT,
  downloadSitesCsv,
  downloadSitesGeoJson,
  downloadSurveysCsv,
  GEOJSON_EXPORT_SITE_LIMIT,
  type ExportDownloadResult,
} from "./api";

export type ExportKind = "sites-csv" | "surveys-csv" | "sites-geojson";

export interface ExportFilterScope {
  province: string;
  from: string;
  to: string;
}

export interface ExportClients {
  downloadSitesCsv: typeof downloadSitesCsv;
  downloadSurveysCsv: typeof downloadSurveysCsv;
  downloadSitesGeoJson: typeof downloadSitesGeoJson;
}

export type ExportWorkflowOutcome =
  | { status: "success"; kind: ExportKind; filename: string; message: string }
  | { status: "auth_required"; kind: ExportKind; message: string }
  | { status: "unauthorized"; kind: ExportKind; message: string }
  | { status: "aborted"; kind: ExportKind }
  | { status: "error"; kind: ExportKind; message: string };

export const EXPORT_LABELS: Record<ExportKind, string> = {
  "sites-csv": "Sites CSV",
  "surveys-csv": "Surveys CSV",
  "sites-geojson": "Sites GeoJSON",
};

const DEFAULT_CLIENTS: ExportClients = {
  downloadSitesCsv,
  downloadSurveysCsv,
  downloadSitesGeoJson,
};

function isAbortError(error: unknown): boolean {
  return (
    (error instanceof DOMException && error.name === "AbortError") ||
    (error instanceof Error && error.name === "AbortError")
  );
}

/** Formats export transport and limit errors into actionable UI messages. */
export function formatExportErrorMessage(kind: ExportKind, error: unknown): string {
  if (error instanceof ApiClientError) {
    if (error.status === 413 || error.code === "EXPORT_LIMIT_EXCEEDED") {
      const defaultLimit =
        kind === "sites-geojson" ? GEOJSON_EXPORT_SITE_LIMIT : CSV_EXPORT_ROW_LIMIT;
      const rawLimit = error.details.limit;
      const limit =
        typeof rawLimit === "number" && Number.isFinite(rawLimit) ? rawLimit : defaultLimit;
      const unit = kind === "sites-geojson" ? "Sites" : "rows";
      const filterHint =
        kind === "surveys-csv" ? "Province or date" : "Province";
      return `Export exceeds the ${limit.toLocaleString("en-US")} ${unit} limit. Narrow your ${filterHint} filter and try again.`;
    }
    if (error.message.trim()) {
      return error.message;
    }
  }
  if (error instanceof Error && error.message.trim()) {
    return error.message;
  }
  return `Unable to download ${EXPORT_LABELS[kind]}. Try again.`;
}

/** Runs an export download with auth, 401 epoch-guard, and 413 limit handling. */
export async function executeExportDownload(options: {
  kind: ExportKind;
  filters: ExportFilterScope;
  token: string | null;
  sessionEpoch: number;
  signal?: AbortSignal;
  onRequireSignIn: () => void;
  onUnauthorized: (
    message?: string,
    expectedToken?: string,
    expectedEpoch?: number,
  ) => void;
  clients?: ExportClients;
}): Promise<ExportWorkflowOutcome> {
  const {
    kind,
    filters,
    token,
    sessionEpoch,
    signal,
    onRequireSignIn,
    onUnauthorized,
    clients = DEFAULT_CLIENTS,
  } = options;
  const province = filters.province.trim();
  const from = filters.from.trim();
  const to = filters.to.trim();

  if (kind === "sites-geojson" && !province) {
    return {
      status: "error",
      kind,
      message: "Select a Province filter to export Sites GeoJSON.",
    };
  }

  if (kind === "surveys-csv" && !token) {
    onRequireSignIn();
    return {
      status: "auth_required",
      kind,
      message: "Sign in with a viewer, editor, or admin account to export Surveys CSV.",
    };
  }

  const requestToken = token ?? undefined;
  const requestEpoch = sessionEpoch;

  try {
    let result: ExportDownloadResult;
    if (kind === "sites-csv") {
      result = await clients.downloadSitesCsv({ province: province || undefined, signal });
    } else if (kind === "surveys-csv") {
      result = await clients.downloadSurveysCsv({
        province: province || undefined,
        from: from || undefined,
        to: to || undefined,
        token: requestToken,
        signal,
      });
    } else {
      result = await clients.downloadSitesGeoJson({ province, signal });
    }

    return {
      status: "success",
      kind,
      filename: result.filename,
      message: `Downloaded ${result.filename}.`,
    };
  } catch (error) {
    if (isAbortError(error) || signal?.aborted) {
      return { status: "aborted", kind };
    }
    if (kind === "surveys-csv" && error instanceof ApiClientError && error.status === 401) {
      const message =
        error.message.trim() ||
        "Your session expired. Sign in again to export Surveys CSV.";
      onUnauthorized(message, requestToken, requestEpoch);
      return {
        status: "unauthorized",
        kind,
        message,
      };
    }
    return {
      status: "error",
      kind,
      message: formatExportErrorMessage(kind, error),
    };
  }
}
