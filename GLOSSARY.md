# Seagrass Monitoring

Terms for monitored seagrass areas in this system.

## Language

**Site**:
A monitored seagrass area identified by a code and geographic boundary.

**Site retirement**:
The end of active monitoring for a Site without linked Surveys, while preserving its historical identity and reserved code.

**Soft-deleted site**:
A site retained as a historical record but no longer active. Its code remains reserved.

**Survey**:
A dated observation of seagrass cover linked to a Site and located at a geographic point.

**Site status**:
An assessment of seagrass cover at a Site based on Surveys from its most recent observation date. A Site without Surveys has no data.

**Province**:
An administrative region identified by a two-digit code and Thai name that contains monitored Sites.

**Monthly cover trend**:
The mean seagrass cover percentage across Surveys recorded in each calendar month, distinct from Site status.
_Avoid_: Historical Site status

**Reference feature**:
A non-operational seagrass context polygon imported from a separate projected UTM reference dataset (`EPSG:32647` transformed to `EPSG:4326`), stored independently of monitored Sites with no Site code, Site status, or Survey linkage.
