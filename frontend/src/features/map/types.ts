import type * as maplibregl from "maplibre-gl";
import type { ProvinceFeatureCollection } from "../provinces/types";
import type {
  BboxBounds,
  SiteFeature,
  SiteFeatureCollection,
} from "../sites/types";
import type { SurveyPointFeatureCollection } from "../surveys/types";

export interface SeagrassMapProps {
  sites: SiteFeatureCollection | null;
  provinces?: ProvinceFeatureCollection | null;
  surveyPoints?: SurveyPointFeatureCollection | null;
  selectedSiteCode?: string | null;
  resetViewSignal?: number;
  onInitialBounds: (bounds: BboxBounds, zoom: number) => void;
  onSettledBounds: (bounds: BboxBounds, zoom: number) => void;
  onSelectSite?: (feature: SiteFeature) => void;
  onMapReady?: (map: maplibregl.Map) => void;
  onBasemapError?: (message: string) => void;
  basemapStyle?: "liberty" | "bright";
  onBasemapStyleChange?: (style: "liberty" | "bright") => void;
  siteSelectionEnabled?: boolean;
  /** Enables temporary map point placement for Survey creation. */
  surveyPointPlacementEnabled?: boolean;
  /** Receives WGS84 longitude/latitude selected in Survey placement mode. */
  onSurveyPointPlace?: (coordinates: [number, number]) => void;
  layerVisibility?: { sites: boolean; provinces: boolean; surveys: boolean };
}
