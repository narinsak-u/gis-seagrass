ALTER TABLE reference_features
  ADD COLUMN geom_utm geometry(MultiPolygon, 32647)
  GENERATED ALWAYS AS (ST_Transform(geom, 32647)) STORED NOT NULL;
