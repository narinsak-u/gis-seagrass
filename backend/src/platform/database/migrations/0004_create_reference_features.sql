CREATE TABLE reference_features (
  source_row integer PRIMARY KEY,
  source_file text NOT NULL,
  density text NOT NULL,
  geom geometry(MultiPolygon, 4326) NOT NULL,
  CONSTRAINT reference_features_geom_valid CHECK (ST_IsValid(geom))
);

CREATE INDEX idx_reference_features_geom ON reference_features USING GIST (geom);
